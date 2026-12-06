import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const ROOT = new URL("..", import.meta.url).pathname;
const CLI = join(ROOT, "dist", "cli.js");
const FIXTURES = join(ROOT, "test", "fixtures");
const TINY_TREE = join(FIXTURES, "tiny-tree.json");
const TINY_SUBSET = join(FIXTURES, "tiny-tree-subset.json");
const WEIGHTS = join(FIXTURES, "weights");

function run(args, cwd) {
  const res = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf-8",
  });
  return {
    code: res.status,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function scratch() {
  return mkdtempSync(join(tmpdir(), "hfverify-e2e-"));
}

function makeWeights(dir, { tamper = false, extra = false } = {}) {
  const weights = join(dir, "weights");
  mkdirSync(weights, { recursive: true });
  copyFileSync(
    join(WEIGHTS, "model.safetensors"),
    join(weights, "model.safetensors"),
  );
  copyFileSync(join(WEIGHTS, "config.json"), join(weights, "config.json"));
  if (tamper) {
    const file = join(weights, "model.safetensors");
    const buf = readFileSync(file);
    buf[100] = buf[100] === 0 ? 1 : 0;
    writeFileSync(file, buf);
  }
  if (extra) {
    writeFileSync(join(weights, "notes.txt"), "operator notes\n");
  }
  return weights;
}

test("e2e: --help and --version exit 0", () => {
  const dir = scratch();
  try {
    const help = run(["--help"], dir);
    assert.equal(help.code, 0);
    assert.ok(help.stdout.includes("hfverify"));
    assert.equal(run(["--version"], dir).code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: unknown command and unknown flag exit 2", () => {
  const dir = scratch();
  try {
    assert.equal(run(["frobnicate"], dir).code, 2);
    assert.equal(run(["audit", "a/b", "--nope"], dir).code, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: init scaffolds config and baseline template", () => {
  const dir = scratch();
  try {
    const res = run(["init", "gate"], dir);
    assert.equal(res.code, 0);
    assert.ok(res.stdout.includes("created gate/hfverify.json"));
    const config = JSON.parse(
      readFileSync(join(dir, "gate", "hfverify.json"), "utf-8"),
    );
    assert.equal(config.model, "hf-internal-testing/tiny-random-gpt2");
    assert.equal(config.dir, "./weights");
    assert.equal(config.revision, "main");
    const baseline = JSON.parse(
      readFileSync(join(dir, "gate", "hfverify.baseline.json"), "utf-8"),
    );
    assert.deepEqual(baseline.files, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: audit against recorded subset tree is CLEAN, exit 0", () => {
  const dir = scratch();
  try {
    makeWeights(dir);
    const res = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.includes("MATCH"));
    assert.ok(res.stdout.includes("model.safetensors"));
    assert.ok(res.stdout.includes("UNVERIFIED"));
    assert.ok(res.stdout.includes("config.json"));
    assert.ok(res.stdout.includes("Verdict: CLEAN"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: audit against the full recorded tree is INCOMPLETE, exit 1", () => {
  const dir = scratch();
  try {
    makeWeights(dir);
    const res = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_TREE,
      ],
      dir,
    );
    assert.equal(res.code, 1, res.stdout + res.stderr);
    assert.ok(res.stdout.includes("MISSING"));
    assert.ok(res.stdout.includes("pytorch_model.bin"));
    assert.ok(res.stdout.includes("Verdict: INCOMPLETE"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: one flipped byte is TAMPERED, exit 1", () => {
  const dir = scratch();
  try {
    makeWeights(dir, { tamper: true });
    const res = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(res.code, 1, res.stdout + res.stderr);
    assert.ok(res.stdout.includes("MISMATCH"));
    assert.ok(res.stdout.includes("Verdict: TAMPERED"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: an extra file is TAMPERED, exit 1", () => {
  const dir = scratch();
  try {
    makeWeights(dir, { extra: true });
    const res = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(res.code, 1, res.stdout + res.stderr);
    assert.ok(res.stdout.includes("EXTRA"));
    assert.ok(res.stdout.includes("notes.txt"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: audit --json returns a parseable result object", () => {
  const dir = scratch();
  try {
    makeWeights(dir);
    const res = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
        "--json",
      ],
      dir,
    );
    assert.equal(res.code, 0, res.stdout + res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.verdict, "CLEAN");
    assert.equal(parsed.counts.match, 1);
    assert.equal(parsed.counts.unverified, 1);
    assert.equal(parsed.recordedTree, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: audit of a missing directory is UNKNOWN, exit 2", () => {
  const dir = scratch();
  try {
    const res = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "no-such-dir",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(res.code, 2);
    assert.ok(res.stdout.includes("UNKNOWN"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: check reads hfverify.json and prints one line, GATE PASS", () => {
  const dir = scratch();
  try {
    makeWeights(dir);
    writeFileSync(
      join(dir, "hfverify.json"),
      JSON.stringify({
        model: "hf-internal-testing/tiny-random-gpt2",
        dir: "./weights",
        revision: "main",
      }),
    );
    const res = run(["check", "--tree-file", TINY_SUBSET], dir);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.startsWith("hfverify check - CLEAN"));
    assert.ok(res.stdout.includes("GATE PASS"));
    const json = run(["check", "--tree-file", TINY_SUBSET, "--json"], dir);
    assert.equal(json.code, 0);
    assert.equal(JSON.parse(json.stdout).verdict, "CLEAN");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: check fails the gate after tampering, exit 1", () => {
  const dir = scratch();
  try {
    makeWeights(dir, { tamper: true });
    writeFileSync(
      join(dir, "hfverify.json"),
      JSON.stringify({
        model: "hf-internal-testing/tiny-random-gpt2",
        dir: "./weights",
        revision: "main",
      }),
    );
    const res = run(["check", "--tree-file", TINY_SUBSET], dir);
    assert.equal(res.code, 1, res.stdout + res.stderr);
    assert.ok(res.stdout.includes("TAMPERED"));
    assert.ok(res.stdout.includes("GATE FAIL"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: diff flags a regression after tampering, then passes after restore", () => {
  const dir = scratch();
  try {
    const weights = makeWeights(dir);
    const baselinePath = join(dir, "baseline.json");
    const save = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
        "--save-baseline",
        baselinePath,
      ],
      dir,
    );
    assert.equal(save.code, 0, save.stdout + save.stderr);
    assert.ok(existsSync(baselinePath));
    const clean = run(
      [
        "audit",
        "hf-internal-testing/tiny-random-gpt2",
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(clean.code, 0);
    // Tamper, then diff must report a regression.
    const file = join(weights, "model.safetensors");
    const buf = readFileSync(file);
    buf[200] = buf[200] === 0 ? 1 : 0;
    writeFileSync(file, buf);
    const reg = run(
      [
        "diff",
        "--baseline",
        baselinePath,
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(reg.code, 1, reg.stdout + reg.stderr);
    assert.ok(reg.stdout.includes("changed"));
    assert.ok(reg.stdout.includes("REGRESSION FOUND"));
    // Restore the file, then diff must pass.
    copyFileSync(join(WEIGHTS, "model.safetensors"), file);
    const ok = run(
      [
        "diff",
        "--baseline",
        baselinePath,
        "--dir",
        "weights",
        "--tree-file",
        TINY_SUBSET,
      ],
      dir,
    );
    assert.equal(ok.code, 0, ok.stdout + ok.stderr);
    assert.ok(ok.stdout.includes("NO REGRESSION"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: diff with a missing baseline file exits 2", () => {
  const dir = scratch();
  try {
    makeWeights(dir);
    const res = run(["diff", "--baseline", join(dir, "nope.json")], dir);
    assert.equal(res.code, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: explain prints topics, oid topic carries the live-checked hash", () => {
  const dir = scratch();
  try {
    const list = run(["explain"], dir);
    assert.equal(list.code, 0);
    assert.ok(list.stdout.includes("oid"));
    const oid = run(["explain", "oid"], dir);
    assert.equal(oid.code, 0);
    assert.ok(
      oid.stdout.includes(
        "8111d5afb0715dbf5a31396d31432cb56370ba23f6650a035ea0fc8a20b4e500",
      ),
    );
    assert.equal(run(["explain", "nope"], dir).code, 2);
    const json = run(["explain", "limits", "--json"], dir);
    assert.equal(json.code, 0);
    assert.equal(JSON.parse(json.stdout).topic, "limits");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("e2e: Qwen3-0.6B recorded tree reports the 1.5 GB file missing, honestly", () => {
  const dir = scratch();
  try {
    mkdirSync(join(dir, "weights"), { recursive: true });
    const res = run(
      [
        "audit",
        "Qwen/Qwen3-0.6B",
        "--dir",
        "weights",
        "--tree-file",
        join(FIXTURES, "qwen3-tree.json"),
      ],
      dir,
    );
    assert.equal(res.code, 1);
    assert.ok(res.stdout.includes("MISSING"));
    assert.ok(res.stdout.includes("model.safetensors"));
    assert.ok(res.stdout.includes("Verdict: INCOMPLETE"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
