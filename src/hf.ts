import { readFileSync } from "node:fs";
import type { TreeFile } from "./types.js";

export const HF_API = "https://huggingface.co/api";

/** Parse one tree API response into flat file entries. */
export function parseTreeEntries(payload: unknown): TreeFile[] {
  if (!Array.isArray(payload)) {
    throw new Error("tree API response is not an array");
  }
  const files: TreeFile[] = [];
  for (const entry of payload) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (e["type"] !== "file") continue;
    if (typeof e["path"] !== "string") continue;
    if (typeof e["size"] !== "number") continue;
    let oid: string | null = null;
    if (typeof e["lfs"] === "object" && e["lfs"] !== null) {
      const lfs = e["lfs"] as Record<string, unknown>;
      if (typeof lfs["oid"] === "string") oid = lfs["oid"];
    }
    files.push({ path: e["path"], size: e["size"], oid });
  }
  return files;
}

export function parseRevisionSha(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const sha = (payload as Record<string, unknown>)["sha"];
  return typeof sha === "string" ? sha : null;
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "hfverify/0.1.0",
      Accept: "application/json",
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `Hugging Face Hub refused the request (HTTP ${res.status}). ` +
        `The model may be gated, or the unauthenticated rate limit was hit. ` +
        `hfverify never sends a token, so gated models cannot be audited.`,
    );
  }
  if (res.status === 404) {
    throw new Error(
      `model or revision not found on the Hub (HTTP 404): ${url}`,
    );
  }
  if (res.status === 429) {
    throw new Error(
      "Hugging Face Hub rate limit hit (HTTP 429). Try again later; " +
        "the audit reports UNKNOWN rather than guessing.",
    );
  }
  if (!res.ok) {
    throw new Error(
      `Hugging Face Hub request failed (HTTP ${res.status}): ${url}`,
    );
  }
  return (await res.json()) as unknown;
}

/** Fetch the file tree of a model repo at a revision, public API, no auth. */
export async function fetchTree(
  model: string,
  revision: string,
): Promise<TreeFile[]> {
  const url = `${HF_API}/models/${model}/tree/${encodeURIComponent(revision)}`;
  const payload = await fetchJson(url);
  return parseTreeEntries(payload);
}

/** Best-effort revision commit sha; returns null instead of failing. */
export async function fetchRevisionSha(model: string): Promise<string | null> {
  try {
    const payload = await fetchJson(`${HF_API}/models/${model}`);
    return parseRevisionSha(payload);
  } catch {
    return null;
  }
}

/** Read a recorded tree file (JSON array as returned by the tree API). */
export function readRecordedTree(path: string): TreeFile[] {
  const raw = readFileSync(path, "utf-8");
  const payload: unknown = JSON.parse(raw) as unknown;
  return parseTreeEntries(payload);
}
