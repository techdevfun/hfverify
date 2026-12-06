import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { computeVerdict, verdictExitCode } from "../dist/audit.js";
import { diffAgainstBaseline } from "../dist/baseline.js";
import {
  configJson,
  defaultConfig,
  parseBaseline,
  parseConfig,
} from "../dist/config.js";
import { sha256File } from "../dist/hash.js";
import { parseRevisionSha, parseTreeEntries } from "../dist/hf.js";
import { explainTopic, listTopics } from "../dist/explain.js";

const FIXTURES = new URL("./fixtures/", import.meta.url).pathname;

test("hash: known content hashes to the published sha256", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hfverify-hash-"));
  try {
    const file = join(dir, "a.txt");
    writeFileSync(file, "hello world\n");
    const digest = await sha256File(file);
    assert.equal(
      digest,
      "a948904f2f0f479b8f8197694b30184b0d2ed1c1cd2a1ec0fb85d299a192a447",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hash: empty file hashes to the known empty sha256", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hfverify-hash-"));
  try {
    const file = join(dir, "empty.bin");
    writeFileSync(file, "");
    const digest = await sha256File(file);
    assert.equal(
      digest,
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hash: streaming works on a large sparse file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hfverify-hash-"));
  try {
    const file = join(dir, "big.bin");
    writeFileSync(file, "");
    truncateSync(file, 64 * 1024 * 1024);
    const digest = await sha256File(file);
    assert.match(digest, /^[0-9a-f]{64}$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hash: missing file rejects", async () => {
  await assert.rejects(sha256File(join(tmpdir(), "hfverify-no-such-file")));
});

test("tree parse: LFS entries keep oid, plain entries get null", () => {
  const payload = JSON.parse(
    readFileSync(join(FIXTURES, "tiny-tree.json"), "utf-8"),
  );
  const files = parseTreeEntries(payload);
  assert.equal(files.length, 10);
  const weights = files.find((f) => f.path === "model.safetensors");
  assert.equal(
    weights?.oid,
    "8111d5afb0715dbf5a31396d31432cb56370ba23f6650a035ea0fc8a20b4e500",
  );
  const config = files.find((f) => f.path === "config.json");
  assert.equal(config?.oid, null);
});

test("tree parse: directories are skipped, non-array throws", () => {
  const files = parseTreeEntries([
    { type: "directory", path: "sub", size: 0 },
    { type: "file", path: "a.txt", size: 3 },
    { type: "file", path: "b.bin", size: 9, lfs: { oid: "abc", size: 9 } },
  ]);
  assert.deepEqual(files, [
    { path: "a.txt", size: 3, oid: null },
    { path: "b.bin", size: 9, oid: "abc" },
  ]);
  assert.throws(() => parseTreeEntries({}), /not an array/);
});

test("tree parse: Qwen3-0.6B recorded metadata has the 1.5 GB LFS oid", () => {
  const payload = JSON.parse(
    readFileSync(join(FIXTURES, "qwen3-tree.json"), "utf-8"),
  );
  const files = parseTreeEntries(payload);
  const weights = files.find((f) => f.path === "model.safetensors");
  assert.equal(weights?.oid?.slice(0, 16), "f47f71177f32bcd1");
  assert.equal(weights?.size, 1503300328);
});

test("revision sha: parsed from models API payload, null otherwise", () => {
  assert.equal(parseRevisionSha({ sha: "abc123" }), "abc123");
  assert.equal(parseRevisionSha({}), null);
  assert.equal(parseRevisionSha(null), null);
});

function counts(overrides = {}) {
  return {
    total: 0,
    verified: 0,
    match: 0,
    mismatch: 0,
    missing: 0,
    extra: 0,
    unverified: 0,
    ...overrides,
  };
}

test("verdict: all match is CLEAN, exit 0", () => {
  assert.equal(computeVerdict(counts({ verified: 2, match: 2 })), "CLEAN");
  assert.equal(verdictExitCode("CLEAN"), 0);
});

test("verdict: match plus unverified is still CLEAN", () => {
  assert.equal(
    computeVerdict(counts({ verified: 1, match: 1, unverified: 8 })),
    "CLEAN",
  );
});

test("verdict: any mismatch is TAMPERED, exit 1", () => {
  assert.equal(
    computeVerdict(counts({ verified: 2, match: 1, mismatch: 1 })),
    "TAMPERED",
  );
  assert.equal(verdictExitCode("TAMPERED"), 1);
});

test("verdict: extra file alone is TAMPERED", () => {
  assert.equal(
    computeVerdict(counts({ verified: 1, match: 1, extra: 1 })),
    "TAMPERED",
  );
});

test("verdict: missing file with no mismatch is INCOMPLETE, exit 1", () => {
  assert.equal(
    computeVerdict(counts({ verified: 1, match: 1, missing: 1 })),
    "INCOMPLETE",
  );
  assert.equal(verdictExitCode("INCOMPLETE"), 1);
});

test("verdict: mismatch beats missing (TAMPERED wins)", () => {
  assert.equal(
    computeVerdict(counts({ verified: 2, match: 1, mismatch: 1, missing: 1 })),
    "TAMPERED",
  );
});

test("verdict: nothing verifiable is UNKNOWN, exit 2", () => {
  assert.equal(computeVerdict(counts({ unverified: 3 })), "UNKNOWN");
  assert.equal(verdictExitCode("UNKNOWN"), 2);
});

test("config: parse round-trips through configJson", () => {
  const config = defaultConfig();
  assert.equal(config.model, "hf-internal-testing/tiny-random-gpt2");
  assert.equal(config.revision, "main");
  const parsed = parseConfig(configJson(config));
  assert.deepEqual(parsed, config);
});

test("config: missing model throws, revision defaults to main", () => {
  assert.throws(() => parseConfig('{"dir": "./w"}'), /model/);
  assert.throws(() => parseConfig('{"model": "a/b"}'), /dir/);
  assert.equal(parseConfig('{"model": "a/b", "dir": "./w"}').revision, "main");
  assert.throws(() => parseConfig("not json"), /Unexpected token/);
});

test("baseline: parse validates entries", () => {
  const raw = JSON.stringify({
    model: "a/b",
    revision: "main",
    pulledAt: "2026-12-06T00:00:00.000Z",
    files: { "x.bin": { sha256: "aa", status: "MATCH" } },
  });
  const base = parseBaseline(raw);
  assert.equal(base.files["x.bin"]?.sha256, "aa");
  assert.throws(() => parseBaseline('{"model": "a/b"}'), /files/);
  assert.throws(
    () =>
      parseBaseline(
        '{"model": "a/b", "files": {"x": {"sha256": 1, "status": "MATCH"}}}',
      ),
    /sha256/,
  );
});

function auditLike(files) {
  return {
    tool: "hfverify",
    version: "0.1.0",
    command: "audit",
    model: "a/b",
    revision: "main",
    revisionSha: null,
    pulledAt: "2026-12-06T00:00:00.000Z",
    verdict: "CLEAN",
    exitCode: 0,
    files,
    counts: counts(),
  };
}

test("diff: changed + missing + new are regressions, exit 1", () => {
  const baseline = parseBaseline(
    JSON.stringify({
      model: "a/b",
      revision: "main",
      pulledAt: "2026-12-06T00:00:00.000Z",
      files: {
        "a.bin": { sha256: "11", status: "MATCH" },
        "b.bin": { sha256: "22", status: "MATCH" },
      },
    }),
  );
  const result = diffAgainstBaseline(
    auditLike([
      {
        path: "a.bin",
        status: "MISMATCH",
        expectedOid: "11",
        actualSha256: "99",
        size: 1,
      },
      {
        path: "c.bin",
        status: "MATCH",
        expectedOid: "33",
        actualSha256: "33",
        size: 1,
      },
    ]),
    baseline,
    "hfverify.baseline.json",
  );
  assert.equal(result.exitCode, 1);
  assert.equal(result.regressions, 3);
  const kinds = Object.fromEntries(result.entries.map((e) => [e.path, e.kind]));
  assert.equal(kinds["a.bin"], "changed");
  assert.equal(kinds["b.bin"], "missing");
  assert.equal(kinds["c.bin"], "new");
});

test("diff: file fixed since a MISMATCH baseline is reported, exit 0", () => {
  const baseline = parseBaseline(
    JSON.stringify({
      model: "a/b",
      revision: "main",
      pulledAt: "2026-12-06T00:00:00.000Z",
      files: { "a.bin": { sha256: "11", status: "MISMATCH" } },
    }),
  );
  const result = diffAgainstBaseline(
    auditLike([
      {
        path: "a.bin",
        status: "MATCH",
        expectedOid: "11",
        actualSha256: "11",
        size: 1,
      },
    ]),
    baseline,
    "hfverify.baseline.json",
  );
  assert.equal(result.exitCode, 0);
  assert.equal(result.fixed, 1);
  assert.equal(result.entries[0]?.kind, "fixed");
});

test("diff: identical baseline is clean, exit 0", () => {
  const baseline = parseBaseline(
    JSON.stringify({
      model: "a/b",
      revision: "main",
      pulledAt: "2026-12-06T00:00:00.000Z",
      files: { "a.bin": { sha256: "11", status: "MATCH" } },
    }),
  );
  const result = diffAgainstBaseline(
    auditLike([
      {
        path: "a.bin",
        status: "MATCH",
        expectedOid: "11",
        actualSha256: "11",
        size: 1,
      },
    ]),
    baseline,
    "hfverify.baseline.json",
  );
  assert.equal(result.exitCode, 0);
  assert.equal(result.regressions, 0);
});

test("explain: every topic has a title, body and source line", () => {
  for (const topic of ["lfs", "oid", "limits", "tampered", "revision"]) {
    const found = explainTopic(topic);
    assert.ok(found, topic);
    assert.ok(found.title.length > 0);
    assert.ok(found.body.length >= 3);
    assert.ok(found.body.some((line) => line.includes("Source:")));
  }
  assert.equal(explainTopic("nope"), null);
  assert.ok(listTopics().includes("oid"));
});
