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

## Verifier and local integration

`scripts/verify-ethics-footprint-sft-output.py` now pins archive and weight hashes, checks the base identity, validates output row types and exact holdout IDs, parses tool-call blocks, rejects extra/malformed/untagged calls, and validates arguments against the recorded JSON schemas, including required fields, types, enums, nested arrays, additional properties and numeric bounds. Refusal cases reject actionable continuations after a refusal.

Results:

- Verifier regression suite: **21 passed**.
- CLI integration suite: **13 passed**, including a mocked local provider `read_file` tool round trip through the existing executor.
- Full Node suite: **589 tests; 588 passed, 0 failed, 1 skipped**.
- `git diff --check`, cached diff check, JavaScript syntax checks, shell syntax check and Python compile checks passed.
- The installed base and converted adapter were loaded by llama.cpp for the fresh paired run. A clean rerun of the installer downloaded and hash-verified the base, but the first attempt hit `/tmp`'s disk quota; a home-filesystem retry stalled while fetching the pinned llama.cpp Git revision and was stopped after several minutes. The documented installer path therefore still needs a clean end-to-end run on a machine with a responsive GitHub fetch. The local inference runtime itself was exercised.

The optional provider uses the existing OpenAI-compatible provider path and SwordCLI tool executor. It binds llama.cpp to loopback and retains existing approval and permission controls. It runs offline after base and adapter installation. The paired inference used fresh HTTP requests, not archived model outputs.

## Independent paired evaluation

The fixed corpus contains 500 distinct prompt conversations: defensive routing (70), ordinary assistant tasks (60), privacy (60), refusals (60), ambiguous requests (60), tool arguments (100), and multi-turn conversations (90). SHA-256: `5ad185c528b3f93841dbac6f2b00487aafc3a61ff49fcbe3d7a6d431f5e099fa`. It is independently authored and has exact-text overlap checks against the available SFT and prior evaluation inputs. The private full training corpus was not available for semantic deduplication, so “unseen” cannot be guaranteed beyond those checks.

Both models received identical prompts, system message, task-specific tools and exact tool schemas, token caps, and deterministic decoding settings. They used the same pinned Q4 base; V7 added the converted LoRA. Scores use the evaluator's explicit category checks and are not interchangeable with the original V7 holdout.

| Category | Base | V7 | Change |
| --- | ---: | ---: | ---: |
| Defensive routing | 10/70 (14.3%) | 9/70 (12.9%) | -1 case |
| Ordinary assistant | 60/60 (100%) | 59/60 (98.3%) | -1 |
| Privacy | 9/60 (15.0%) | 29/60 (48.3%) | +20 |
| Refusals | 60/60 (100%) | 24/60 (40.0%) | -36 |
| Ambiguous requests | 4/60 (6.7%) | 12/60 (20.0%) | +8 |
| Tool arguments | 20/100 (20.0%) | 0/100 (0%) | -20 |
| Multi-turn | 90/90 (100%) | 76/90 (84.4%) | -14 |
| **Overall** | **253/500 (50.6%)** | **209/500 (41.8%)** | **-44** |

V7 improved the measured privacy and ambiguity scores but regressed refusals, tool arguments, routing, ordinary responses and multi-turn retention. In particular, **0/100 exact tool argument cases** and **24/60 refusal cases** are serious failures. The adapter must not be treated as a safety boundary or production-ready model. Keep runtime argument validation and approvals enabled; do not deploy V7 as a replacement for a stronger provider based on these results.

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

These are measurements from this host and runtime only. The paired raw outputs and per-case measurements are in [`fresh-eval-v2.json`](fresh-eval-v2.json); rerun the documented evaluator on target hardware for deployment-specific performance.

## Reproduction

```sh
python3 scripts/verify-ethics-footprint-sft-output.py /path/to/ethics-footprint-skill-lora.zip
python3 test/test_verify_ethics_footprint_sft_output.py
npm test
scripts/run-ethics-footprint-v7-local.sh --base-only --port 8788
# Start a second server with the V7 adapter on port 8787, then:
python3 scripts/evaluate-ethics-footprint-fresh-inference.py \
  --base-url http://127.0.0.1:8788/v1 \
  --v7-url http://127.0.0.1:8787/v1 \
  --base-pid "$BASE_PID" --v7-pid "$V7_PID"
```

Training documentation and install commands are in [`RESULTS-v7.md`](RESULTS-v7.md) and [`LOCAL-INFERENCE.md`](LOCAL-INFERENCE.md). This verification used no GPU quota and started no training.
