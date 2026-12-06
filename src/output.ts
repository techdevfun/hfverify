import type { AuditResult, DiffResult } from "./types.js";

function shortHash(value: string | null): string {
  if (value === null) return "-";
  return value.slice(0, 12);
}

export function renderAuditText(result: AuditResult, dir: string): string {
  const lines: string[] = [];
  lines.push(
    `hfverify ${result.version} - audit ${result.model}@${result.revision}`,
  );
  if (result.revisionSha !== null) {
    lines.push(`revision sha: ${result.revisionSha}`);
  }
  lines.push(`directory: ${dir}`);
  lines.push(`metadata pulled: ${result.pulledAt}`);
  if (result.recordedTree === true) {
    lines.push("note: tree from a recorded file, not the live Hub API");
  }
  if (result.error !== undefined) {
    lines.push("");
    lines.push(`error: ${result.error}`);
    lines.push(`Verdict: ${result.verdict}`);
    lines.push(`exit: ${result.exitCode}`);
    return lines.join("\n") + "\n";
  }
  lines.push("");
  lines.push("files:");
  for (const file of result.files) {
    const expected = shortHash(file.expectedOid);
    const actual = shortHash(file.actualSha256);
    lines.push(
      `  ${file.status.padEnd(10)} ${file.path}  expected ${expected}  actual ${actual}`,
    );
  }
  lines.push("");
  const c = result.counts;
  lines.push(
    `summary: ${c.verified} verified (${c.match} match, ${c.mismatch} mismatch), ` +
      `${c.missing} missing, ${c.extra} extra, ${c.unverified} unverified`,
  );
  lines.push(`Verdict: ${result.verdict}`);
  lines.push(`exit: ${result.exitCode}`);
  return lines.join("\n") + "\n";
}

export function renderDiffText(result: DiffResult): string {
  const lines: string[] = [];
  lines.push(
    `hfverify ${result.version} - diff ${result.model}@${result.revision}`,
  );
  lines.push(`baseline: ${result.baseline}`);
  lines.push(`checked: ${result.pulledAt}`);
  lines.push("");
  if (result.entries.length === 0) {
    lines.push("no files to compare");
  } else {
    for (const entry of result.entries) {
      lines.push(`  ${entry.kind.padEnd(8)} ${entry.path}`);
    }
  }
  lines.push("");
  lines.push(
    `summary: ${result.regressions} regression(s), ${result.fixed} file(s) fixed since baseline`,
  );
  lines.push(result.regressions > 0 ? "REGRESSION FOUND" : "NO REGRESSION");
  lines.push(`exit: ${result.exitCode}`);
  return lines.join("\n") + "\n";
}

export function renderCheckLine(result: AuditResult): string {
  const c = result.counts;
  return (
    `hfverify check - ${result.verdict} (${c.verified} verified, ` +
    `${c.mismatch} mismatch, ${c.missing} missing, ${c.extra} extra, ` +
    `${c.unverified} unverified) - ${result.model}@${result.revision}\n`
  );
}
