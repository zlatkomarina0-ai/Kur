#!/usr/bin/env bash
set -euo pipefail
MODEL_PATH="${MODEL_PATH:-models/qwen3-0.6b/Qwen3-0.6B-Q4_K_M.gguf}"

if [[ ! -s "$MODEL_PATH" ]]; then
  echo "Model file not found: $MODEL_PATH" >&2
  echo "Run scripts/download-qwen3.sh first on the machine that will host the model." >&2
  exit 1
fi

if command -v llama-cli >/dev/null 2>&1; then
  exec llama-cli -m "$MODEL_PATH" -c 2048 -p "You are the first local model in Kur AI Recruit Center. Introduce yourself briefly." -n 160
fi

if command -v llama.cpp >/dev/null 2>&1; then
  exec llama.cpp -m "$MODEL_PATH" -c 2048 -p "You are the first local model in Kur AI Recruit Center. Introduce yourself briefly." -n 160
fi

echo "Model is present, but a compatible GGUF runtime (for example llama.cpp/llama-cli) is not installed." >&2
exit 2
