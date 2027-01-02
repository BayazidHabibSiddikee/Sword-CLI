#!/usr/bin/env bash
set -euo pipefail

MODEL_ROOT="${SWORD_ETHICS_V7_DIR:-$HOME/.sword/models/ethics-footprint-v7}"
SERVER_BIN="${LLAMA_SERVER_BIN:-$(command -v llama-server || true)}"
BASE_ONLY=0
PORT="${SWORD_ETHICS_V7_PORT:-8787}"
CONTEXT_SIZE="${SWORD_ETHICS_V7_CONTEXT_SIZE:-16384}"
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
if [[ ! "$CONTEXT_SIZE" =~ ^[0-9]+$ ]] || ((CONTEXT_SIZE < 12288 || CONTEXT_SIZE > 32768 || CONTEXT_SIZE % 1024 != 0)); then
  echo "SWORD_ETHICS_V7_CONTEXT_SIZE must be a multiple of 1024 from 12288 through 32768 (tool schemas need more than the 8192 default)." >&2
  exit 2
fi
MODEL="$MODEL_ROOT/base-q4/qwen2.5-1.5b-instruct-q4_k_m.gguf"
TEMPLATE="$MODEL_ROOT/adapter/chat_template.jinja"
if [[ ! -s "$MODEL" ]]; then
  echo "Base GGUF not found: $MODEL" >&2
  exit 1
fi

ARGS=(--model "$MODEL" --host 127.0.0.1 --port "$PORT" --alias ethics-footprint-v7 --jinja --ctx-size "$CONTEXT_SIZE" --temp 0 --seed 0
  --api-key "${SWORD_ETHICS_V7_API_KEY:-local}")
if [[ -s "$TEMPLATE" ]]; then
  ARGS+=(--chat-template-file "$TEMPLATE")
else
  echo "V7 training chat template is missing; using the GGUF embedded template. Reinstall V7 to reproduce its saved training prompt format." >&2
fi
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
