import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const ROOT = new URL("..", import.meta.url).pathname;
const CLI = join(ROOT, "dist", "cli.js");
const FIXTURES = join(ROOT, "test", "fixtures");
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

function networkDown(stdout, stderr) {
  const text = `${stdout}\n${stderr}`;
  return (
    text.includes("fetch failed") ||
    text.includes("ECONNREFUSED") ||
    text.includes("ENOTFOUND") ||
    text.includes("429") ||
    text.includes("403")
  );
}

test("live: real audit of tiny-random-gpt2 against the live Hub is CLEAN", () => {
  const dir = mkdtempSync(join(tmpdir(), "hfverify-live-"));
  try {
    const weights = join(dir, "weights");
    mkdirSync(weights, { recursive: true });
    copyFileSync(
      join(WEIGHTS, "model.safetensors"),
      join(weights, "model.safetensors"),
    );
    copyFileSync(join(WEIGHTS, "config.json"), join(weights, "config.json"));
    // Only the two files above are present; the other LFS files are missing,
    // so the live verdict is INCOMPLETE. To assert a real CLEAN, download
    // the remaining LFS files with plain curl (public, no auth).
    const dl = spawnSync(
      "curl",
      [
        "-sSL",
        "-o",
        join(weights, "pytorch_model.bin"),
        "https://huggingface.co/hf-internal-testing/tiny-random-gpt2/resolve/main/pytorch_model.bin",
      ],
      { encoding: "utf-8" },
    );
    const dl2 = spawnSync(
      "curl",
      [
        "-sSL",
        "-o",
        join(weights, "tf_model.h5"),
        "https://huggingface.co/hf-internal-testing/tiny-random-gpt2/resolve/main/tf_model.h5",
      ],
      { encoding: "utf-8" },
    );
    if (dl.status !== 0 || dl2.status !== 0) {
      console.log("# SKIP live CLEAN audit: weight download failed");
      return;
    }
    for (const name of [
      "merges.txt",
      "tokenizer.json",
      "tokenizer_config.json",
      "vocab.json",
      "special_tokens_map.json",
      ".gitattributes",
    ]) {
      const r = spawnSync(
        "curl",
        [
          "-sSL",
          "-o",
          join(weights, name),
          `https://huggingface.co/hf-internal-testing/tiny-random-gpt2/resolve/main/${name}`,
        ],
        { encoding: "utf-8" },
      );
      if (r.status !== 0) {
        console.log(`# SKIP live CLEAN audit: download of ${name} failed`);
        return;
      }
    }
    const res = run(
      ["audit", "hf-internal-testing/tiny-random-gpt2", "--dir", "weights"],
      dir,
    );
    if (res.code === 2 && networkDown(res.stdout, res.stderr)) {
      console.log("# SKIP live CLEAN audit: Hub API unavailable (soft skip)");
      return;
    }
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.includes("Verdict: CLEAN"));
    assert.ok(res.stdout.includes("3 verified"));
    assert.ok(
      res.stdout.includes(
        "revision sha: 71034c5d8bde858ff824298bdedc65515b97d2b9",
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("live: npm package name hfverify is still unclaimed (404)", async () => {
  let res;
  try {
    res = await fetch("https://registry.npmjs.org/hfverify");
  } catch {
    console.log("# SKIP npm name check: registry unreachable (soft skip)");
    return;
  }
  assert.equal(res.status, 404, `npm hfverify returned ${res.status}`);
});

test("live: org repo techdevfun/hfverify is 404 now or 200 after flip", async () => {
  let res;
  try {
    res = await fetch("https://api.github.com/repos/techdevfun/hfverify", {
      headers: { "User-Agent": "hfverify-live-test" },
    });
  } catch {
    console.log("# SKIP org repo check: GitHub API unreachable (soft skip)");
    return;
  }
  assert.ok(
    res.status === 404 || res.status === 200,
    `org repo returned ${res.status}`,
  );
});
