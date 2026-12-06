#!/usr/bin/env bash
# Capture the demo transcript from the REAL CLI (no hand-edited output).
# Runs from inside a scratch dir with relative paths, so the transcript
# never contains the builder's absolute paths. The audited weights are
# the real tiny-random-gpt2 files downloaded from the public Hub CDN
# (no auth); the tamper step flips one byte with python3.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRATCH=/tmp/hfverify-demo
BIN="$SCRATCH/bin"
rm -rf "$SCRATCH"
mkdir -p "$BIN" "$ROOT/demo" "$SCRATCH/weights"
ln -sf "$ROOT/dist/cli.js" "$BIN/hfverify"
chmod +x "$ROOT/dist/cli.js"

# Real weights, downloaded from the public Hub CDN (no auth).
for f in model.safetensors pytorch_model.bin tf_model.h5 config.json merges.txt tokenizer.json tokenizer_config.json vocab.json special_tokens_map.json .gitattributes; do
  curl -sSL -o "$SCRATCH/weights/$f" "https://huggingface.co/hf-internal-testing/tiny-random-gpt2/resolve/main/$f"
done

export PATH="$BIN:$PATH"

OUT="$ROOT/demo/transcript.txt"
cd "$SCRATCH"
{
  echo "# hfverify demo - real CLI output"
  echo "# (init -> audit tiny model CLEAN -> flip 1 byte -> audit TAMPERED -> check gate -> explain oid)"
  echo ""
  echo "$ hfverify init"
  hfverify init
  echo ""
  echo "$ hfverify audit hf-internal-testing/tiny-random-gpt2 --dir ./weights"
  hfverify audit hf-internal-testing/tiny-random-gpt2 --dir ./weights || true
  echo ""
  echo "$ python3 -c \"flip one byte of model.safetensors\""
  python3 -c "
data = open('weights/model.safetensors', 'rb').read()
b = bytearray(data)
b[100] = b[100] ^ 0x01
open('weights/model.safetensors', 'wb').write(bytes(b))
print('flipped 1 byte at offset 100')
"
  echo ""
  echo "$ hfverify audit hf-internal-testing/tiny-random-gpt2 --dir ./weights"
  hfverify audit hf-internal-testing/tiny-random-gpt2 --dir ./weights || true
  echo ""
  echo "$ hfverify check"
  hfverify check || echo "exit: $?"
  echo ""
  echo "$ hfverify explain oid"
  hfverify explain oid
} > "$OUT" 2>&1

echo "transcript written: $OUT ($(wc -l < "$OUT") lines)"
