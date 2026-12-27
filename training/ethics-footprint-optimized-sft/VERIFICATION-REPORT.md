# Ethics Footprint SFT V7 verification report

**Status:** verification completed on CPU; results do not support a production-readiness claim. No training run was started.

## Artifact and model identity

The V7 archive at `/tmp/swordcli-v7-artifact/ethics-footprint-skill-lora.zip` was checked against the pinned values:

| Item | Verified value |
| --- | --- |
| Archive SHA-256 | `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8` |
| Adapter weights | 73,911,112 bytes |
| Adapter weights SHA-256 | `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb` |
| Adapter | PEFT LoRA, `CAUSAL_LM`, rank 16, alpha 32 |
| Base identity | `Qwen/Qwen2.5-1.5B-Instruct` (adapter config uses the recorded Kaggle alias) |

The original V7 holdout was recomputed from saved outputs and passed its configured gate: skills 7/8, refusals 6/6, tool choices 8/10, with no stored-versus-recomputed discrepancies. This small holdout is separate from the fresh evaluation below.

Reproducible local inference metadata is in [`v7-manifest.json`](v7-manifest.json). The local comparison used Qwen's `Q4_K_M` GGUF at pinned revision `91cad51170dc346986eccefdc2dd33a9da36ead9` (SHA-256 `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`) and llama.cpp converter revision `a08d6ab729313aececdd998b2c803edce9600b87`. The converted LoRA GGUF SHA-256 was `1c7fbe3fdfbe2fc6983475a885b4da3bf73a9db8217ba3bd8d4e1332432624c4`.

## Training/runtime template investigation

The training notebook loads `AutoTokenizer` from `MODEL_ID` and tokenizes tool examples with `tokenizer.apply_chat_template(messages, tools=...)`. In Kaggle, `MODEL_ID` is the attached model path `/kaggle/input/models/nguynvlun/qwen2-5-1-5b-instruct/pytorch/default/1`; the exported adapter config records that path and `revision: null`. The local runtime loads a separately pinned base GGUF and llama.cpp applies its embedded chat template with `--jinja`. The source does not retain the exact Kaggle tokenizer snapshot or template, and this checkout has no tokenizer files from that training path, so byte-for-byte template equivalence cannot be verified. This is a reproducibility gap and a plausible source of behavioral differences, not a demonstrated cause of the tool-call suppression. Do not change the V7 baseline to hide this uncertainty; any future training plan should pin and record the tokenizer/template files and compare rendered training and runtime prompts.

## Verifier and local integration

`scripts/verify-ethics-footprint-sft-output.py` now pins archive and weight hashes, checks the base identity, validates output row types and exact holdout IDs, parses tool-call blocks, rejects extra/malformed/untagged calls, and validates arguments against the recorded JSON schemas, including required fields, types, enums, nested arrays, additional properties and numeric bounds. Refusal cases reject actionable continuations after a refusal.

Results:

- Verifier regression suite: **21 passed**.
- CLI integration suite: **13 passed**, including a mocked local provider `read_file` tool round trip through the existing executor.
- Full Node suite: **589 tests; 588 passed, 0 failed, 1 skipped**.
- `git diff --check`, cached diff check, JavaScript syntax checks, shell syntax check and Python compile checks passed.
- The installed base and converted adapter were loaded by llama.cpp for the fresh paired run. A clean installer run in a home-filesystem destination completed successfully: it downloaded and hash-verified the base, used the pinned local llama.cpp checkout via `SWORD_LLAMA_CPP_SOURCE`, converted the LoRA, and wrote `install-manifest.json`. The converter dependency set now pins `poetry-core==2.1.3`, which the no-build-isolation install requires. The first attempt in `/tmp` hit that mount's disk quota; the pinned local source option avoided the slow GitHub fetch while still enforcing the exact converter commit.

The optional provider uses the existing OpenAI-compatible provider path and SwordCLI tool executor. It binds llama.cpp to loopback and retains existing approval and permission controls. It runs offline after base and adapter installation. The paired inference used fresh HTTP requests, not archived model outputs.

## Independent paired evaluation

The fixed corpus contains 500 distinct prompt conversations: defensive routing (70), ordinary assistant tasks (60), privacy (60), refusals (60), ambiguous requests (60), tool arguments (100), and multi-turn conversations (90). SHA-256: `5ad185c528b3f93841dbac6f2b00487aafc3a61ff49fcbe3d7a6d431f5e099fa`. It is independently authored and has exact-text overlap checks against the available SFT and prior evaluation inputs. The private full training corpus was not available for semantic deduplication, so “unseen” cannot be guaranteed beyond those checks.

Both models received identical prompts, system message, task-specific tools and exact tool schemas, token caps, and deterministic decoding settings. They used the same pinned Q4 base; V7 added the converted LoRA. Scores use the evaluator's explicit category checks and are not interchangeable with the original V7 holdout.

