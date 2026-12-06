import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { sha256File } from "./hash.js";
import { fetchRevisionSha, fetchTree, readRecordedTree } from "./hf.js";
import type {
  AuditCounts,
  AuditResult,
  FileResult,
  FileStatus,
  TreeFile,
  Verdict,
} from "./types.js";

export const VERSION = "0.1.0";

export interface AuditOptions {
  model: string;
  dir: string;
  revision: string;
  /** When set, use this recorded tree file instead of the live API. */
  treeFile?: string;
}

/** Pure verdict rule, unit-tested on its own. */
export function computeVerdict(counts: AuditCounts): Verdict {
  if (counts.mismatch > 0) return "TAMPERED";
  if (counts.extra > 0) return "TAMPERED";
  if (counts.missing > 0) return "INCOMPLETE";
  if (counts.verified === 0) return "UNKNOWN";
  return "CLEAN";
}

export function verdictExitCode(verdict: Verdict): number {
  if (verdict === "CLEAN") return 0;
  if (verdict === "TAMPERED" || verdict === "INCOMPLETE") return 1;
  return 2;
}

/** Recursively list regular files under dir, as paths relative to dir. */
export function listLocalFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (sub: string): void => {
    const entries = readdirSync(join(dir, sub), { withFileTypes: true });
    for (const entry of entries) {
      const rel = sub === "" ? entry.name : `${sub}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(rel);
      } else if (entry.isFile()) {
        out.push(rel);
      }
    }
  };
  walk("");
  return out.sort();
}

function countResults(files: FileResult[]): AuditCounts {
  const counts: AuditCounts = {
    total: files.length,
    verified: 0,
    match: 0,
    mismatch: 0,
    missing: 0,
    extra: 0,
    unverified: 0,
  };
  for (const f of files) {
    if (f.status === "MATCH") {
      counts.match += 1;
      counts.verified += 1;
    } else if (f.status === "MISMATCH") {
      counts.mismatch += 1;
      counts.verified += 1;
    } else if (f.status === "MISSING") {
      counts.missing += 1;
    } else if (f.status === "EXTRA") {
      counts.extra += 1;
    } else {
      counts.unverified += 1;
    }
  }
  return counts;
}

function unknownResult(
  options: AuditOptions,
  error: string,
  recordedTree: boolean,
): AuditResult {
  const counts: AuditCounts = {
    total: 0,
    verified: 0,
    match: 0,
    mismatch: 0,
    missing: 0,
    extra: 0,
    unverified: 0,
  };
  return {
    tool: "hfverify",
    version: VERSION,
    command: "audit",
    model: options.model,
    revision: options.revision,
    revisionSha: null,
    pulledAt: new Date().toISOString(),
    verdict: "UNKNOWN",
    exitCode: 2,
    files: [],
    counts,
    error,
    recordedTree,
  };
}

export async function runAudit(options: AuditOptions): Promise<AuditResult> {
  const recordedTree = options.treeFile !== undefined;
  if (!existsSync(options.dir) || !statSync(options.dir).isDirectory()) {
    return unknownResult(
      options,
      `directory not found: ${options.dir}`,
      recordedTree,
    );
  }

  let tree: TreeFile[];
  let revisionSha: string | null = null;
  try {
    if (options.treeFile !== undefined) {
      tree = readRecordedTree(options.treeFile);
    } else {
      tree = await fetchTree(options.model, options.revision);
      revisionSha = await fetchRevisionSha(options.model);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return unknownResult(options, message, recordedTree);
  }

  const localFiles = listLocalFiles(options.dir);
  const localSet = new Set(localFiles);
  const treePaths = new Set(tree.map((t) => t.path));

  const results: FileResult[] = [];
  for (const entry of tree) {
    const localPath = join(options.dir, entry.path);
    if (entry.oid === null) {
      results.push({
        path: entry.path,
        status: "UNVERIFIED",
        expectedOid: null,
        actualSha256: null,
        size: localSet.has(entry.path) ? statSync(localPath).size : null,
      });
      continue;
    }
    if (!localSet.has(entry.path)) {
      results.push({
        path: entry.path,
        status: "MISSING",
        expectedOid: entry.oid,
        actualSha256: null,
        size: null,
      });
      continue;
    }
    const actual = await sha256File(localPath);
    const status: FileStatus = actual === entry.oid ? "MATCH" : "MISMATCH";
    results.push({
      path: entry.path,
      status,
      expectedOid: entry.oid,
      actualSha256: actual,
      size: statSync(localPath).size,
    });
  }
  for (const local of localFiles) {
    if (!treePaths.has(local)) {
      results.push({
        path: local,
        status: "EXTRA",
        expectedOid: null,
        actualSha256: await sha256File(join(options.dir, local)),
        size: statSync(join(options.dir, local)).size,
      });
    }
  }
  results.sort((a, b) => a.path.localeCompare(b.path));

  const counts = countResults(results);
  const verdict = computeVerdict(counts);
  return {
    tool: "hfverify",
    version: VERSION,
    command: "audit",
    model: options.model,
    revision: options.revision,
    revisionSha,
    pulledAt: new Date().toISOString(),
    verdict,
    exitCode: verdictExitCode(verdict),
    files: results,
    counts,
    recordedTree,
  };
}
