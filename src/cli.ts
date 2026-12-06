#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runAudit, VERSION } from "./audit.js";
import { diffAgainstBaseline } from "./baseline.js";
import {
  BASELINE_NAME,
  CONFIG_NAME,
  configJson,
  defaultConfig,
  loadBaseline,
  loadConfig,
  writeBaseline,
} from "./config.js";
import { explainTopic, listTopics } from "./explain.js";
import { renderAuditText, renderCheckLine, renderDiffText } from "./output.js";
import type { AuditResult, Baseline, Config } from "./types.js";

const HELP = `hfverify ${VERSION} - verify downloaded Hugging Face weights against the hashes the Hub published.

usage:
  hfverify init [dir]                       scaffold hfverify.json + hfverify.baseline.json
  hfverify audit <owner/model> [--dir <path>] [--revision <rev>] [--tree-file <path>] [--save-baseline <path>] [--json]
  hfverify check [--config <path>] [--json]  one-line CI gate from hfverify.json
  hfverify diff --baseline <path> [--config <path>] [--json]
  hfverify explain [lfs|oid|limits|tampered|revision]

exit codes: 0 CLEAN / no regression, 1 TAMPERED / INCOMPLETE / regression, 2 input error or cannot verify.
hfverify never downloads weights and never sends a token. Files the Hub does not store in LFS
have no published hash and are reported UNVERIFIED, never MATCH.
`;

interface Flags {
  json: boolean;
  dir?: string;
  revision?: string;
  config?: string;
  treeFile?: string;
  saveBaseline?: string;
  baseline?: string;
}

