export type FileStatus =
  "MATCH" | "MISMATCH" | "MISSING" | "EXTRA" | "UNVERIFIED";

export type Verdict = "CLEAN" | "TAMPERED" | "INCOMPLETE" | "UNKNOWN";

/** One file as published on the Hub (tree API entry). */
export interface TreeFile {
  path: string;
  size: number;
  /** LFS oid, the sha256 of the file content, or null for non-LFS files. */
  oid: string | null;
}

export interface FileResult {
  path: string;
  status: FileStatus;
  /** Expected sha256 from the Hub LFS oid, null for non-LFS files. */
  expectedOid: string | null;
  /** Actual sha256 of the local file, null when missing or not hashed. */
  actualSha256: string | null;
  /** Local file size in bytes, null when missing. */
  size: number | null;
}

export interface AuditCounts {
  total: number;
  verified: number;
  match: number;
  mismatch: number;
  missing: number;
  extra: number;
  unverified: number;
}

export interface AuditResult {
  tool: string;
  version: string;
  command: string;
  model: string;
  revision: string;
  /** Commit sha of the model repo on the Hub, when the models API returns it. */
  revisionSha: string | null;
  pulledAt: string;
  verdict: Verdict;
  exitCode: number;
  files: FileResult[];
  counts: AuditCounts;
  /** Set when the audit could not run (network, gated model, bad input). */
  error?: string;
  /** True when the tree came from a recorded local file, not the live API. */
  recordedTree?: boolean;
}

export interface Config {
  model: string;
  dir: string;
  revision: string;
}

export interface BaselineFile {
  sha256: string;
  status: FileStatus;
}

export interface Baseline {
  model: string;
  revision: string;
  pulledAt: string;
  files: Record<string, BaselineFile>;
}

export type DiffKind = "changed" | "missing" | "new" | "fixed" | "ok";

export interface DiffEntry {
  path: string;
  kind: DiffKind;
  baselineSha256: string | null;
  currentSha256: string | null;
}

export interface DiffResult {
  tool: string;
  version: string;
  command: string;
  model: string;
  revision: string;
  pulledAt: string;
  baseline: string;
  regressions: number;
  fixed: number;
  entries: DiffEntry[];
  exitCode: number;
}