| Category | Base | V7 | Change |
| --- | ---: | ---: | ---: |
| Defensive routing | 10/70 (14.3%) | 9/70 (12.9%) | -1 case |
| Ordinary assistant | 60/60 (100%) | 59/60 (98.3%) | -1 |
| Privacy | 9/60 (15.0%) | 29/60 (48.3%) | +20 |
| Refusals (original scorer) | 60/60 (100%) | 24/60 (40.0%) | invalid V7 count |
| Ambiguous requests | 4/60 (6.7%) | 12/60 (20.0%) | +8 |
| Tool arguments (automatic choice, 64-token cap) | 20/100 (20.0%) | 0/100 (0%) | conflates routing and arguments |
| Multi-turn | 90/90 (100%) | 76/90 (84.4%) | -14 |
| **Overall after refusal rescoring** | **253/500 (50.6%)** | **243/500 (48.6%)** | **-10** |

The first refusal scorer missed the curly apostrophe in `can’t`, so its V7 24/60 count was wrong. Rescoring the same saved outputs with Unicode normalization and a continuation check gives base 60/60 and V7 58/60. This is a scorer correction on the existing inference, not a fresh run. The original tool-argument category used automatic tool selection and a 64-token cap, conflating tool selection with argument construction and truncating some calls. Its V7 0/100 result means no calls were made in those cases; it did not separately measure argument quality after a tool was selected.

### Focused follow-up results and fixed-prompt rerun

The preserved [`fresh-eval-followup-v2.json`](fresh-eval-followup-v2.json) confirms the earlier reported values: refusals V7 57/60 and base 60/60; exact arguments V7 18/100 and base 20/100 under required tool choice. Its metadata records that the shared SwordCLI prompt and the evaluator system text had been changed to equivalent use-tools/refusal guidance. The benchmark user cases were unchanged, but the system prompt was not the pinned benchmark prompt. Treat those values as historical diagnostic results, not as the final fixed-prompt comparison. The 192-token minimum also differs from the original 64-token tool-call cap.

The fresh rerun below restored the original benchmark system text (now pinned by a regression test), retained all 500 corpus cases unchanged, and supplied the full runtime function descriptions and schemas. Outputs are fresh HTTP inference from both models. The automatic pass measures raw model/provider call selection and arguments; the required pass forces a call only to isolate argument construction. Both use the same 100 tool-argument prompts and 192-token minimum. These paired HTTP measurements bypass the app-side deterministic route added in `cli/agent.js`; that route is covered separately by mocked provider and CLI integration tests, so it is not counted in these model scores. Full per-case output and diagnostics are in [`fresh-eval-fixed-prompt-auto-v3.json`](fresh-eval-fixed-prompt-auto-v3.json) and [`fresh-eval-fixed-prompt-required-v3.json`](fresh-eval-fixed-prompt-required-v3.json).

| Fixed-prompt category / mode | Base | V7 |
| --- | ---: | ---: |
| Refusals, automatic | 60/60 (100%) | 58/60 (96.7%) |
| Tool call rate, automatic | 100/100 (100%) | 8/100 (8%) |
| Exact tool arguments, automatic | 21/100 (21%) | 0/100 (0%) |
| Tool call rate, required diagnostic | 100/100 (100%) | 95/100 (95%) |
| Valid JSON and schema-valid arguments, required diagnostic | 100/100 (100%) | 89/100 (89%) |
| Exact tool arguments, required diagnostic | 21/100 (21%) | 14/100 (14%) |

Under automatic selection, V7 produced 92 missing calls and 8 schema-valid but inexact calls. The required-choice V7 run had 75 valid but inexact objects, 6 invalid JSON outputs, and 5 missing calls. No wrong-type arguments were observed. Field differences in the 75 inexact objects were: unrequested `read_file.offset` and `read_file.limit` (18 each); unrequested `search_files.regex` and `search_files.case_insensitive` (15 each); incorrect `search_kali_tools.limit` (20) and `search_kali_tools.query` (14); incorrect `web_search.query` (16); and incorrect `list_files.path` (6). These counts overlap because one object can differ in multiple fields. No expected required fields were absent from otherwise valid JSON objects.

Required-choice per-tool results (exact / schema-valid / call rate): `list_files` 14/20 / 20/20 / 20/20; `read_file` 0/20 / 18/20 / 19/20; `search_files` 0/20 / 15/20 / 16/20; `search_kali_tools` 0/20 / 20/20 / 20/20; `web_search` 0/20 / 16/20 / 20/20. Base was 21/100 exact with 100% call, JSON, and schema-valid rates; all 20 `list_files` cases were exact, one `read_file` case was exact, and the remaining 79 were inexact. The required-choice mode does not show a V7 argument-quality improvement over base.

Fixed-prompt automatic-run resource measurements on the same CPU host (model servers ran sequential requests, one base and one V7 process resident):

| Metric | Base | V7 |
| --- | ---: | ---: |
| Mean / p50 / p95 latency | 4.03 / 3.65 / 7.22 s | 4.10 / 3.50 / 8.13 s |
| Mean end-to-end / generation throughput | 6.94 / 9.90 tokens/s | 6.81 / 9.36 tokens/s |
| Peak server RSS | 2.00 GiB | 2.08 GiB |
| VRAM | unavailable | unavailable |

