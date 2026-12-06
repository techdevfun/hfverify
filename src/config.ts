import { readFileSync, writeFileSync } from "node:fs";
import type { Baseline, Config } from "./types.js";

export const CONFIG_NAME = "hfverify.json";
export const BASELINE_NAME = "hfverify.baseline.json";

export function parseConfig(raw: string): Config {
  const data: unknown = JSON.parse(raw) as unknown;
  if (typeof data !== "object" || data === null) {
    throw new Error("config is not a JSON object");
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj["model"] !== "string" || obj["model"] === "") {
    throw new Error('config is missing a non-empty "model" field');
  }
  if (typeof obj["dir"] !== "string" || obj["dir"] === "") {
    throw new Error('config is missing a non-empty "dir" field');
  }
  const revision =
    typeof obj["revision"] === "string" && obj["revision"] !== ""
      ? obj["revision"]
      : "main";
  return { model: obj["model"], dir: obj["dir"], revision };
}

export function loadConfig(path: string): Config {
  return parseConfig(readFileSync(path, "utf-8"));
}

export function defaultConfig(): Config {
  return {
    model: "hf-internal-testing/tiny-random-gpt2",
    dir: "./weights",
    revision: "main",
  };
}

export function configJson(config: Config): string {
  return JSON.stringify(config, null, 2) + "\n";
}

export function parseBaseline(raw: string): Baseline {
  const data: unknown = JSON.parse(raw) as unknown;
  if (typeof data !== "object" || data === null) {
    throw new Error("baseline is not a JSON object");
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj["model"] !== "string" || obj["model"] === "") {
    throw new Error('baseline is missing a non-empty "model" field');
  }
  if (typeof obj["files"] !== "object" || obj["files"] === null) {
    throw new Error('baseline is missing a "files" object');
  }
  const files = obj["files"] as Record<string, unknown>;
  const parsedFiles: Baseline["files"] = {};
  for (const [path, entry] of Object.entries(files)) {
    if (typeof entry !== "object" || entry === null) {
      throw new Error(`baseline entry for ${path} is not an object`);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e["sha256"] !== "string" || typeof e["status"] !== "string") {
      throw new Error(`baseline entry for ${path} is missing sha256/status`);
    }
    parsedFiles[path] = { sha256: e["sha256"], status: e["status"] as never };
  }
  return {
    model: obj["model"],
    revision: typeof obj["revision"] === "string" ? obj["revision"] : "main",
    pulledAt: typeof obj["pulledAt"] === "string" ? obj["pulledAt"] : "",
    files: parsedFiles,
  };
}

export function loadBaseline(path: string): Baseline {
  return parseBaseline(readFileSync(path, "utf-8"));
}

export function writeBaseline(path: string, baseline: Baseline): void {
  writeFileSync(path, JSON.stringify(baseline, null, 2) + "\n", "utf-8");
}
