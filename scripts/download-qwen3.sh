#!/usr/bin/env bash
set -euo pipefail

# Downloads the official Qwen3 0.6B GGUF Q4_K_M model locally.
# Model weights are intentionally not committed to GitHub because the file is large.
MODEL_REPO="Qwen/Qwen3-0.6B-GGUF"
MODEL_FILE="Qwen3-0.6B-Q4_K_M.gguf"
MODEL_DIR="${MODEL_DIR:-models}"

if ! command -v hf >/dev/null 2>&1; then
  python -m pip install --upgrade huggingface_hub
fi

mkdir -p "$MODEL_DIR"
hf download "$MODEL_REPO" "$MODEL_FILE" --local-dir "$MODEL_DIR"
printf '\nModel downloaded to: %s/%s\n' "$MODEL_DIR" "$MODEL_FILE"
printf 'Note: downloading the weights does not itself run the model; an inference runtime such as llama.cpp is also required.\n'