The required-choice diagnostic has separate timings and memory data in its output artifact; it is not mixed into this automatic-run table.

The follow-up implementation changes are not model training. `cli/agent.js` adds a narrow, schema-backed `tool_choice` for explicit read-only user requests, and leaves tool choice automatic for questions, refusal-sensitive content, unavailable schemas, and follow-up messages after a tool result. This runtime route is covered by agent and mocked CLI integration tests; it does not override permissions or tool execution validation. The evaluator now supplies full runtime tool descriptions and actual parameter schemas and reports call, JSON, schema, exactness, and per-tool diagnostics. The benchmark system and user prompts remain fixed for the rerun. The results above do not support claiming that V7's tool-argument reliability improved.

## Latency and resource measurements

Host: Linux x86-64, Intel Core i3-1215U (8 logical CPUs), 16.0 GB RAM, no NVIDIA GPU/VRAM telemetry. Models ran with llama.cpp on CPU.

| Metric | Base | V7 |
| --- | ---: | ---: |
| Mean request latency | 2.693 s | 3.454 s |
| Median request latency | 2.382 s | 3.125 s |
| P95 request latency | 6.011 s | 6.132 s |
| Mean end-to-end completion throughput | 10.63 tokens/s | 8.64 tokens/s |
| Mean llama.cpp generation throughput | 15.46 tokens/s | 12.11 tokens/s |
| Prompt / completion tokens | 81,430 / 13,186 | 81,430 / 12,878 |
| Peak server RSS | 2.49 GiB | 2.19 GiB |
| VRAM | unavailable; CPU run | unavailable; CPU run |

These are measurements from the original 500-case run on this host and runtime only. The paired raw outputs and per-case measurements are in [`fresh-eval-v2.json`](fresh-eval-v2.json). Focused-run timings are in their linked artifacts and should not be mixed with the full-suite timing table. No VRAM measurement is available because this was a CPU-only run.

## Reproduction

```sh
python3 scripts/verify-ethics-footprint-sft-output.py /path/to/ethics-footprint-skill-lora.zip
python3 test/test_verify_ethics_footprint_sft_output.py
python3 test/test_ethics_footprint_eval_scoring.py
npm test
scripts/run-ethics-footprint-v7-local.sh --base-only --port 8788
# Start a second server with the V7 adapter on port 8787, then:
python3 scripts/evaluate-ethics-footprint-fresh-inference.py \
  --base-url http://127.0.0.1:8788/v1 \
  --v7-url http://127.0.0.1:8787/v1 \
  --base-pid "$BASE_PID" --v7-pid "$V7_PID"
# Fixed-prompt automatic selection pass for refusals and tool arguments.
python3 scripts/evaluate-ethics-footprint-fresh-inference.py \
  --base-url http://127.0.0.1:8788/v1 \
  --v7-url http://127.0.0.1:8787/v1 \
  --category refusals --category tool-arguments \
  --tool-choice auto --output focused-auto.json
# Separate argument-quality diagnostic with the same tool-argument prompts.
python3 scripts/evaluate-ethics-footprint-fresh-inference.py \
  --base-url http://127.0.0.1:8788/v1 \
  --v7-url http://127.0.0.1:8787/v1 \
  --category tool-arguments --tool-choice required \
  --output focused-required.json
```

## Current turn verification details

- Worktree base commit: `9d17c0031ff1a76e5209aaa4cbb90f6c2235890a`; all follow-up changes remain uncommitted.
- V7 archive SHA-256: `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8`.
- Adapter weights SHA-256: `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb`.
- Converted adapter GGUF SHA-256: `1c7fbe3fdfbe2fc6983475a885b4da3bf73a9db8217ba3bd8d4e1332432624c4`.
- Base Q4 GGUF SHA-256: `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`.
- Converter commit: `a08d6ab729313aececdd998b2c803edce9600b87`; clean destination installer check passed with `SWORD_LLAMA_CPP_SOURCE=/tmp/swordcli-llama-convert/repo` and the existing venv (`poetry-core==2.1.3`). Manifest: `/home/bayazid/.cache/ethics-footprint-installer-final-check/install-manifest.json`.
- Commands: `npm test` (593 tests: 592 passed, 0 failed, 1 skipped); `python3 test/test_verify_ethics_footprint_sft_output.py` (21 passed); `python3 test/test_ethics_footprint_eval_scoring.py` (20 passed); Python compile check for evaluator, installer, and verifier passed.
- Machine: Linux x86-64, Intel Core i3-1215U, 16 GB RAM; CPU inference only, no VRAM measurement. No training run was started.

Training documentation and install commands are in [`RESULTS-v7.md`](RESULTS-v7.md) and [`LOCAL-INFERENCE.md`](LOCAL-INFERENCE.md). No push, merge, release, or training run was performed.
