#!/usr/bin/env bash
set -euo pipefail

# Download selected publicly available model weights into local storage.
# Do NOT commit model weights to GitHub. Run this on a machine with enough disk space.
# Hugging Face may require accepting the model's terms or logging in for some repositories.

MODEL_DIR="${MODEL_DIR:-models}"
MAX_GB="${MAX_GB:-100}"
mkdir -p "$MODEL_DIR"

if ! command -v hf >/dev/null 2>&1; then
  python -m pip install --upgrade huggingface_hub
fi

# Download the small Qwen3 GGUF quantization for local testing.
hf download Qwen/Qwen3-0.6B-GGUF Qwen3-0.6B-Q4_K_M.gguf --local-dir "$MODEL_DIR/qwen3-0.6b"

# Download OpenAI's publicly released open-weight model. This is a much larger
# model and needs substantially more RAM/compute than a 4 GB phone can provide.
hf download openai/gpt-oss-20b --local-dir "$MODEL_DIR/gpt-oss-20b"

# Download DeepSeek's open-weight distilled model (not DeepSeek's private hosted model).
hf download deepseek-ai/DeepSeek-R1-Distill-Qwen-1.5B --local-dir "$MODEL_DIR/deepseek-r1-distill-qwen-1.5b"

# Gemma's public weights may require Hugging Face account login and acceptance
# of Google's terms before the download can proceed.
hf download google/gemma-3-1b-it --local-dir "$MODEL_DIR/gemma-3-1b-it"

printf '\nSelected model downloads finished. Files are under %s\n' "$MODEL_DIR"
printf 'Storage limit requested: %s GB. This script does not merge model weights into one neural network.\n' "$MAX_GB"
printf 'Check actual disk usage with: du -sh "%s"\n' "$MODEL_DIR"
printf 'Important: MAX_GB is a planning value, not an enforced download quota. Check free space before running.\n'
