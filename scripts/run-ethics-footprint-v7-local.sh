#!/usr/bin/env bash
set -euo pipefail

MODEL_ROOT="${SWORD_ETHICS_V7_DIR:-$HOME/.sword/models/ethics-footprint-v7}"
SERVER_BIN="${LLAMA_SERVER_BIN:-$(command -v llama-server || true)}"
BASE_ONLY=0
PORT="${SWORD_ETHICS_V7_PORT:-8787}"
while (($#)); do
  case "$1" in
    --base-only) BASE_ONLY=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: $0 [--base-only] [--port PORT]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$SERVER_BIN" || ! -x "$SERVER_BIN" ]]; then
  echo "llama-server is required; install llama.cpp and set LLAMA_SERVER_BIN if needed." >&2
  exit 1
fi
MODEL="$MODEL_ROOT/base-q4/qwen2.5-1.5b-instruct-q4_k_m.gguf"
if [[ ! -s "$MODEL" ]]; then
  echo "Base GGUF not found: $MODEL" >&2
  exit 1
fi

ARGS=(--model "$MODEL" --host 127.0.0.1 --port "$PORT" --alias ethics-footprint-v7 --jinja --ctx-size 8192
  --api-key "${SWORD_ETHICS_V7_API_KEY:-local}")
if [[ "$BASE_ONLY" -eq 0 ]]; then
  ADAPTER="$MODEL_ROOT/adapter/ethics-footprint-v7-lora.gguf"
  if [[ ! -s "$ADAPTER" ]]; then
    echo "V7 GGUF LoRA not found: $ADAPTER" >&2
    echo "Run scripts/install-ethics-footprint-local.py before starting the V7 provider." >&2
    exit 1
  fi
  ARGS+=(--lora "$ADAPTER")
fi
exec "$SERVER_BIN" "${ARGS[@]}"
