import type { AuditResult, Baseline, DiffEntry, DiffResult } from "./types.js";
import { VERSION } from "./audit.js";

/**
 * Compare a fresh audit against a saved baseline.
 * - changed: baseline hash differs from the current hash
 * - missing: a baseline file is gone
 * - new: a verified file that was not in the baseline
 * - fixed: the baseline recorded a MISMATCH and the file now matches
 * - ok: hash unchanged
 * UNVERIFIED files carry no hash, so they never count as regressions.
 */
export function diffAgainstBaseline(
  audit: AuditResult,
  baseline: Baseline,
  baselinePath: string,
): DiffResult {
  const entries: DiffEntry[] = [];
  const currentByPath = new Map(audit.files.map((f) => [f.path, f] as const));

  for (const [path, base] of Object.entries(baseline.files)) {
    const current = currentByPath.get(path);
    if (current === undefined || current.status === "MISSING") {
      entries.push({
        path,
        kind: "missing",
        baselineSha256: base.sha256,
        currentSha256: null,
      });
    } else if (current.actualSha256 === null) {
      entries.push({
        path,
        kind: "ok",
        baselineSha256: base.sha256,
        currentSha256: null,
      });
    } else if (current.actualSha256 === base.sha256) {
      if (base.status === "MISMATCH") {
        entries.push({
          path,
          kind: "fixed",
          baselineSha256: base.sha256,
          currentSha256: current.actualSha256,
        });
      } else {
        entries.push({
          path,
          kind: "ok",
          baselineSha256: base.sha256,
          currentSha256: current.actualSha256,
        });
      }
    } else {
      entries.push({
        path,
        kind: "changed",
        baselineSha256: base.sha256,
        currentSha256: current.actualSha256,
      });
    }
  }
  for (const file of audit.files) {
    if (file.status !== "MATCH" && file.status !== "MISMATCH") continue;
    if (!(file.path in baseline.files)) {
      entries.push({
        path: file.path,
        kind: "new",
        baselineSha256: null,
        currentSha256: file.actualSha256,
      });
    }
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));

  const regressions = entries.filter(
    (e) => e.kind === "changed" || e.kind === "missing" || e.kind === "new",
  ).length;
  const fixed = entries.filter((e) => e.kind === "fixed").length;

  return {
    tool: "hfverify",
    version: VERSION,
    command: "diff",
    model: audit.model,
    revision: audit.revision,
    pulledAt: new Date().toISOString(),
    baseline: baselinePath,
    regressions,
    fixed,
    entries,
    exitCode: regressions > 0 ? 1 : 0,
  };
}
