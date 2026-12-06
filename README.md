# hfverify

Verify a directory of downloaded Hugging Face weights against the hashes Hugging Face Hub itself published, in one command.

![hfverify demo](demo/hfverify-demo.gif)

## The problem

Open-weight models are now downloaded millions of times a week, and operators run them locally to keep data in-house. That move shifts the whole verification burden onto the operator. There is no one-line answer to: "is the weights directory I just downloaded byte-for-byte what the publisher published?"

The download tool verifies while it downloads, but only when you download through that tool. A manual download, a cached copy, a mirror, or a copy from another machine bypasses it completely.

## The solution

`hfverify` reads the file tree the Hub publishes for a model revision (public API, no auth, no token) and compares every file in your local directory against the LFS oid the Hub published for it. The LFS oid is the sha256 of the file content, verified live 2026-12-06 against a real download.

```text
$ hfverify audit hf-internal-testing/tiny-random-gpt2 --dir ./weights
files:
  MATCH      model.safetensors  expected 8111d5afb071  actual 8111d5afb071
  MATCH      pytorch_model.bin  expected 4fab47c12996  actual 4fab47c12996
  MATCH      tf_model.h5        expected 9ccb1b43b02b  actual 9ccb1b43b02b
  UNVERIFIED config.json
  ...
Verdict: CLEAN
exit: 0
```

Flip one byte and the same command reports `MISMATCH` and verdict `TAMPERED`, exit 1.

## Install (from source)

The npm package is not published yet. Install from source:

```sh
git clone https://github.com/techdevfun/hfverify.git
cd hfverify
npm install
npm run build
node dist/cli.js --help
```

Node 20 or later. Zero runtime dependencies.

## Usage

```sh
# Scaffold hfverify.json + hfverify.baseline.json in the current directory.
hfverify init

# Audit a weights directory against the Hub tree at a revision.
hfverify audit <owner/model> --dir ./weights [--revision main] [--json]

# One-line CI gate: reads hfverify.json, prints one line, exits 0/1/2.
hfverify check [--config hfverify.json] [--json]

# Regression check against a saved baseline (see below).
hfverify diff --baseline hfverify.baseline.json [--json]

# Explain a concept, with source and check date.
hfverify explain [lfs|oid|limits|tampered|revision]
```

### Verdicts and exit codes

| Verdict | Meaning | Exit |
| --- | --- | --- |
| CLEAN | every verifiable file matches, nothing missing or extra | 0 |
| TAMPERED | at least one file mismatches, or an extra file is present | 1 |
| INCOMPLETE | at least one published file is missing | 1 |
| UNKNOWN | nothing could be verified (gated model, API failure, bad input) | 2 |

### Per-file status

| Status | Meaning |
| --- | --- |
| MATCH | local sha256 equals the Hub LFS oid |
| MISMATCH | local sha256 differs from the Hub LFS oid |
| MISSING | the Hub lists the file, the directory does not have it |
| EXTRA | the directory has a file the Hub tree does not list |
| UNVERIFIED | the Hub stores the file outside LFS, so no hash is published; never counted as MATCH |

### Baselines

Record the current state, then catch later changes:

```sh
hfverify audit <owner/model> --dir ./weights --save-baseline hfverify.baseline.json
# ... later, after a re-download or a suspicious change ...
hfverify diff --baseline hfverify.baseline.json
```

`diff` reports changed, missing, new, and fixed files, and exits 1 on any regression.

### Recorded trees (offline re-audit)

`audit`, `check`, and `diff` accept `--tree-file <path>`: a tree JSON file recorded earlier from the Hub API. This re-audits against recorded metadata without touching the network. The fixtures in `test/fixtures/` are recorded this way (see their `.PROVENANCE.json` sidecars).

## Examples

```sh
# Audit the tiny test model used by the test suite.
hfverify audit hf-internal-testing/tiny-random-gpt2 --dir ./weights

# Audit a real model at a pinned revision, JSON output for CI.
hfverify audit Qwen/Qwen3-0.6B --dir ./qwen3-06b --revision main --json

# Gate a deploy: fail the pipeline unless the weights are CLEAN.
hfverify check || exit 1
```

A sample config lives in `examples/tiny-random-gpt2/hfverify.json`.

## Honest limits

- hfverify proves your local bytes match the bytes the Hub currently publishes at that revision. It does not prove the publisher is trustworthy: if the Hub itself is compromised, the published hash changes with the bytes and the audit still reports MATCH.
- Files the Hub does not store in LFS (config.json, tokenizer files, small text files) have no published hash, so hfverify reports them UNVERIFIED, never MATCH. A repo with no LFS files at all audits as UNKNOWN.
- A gated model (401/403) cannot be audited: hfverify sends no token, by design. A Hub rate limit (429) also reports UNKNOWN rather than guessing.
- hfverify never downloads weights itself; it only reads a directory you already downloaded.
- The audit is a snapshot: if `main` moves after your audit, a later audit can differ. Pin a revision with `--revision` and use `diff --baseline` to catch drift.

## Where rivals beat us

- `huggingface_hub` verifies during download, which is the right place if you download through it. hfverify exists for the cases it cannot see: manual downloads, caches, mirrors, copies.
- Sigstore / model-signing is strictly stronger when the publisher has signed: it authenticates the publisher's identity, while hfverify only compares hashes with the Hub.
- `git lfs fsck` is enough if you only need to know whether local LFS objects are intact against their pointers. It does not compare against the revision the Hub currently publishes, and it gives no verdict or CI exit code.
- `safetensors` format checks are about format safety, not integrity against the publisher.

See also the sibling tools that cover adjacent ground without overlapping: weightpin (drift after you pin, against your own lockfile), weightport (can you run it here), modeldrift (behaviour drift across runs).

## Roadmap

- Publish the npm package (pending owner token decision; install stays from source until then).
- Verify against a pinned tree snapshot file by default in CI (no network at gate time).
- Optional `--strict` mode: fail the gate on any UNVERIFIED file.
- Support Hugging Face datasets repos (same LFS oid mechanism).

## License

MIT. See [LICENSE](LICENSE).
