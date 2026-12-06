export const EXPLAIN_TOPICS = [
  "lfs",
  "oid",
  "limits",
  "tampered",
  "revision",
] as const;

export type ExplainTopic = (typeof EXPLAIN_TOPICS)[number];

const TOPICS: Record<ExplainTopic, { title: string; body: string[] }> = {
  lfs: {
    title: "Git LFS and model weights",
    body: [
      "Hugging Face stores large model files with Git LFS (Large File Storage).",
      "The Git repo itself only holds a small pointer file; the real bytes live in LFS storage.",
      "The Hub tree API publishes, for every LFS file, an oid and a size.",
      "hfverify compares your local bytes against that published oid.",
      "Source: Hugging Face Hub docs, hub API reference. Checked 2026-12-06.",
    ],
  },
  oid: {
    title: "What the LFS oid is",
    body: [
      "The LFS oid is the sha256 hash of the file content, in lowercase hex.",
      "Verified live 2026-12-06: the model.safetensors of hf-internal-testing/tiny-random-gpt2",
      "has LFS oid 8111d5afb0715dbf5a31396d31432cb56370ba23f6650a035ea0fc8a20b4e500,",
      "and sha256sum of the file downloaded from the Hub CDN returns exactly that value.",
      "So when hfverify reports MATCH, it means your bytes hash to the value the Hub published.",
      "Source: GET /api/models/hf-internal-testing/tiny-random-gpt2/tree/main, checked 2026-12-06.",
    ],
  },
  limits: {
    title: "Honest limits",
    body: [
      "hfverify proves your local bytes match the bytes the Hub currently publishes at that revision.",
      "It does NOT prove the publisher is trustworthy: if the Hub itself is compromised,",
      "the published hash changes with the bytes and the audit still reports MATCH.",
      "Files the Hub does not store in LFS (config.json, tokenizer files, small text files)",
      "have no published hash, so hfverify reports them UNVERIFIED, never MATCH.",
      "A gated model (401/403) cannot be audited: hfverify sends no token, by design.",
      "hfverify never downloads weights itself; it only reads a directory you already downloaded.",
      "Source: this tool's own design notes. Checked 2026-12-06.",
    ],
  },
  tampered: {
    title: "What TAMPERED means",
    body: [
      "TAMPERED means at least one published file in the directory does not hash to the Hub value,",
      "or the directory contains a file the Hub tree does not list (EXTRA).",
      "A single flipped byte changes the sha256 completely, so even a tiny edit is caught.",
      "Do not run the model until you re-download the flagged files and the audit reports CLEAN.",
      "A MISSING file is reported separately as INCOMPLETE, not TAMPERED.",
      "Source: this tool's own verdict rules. Checked 2026-12-06.",
    ],
  },
  revision: {
    title: "Revisions and drift",
    body: [
      "The Hub tree is read at one revision, default main. The audit records the revision,",
      "the repo commit sha when the models API returns it, and the date the metadata was pulled.",
      "If main moves after your audit, a later audit can report different results: that is drift,",
      "not tampering. Pin a revision with --revision to make audits repeatable.",
      "Use hfverify diff --baseline to catch changes against a previously recorded baseline.",
      "Source: Hugging Face Hub docs, hub API reference. Checked 2026-12-06.",
    ],
  },
};

export function explainTopic(
  topic: string,
): { title: string; body: string[] } | null {
  if ((EXPLAIN_TOPICS as readonly string[]).includes(topic)) {
    return TOPICS[topic as ExplainTopic];
  }
  return null;
}

export function listTopics(): string {
  return `topics: ${EXPLAIN_TOPICS.join(", ")}\nusage: hfverify explain [topic]`;
}
