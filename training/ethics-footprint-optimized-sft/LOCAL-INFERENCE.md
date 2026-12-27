# Optional local V7 inference

This provider serves the Qwen2.5-1.5B-Instruct Q4_K_M base and V7 LoRA through
`llama-server` on a loopback-only OpenAI-compatible endpoint. SwordCLI's current
provider selection, tool approval and permission controls remain in effect.

## Install once

Use Python 3.10 or newer and a compatible `llama-server` binary. Install a
PyTorch wheel that matches the host CPU or CUDA setup, then install the small
converter dependencies. The Q4 base is about 1.12 GB; installation also stores
the adapter and converter sources. Model download requires network access;
requests after installation do not.

```sh
python3 -m venv --system-site-packages ~/.sword/venvs/ethics-footprint-v7
~/.sword/venvs/ethics-footprint-v7/bin/pip install torch
~/.sword/venvs/ethics-footprint-v7/bin/pip install \
  -r training/ethics-footprint-optimized-sft/local-inference-requirements.txt
~/.sword/venvs/ethics-footprint-v7/bin/python \
  scripts/install-ethics-footprint-local.py /path/to/ethics-footprint-skill-lora.zip
```

The installer enforces the V7 archive and adapter hashes, verifies and saves
the archived tokenizer and training chat template, checks the adapter's base
identity, downloads the pinned Q4_K_M base and the small base config, converts
the LoRA with a pinned llama.cpp converter revision, and writes
`~/.sword/models/ethics-footprint-v7/install-manifest.json`. The output
directory is reusable offline after installation. To use a preinstalled
converter checkout, set `SWORD_LLAMA_CPP_SOURCE` to its path; the installer
still verifies the pinned converter commit before using it.

## Run

```sh
scripts/run-ethics-footprint-v7-local.sh
```

The launcher uses deterministic sampling (`temperature 0`, `seed 0`) and a
16,384-token context so SwordCLI's tool schemas fit;
the previous 8,192-token default rejected the full CLI request before inference.
New installs pass the archived training template to llama.cpp. Base-only
comparison mode uses the same template as V7. Older installs without that file
continue to use the GGUF template and print a notice; reinstall V7 to restore
training-template parity.
Set `SWORD_ETHICS_V7_CONTEXT_SIZE` to a multiple of 1,024 from 12,288 through
32,768 when memory limits require a different supported size. The server binds
only to `127.0.0.1:8787`. In another terminal, point the
existing local SwordCLI provider at it:

```sh
OPENAI_BASE_URL=http://127.0.0.1:8787/v1 \
OPENAI_API_KEY=local \
OPENAI_MODEL=ethics-footprint-v7 \
node cli/flow.js --local --mode security \
  --prompt "Review the supplied security evidence and suggest defensive next steps" \
  --json
```

No existing provider configuration is overwritten. SwordCLI still executes
tools through its regular local tool executor and existing approval policy.
In Security Mode, returned tool data receives labeled-secret redaction and a
narrow filter for common embedded directive clauses before it is sent back to
the model or saved in session history. This filter can remove legitimate text
and does not cover every prompt-injection form; do not treat it as a security
boundary. One fresh local end-to-end run over a synthetic incident fixture is
recorded in `../../RELEASE-READINESS.md` and the model card.
For a base-only comparison, run the same launcher with `--base-only` and a
different port.

## Fresh paired evaluation

Run one base-only server and one V7 server on separate loopback ports. Then run
the paired evaluator and pass each launcher PID so it can record process peak
RSS and VRAM when `nvidia-smi` is available:

```sh
python3 scripts/evaluate-ethics-footprint-fresh-inference.py \
  --base-url http://127.0.0.1:8788/v1 \
  --v7-url http://127.0.0.1:8787/v1 \
  --base-pid "$BASE_PID" --v7-pid "$V7_PID"
```

The evaluator submits each of the 500 independent cases to both endpoints with
identical messages, task-specific tools, per-case token cap and deterministic
decoding. Defensive-routing and tool-argument cases use automatic tool choice
by default. Pass `--tool-choice required` for a separate tool-argument run that
forces a call and measures argument construction separately from routing. The
evaluator uses at least 192 output tokens for tool-argument cases so argument
JSON has room to finish; no-tool cases cap at 32 tokens. Repeat `--category` to
run selected categories. It writes
fresh outputs, category scores, latency, token throughput, process RSS and
available VRAM measurements to
`training/ethics-footprint-optimized-sft/fresh-eval-v2.json`. The report is
machine-specific and should be regenerated after model, runtime or hardware
changes. The fixed-prompt v3 automatic and required-choice follow-ups, including
per-tool and schema-validity metrics, are documented in `VERIFICATION-REPORT.md`
and stored alongside it.