function parseFlags(args: string[]): { positional: string[]; flags: Flags } {
  const positional: string[] = [];
  const flags: Flags = { json: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--json") {
      flags.json = true;
    } else if (
      arg === "--dir" ||
      arg === "--revision" ||
      arg === "--config" ||
      arg === "--tree-file" ||
      arg === "--save-baseline" ||
      arg === "--baseline"
    ) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`flag ${arg} needs a value`);
      }
      i += 1;
      if (arg === "--dir") flags.dir = value;
      else if (arg === "--revision") flags.revision = value;
      else if (arg === "--config") flags.config = value;
      else if (arg === "--tree-file") flags.treeFile = value;
      else if (arg === "--save-baseline") flags.saveBaseline = value;
      else flags.baseline = value;
    } else if (arg.startsWith("--")) {
      throw new Error(`unknown flag: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

function fail(message: string): never {
  process.stderr.write(`error: ${message}\n`);
  process.exit(2);
}

function cmdInit(positional: string[], flags: Flags): number {
  const targetDir = positional[0] !== undefined ? positional[0] : ".";
  mkdirSync(targetDir, { recursive: true });
  const config = defaultConfig();
  const configPath = join(targetDir, CONFIG_NAME);
  const baselinePath = join(targetDir, BASELINE_NAME);
  writeFileSync(configPath, configJson(config), "utf-8");
  const baseline: Baseline = {
    model: config.model,
    revision: config.revision,
    pulledAt: new Date().toISOString(),
    files: {},
  };
  writeBaseline(baselinePath, baseline);
  if (flags.json) {
    printJson({
      tool: "hfverify",
      version: VERSION,
      command: "init",
      config: configPath,
      baseline: baselinePath,
      note: "Baseline is empty. Run: hfverify audit --save-baseline hfverify.baseline.json to record current hashes.",
    });
  } else {
    process.stdout.write(`created ${configPath}\n`);
    process.stdout.write(`created ${baselinePath}\n`);
    process.stdout.write(
      "Baseline is empty. Run: hfverify audit --save-baseline hfverify.baseline.json to record current hashes.\n",
    );
  }
  return 0;
}

function configFromFlags(flags: Flags, fallback: Config): Config {
  const configPath = flags.config ?? CONFIG_NAME;
  if (flags.config !== undefined || existsSync(configPath)) {
    return loadConfig(resolve(configPath));
  }
  return fallback;
}

function auditOptionsFrom(
  model: string | undefined,
  flags: Flags,
  config: Config,
): { model: string; dir: string; revision: string; treeFile?: string } {
  return {
    model: model ?? config.model,
    dir: flags.dir ?? config.dir,
    revision: flags.revision ?? config.revision,
    treeFile: flags.treeFile,
  };
}

async function saveBaselineIfRequested(
  result: AuditResult,
  savePath: string | undefined,
): Promise<void> {
  if (savePath === undefined) return;
  if (result.error !== undefined) {
    fail("cannot save a baseline from a failed audit");
  }
  const baseline: Baseline = {
    model: result.model,
    revision: result.revision,
    pulledAt: result.pulledAt,
    files: {},
  };
  for (const file of result.files) {
    if (file.actualSha256 !== null) {
      baseline.files[file.path] = {
        sha256: file.actualSha256,
        status: file.status,
      };
    }
  }
  writeBaseline(savePath, baseline);
}

async function cmdAudit(positional: string[], flags: Flags): Promise<number> {
  const model = positional[0];
  const fallback = defaultConfig();
  const config = configFromFlags(flags, fallback);
  if (
    model === undefined &&
    flags.config === undefined &&
    !existsSync(CONFIG_NAME)
  ) {
    fail("audit needs a model (owner/model) or a hfverify.json config");
  }
  const options = auditOptionsFrom(model, flags, config);
  const result = await runAudit(options);
  await saveBaselineIfRequested(result, flags.saveBaseline);
  if (flags.json) {
    printJson(result);
  } else {
    process.stdout.write(renderAuditText(result, options.dir));
  }
  return result.exitCode;
}

async function cmdCheck(positional: string[], flags: Flags): Promise<number> {
  if (positional.length > 0) fail("check takes no positional arguments");
  const fallback = defaultConfig();
  let config: Config;
  try {
    config = configFromFlags(flags, fallback);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const options = auditOptionsFrom(undefined, flags, config as Config);
  const result = await runAudit(options);
  if (flags.json) {
    printJson(result);
  } else {
    process.stdout.write(renderCheckLine(result));
    process.stdout.write(result.exitCode === 0 ? "GATE PASS\n" : "GATE FAIL\n");
  }
  return result.exitCode;
}

async function cmdDiff(positional: string[], flags: Flags): Promise<number> {
  if (positional.length > 0) fail("diff takes no positional arguments");
  if (flags.baseline === undefined) {
    fail("diff needs --baseline <path>");
  }
  const fallback = defaultConfig();
  let config: Config;
  try {
    config = configFromFlags(flags, fallback);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  let baseline: Baseline;
  try {
    baseline = loadBaseline(resolve(flags.baseline));
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const options = auditOptionsFrom(baseline.model, flags, config);
  const audit = await runAudit(options);
  if (audit.error !== undefined) {
    if (flags.json) {
      printJson(audit);
    } else {
      process.stdout.write(renderAuditText(audit, options.dir));
    }
    return 2;
  }
  const result = diffAgainstBaseline(audit, baseline, flags.baseline);
  if (flags.json) {
    printJson(result);
  } else {
    process.stdout.write(renderDiffText(result));
  }
  return result.exitCode;
}

function cmdExplain(positional: string[], flags: Flags): number {
  const topic = positional[0];
  if (topic === undefined) {
    if (flags.json) {
      printJson({
        tool: "hfverify",
        version: VERSION,
        command: "explain",
        topics: ["lfs", "oid", "limits", "tampered", "revision"],
      });
    } else {
      process.stdout.write(listTopics() + "\n");
    }
    return 0;
  }
  const found = explainTopic(topic);
  if (found === null) {
    fail(`unknown topic: ${topic}. ${listTopics()}`);
  }
  if (flags.json) {
    printJson({
      tool: "hfverify",
      version: VERSION,
      command: "explain",
      topic,
      title: found.title,
      body: found.body,
    });
  } else {
    process.stdout.write(`${found.title}\n`);
    for (const line of found.body) {
      process.stdout.write(`${line}\n`);
    }
  }
  return 0;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    process.stdout.write(HELP);
    return 0;
  }
  if (args[0] === "--version" || args[0] === "-v") {
    process.stdout.write(`hfverify ${VERSION}\n`);
    return 0;
  }
  const command = args[0] as string;
  const rest = args.slice(1);
  const { positional, flags } = parseFlags(rest);
  if (command === "init") return cmdInit(positional, flags);
  if (command === "audit") return cmdAudit(positional, flags);
  if (command === "check") return cmdCheck(positional, flags);
  if (command === "diff") return cmdDiff(positional, flags);
  if (command === "explain") return cmdExplain(positional, flags);
  fail(`unknown command: ${command}. Run: hfverify --help`);
  return 2;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`error: ${message}\n`);
    process.exitCode = 2;
  });
