#!/usr/bin/env bash
set -euo pipefail

# Downloads one small Qwen3 0.6B GGUF model to the machine running this script.
# Weights are not committed to GitHub because they are a large binary file.
MODEL_REPO="bartowski/Qwen_Qwen3-0.6B-GGUF"
MODEL_FILE="Qwen3-0.6B-Q4_K_M.gguf"
MODEL_DIR="${MODEL_DIR:-models/qwen3-0.6b}"

if ! command -v hf >/dev/null 2>&1; then
  python -m pip install --upgrade huggingface_hub
fi

mkdir -p "$MODEL_DIR"
hf download "$MODEL_REPO" "$MODEL_FILE" --local-dir "$MODEL_DIR"

MODEL_PATH="$MODEL_DIR/$MODEL_FILE"
if [[ ! -s "$MODEL_PATH" ]]; then
  echo "Download did not produce a non-empty model file: $MODEL_PATH" >&2
  exit 1
fi

printf '\nDownloaded file: %s\n' "$MODEL_PATH"
du -h "$MODEL_PATH"
printf '\nNext: install/use a GGUF runtime such as llama.cpp to run inference.\n'
printf 'This script downloads the model; it does not itself run or train the model.\n'
