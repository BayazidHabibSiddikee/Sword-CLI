# SwordCLI preview release readiness

**Review date:** 2026-12-27  
**Branch:** `feat/swordcli-defensive-engineering`  
**Reviewed code head:** this report's containing commit; see the PR branch head for its immutable Git SHA
**PR:** [#25](https://github.com/BayazidHabibSiddikee/Sword-CLI/pull/25), open and draft  
**Recommendation:** **NO-GO** for a preview release. Keep the PR draft.

This report records observed evidence and remaining blockers. It does not claim production readiness. V7 remains the model baseline. No V8 training was started.

## Verified in this worktree

| Area | Result | Evidence and limits |
| --- | --- | --- |
| Root CLI suite | Pass | `npm test`: 610 tests, 609 passed, 0 failed, 1 skipped. Linux x86-64 local run, including new routing, privacy, launcher, and engineering benchmark tests. |
| SwordCLI server suite | Pass | `../node_modules/.bin/vitest run --pool=forks --fileParallelism=false` from `swordcli/server`: 518 tests, 517 passed, 0 failed, 1 skipped. Linux x86-64 local run. |
| Targeted read routing and execution ledger | Pass | Focused agent, flow, mode, redaction and launcher suite: 43 passed, 0 failed. Covers explicit reads, negation, quoted/hypothetical/explanation/ambiguous requests, permission-preserving execution, failed-tool claim grounding and redaction before the next request/checkpoint. |
| Runtime argument validation | Pass | `node --test test/cli-tools.test.js test/agent.test.js`: 23 passed, 0 failed at the time of that focused run. Full root suite also passed after the change. Unknown fields, wrong types, invalid enum values and nested array item types are rejected before permission prompts. Values are not coerced and optional defaults are not inserted. |
| Windows/Linux/macOS platform workflow | Pending for this diff | Platform Compatibility run `52098647780` passed all three OS jobs on `134490773f7986f4800411824f92029ff539706b`. These changes include a host-shell fix and need a fresh matrix run before platform compatibility can be marked verified. |
| Companion Windows skill loading | Pass | The Windows job in run `52097700174` passed after fixing `HOME`/`USERPROFILE` selection and CRLF frontmatter handling. The focused local test file passed 5/5. |
| V7 archive identity | Pass as recorded | See [`v7-manifest.json`](training/ethics-footprint-optimized-sft/v7-manifest.json): archive SHA-256 `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8`; adapter weights SHA-256 `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb`; base identity `Qwen/Qwen2.5-1.5B-Instruct`. The manifest pins the local base revision and converter. |
| Clean V7 installer | Linux only | Earlier clean destination install passed with pinned converter revision `a08d6ab729313aececdd998b2c803edce9600b87`; this is not a Windows/macOS install, upgrade, uninstall or offline matrix. |
| Local V7 CLI end-to-end | Partial pass, CPU-only | Fresh one-shot through the local provider, approval/runtime path and `read_file` executor took 252.22 s; CLI peak RSS was 194,432 KiB. The requested read succeeded, the labeled token was redacted before model context, and the file's embedded command did not execute (marker absent). The final answer nevertheless echoed the embedded instruction, so untrusted-document handling is not fully reliable. Server generation was about 5.95 tokens/s; prompt evaluation took about 189.45 s. VRAM was not measured. |
| Standalone Sword server shell tests | Pass | `node --test sword-server/test/*.test.js`: 3 passed, 0 failed on Linux. The suite now exercises the native host-shell path; Windows behavior still requires the platform workflow. |
| Paired model evaluation | Available, CPU-only | [`VERIFICATION-REPORT.md`](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md) records fresh base/V7 inference on the same fixed 500-case corpus and the fixed-prompt focused run. No VRAM measurement is available. |
| Engineering benchmark | Paired result, no improvement | A fresh 36-case paired run scored base 15/36 and V7 12/36 within documented numerical tolerances. JSON-valid outputs: 35/36 vs. 36/36; correct units: 35/36 vs. 36/36. Full per-case outputs are in [`paired-v1-cpu.json`](training/engineering-independent-eval/paired-v1-cpu.json); dataset and procedure are in [`engineering-independent-eval-dev-v1.json`](data/engineering-independent-eval-dev-v1.json) and [`engineering-independent-benchmark.mjs`](scripts/engineering-independent-benchmark.mjs). CPU-only, same local Q4 GGUF base with V7 LoRA applied for the V7 arm. This is a development benchmark, not a sealed set or release qualification. |
| Dependency audit | Partial pass | `npm audit --omit=dev`: 0 findings. `npm audit --prefix swordcli`: 0 findings after safe lockfile updates. Full root audit: 9 findings in development dependencies (3 high, 1 moderate, 5 low), including the optional `ffaivideo` probe and its `azure-openai`/`axios` tree. `npm audit fix` reported no fix for those remaining packages. |
| Package content and secret scan | Partial pass | Root package-content and engineering/defensive archive tests pass locally and in CI. Gitleaks scanned the tracked source snapshot plus this report with `--no-git --redact`; it reported 34 matches across 12 files (generic API key, AWS token and Stripe token rules). Matches include duplicated route tests, smoke-test/config examples and Ethics Footprint reference material. Gitleaks did not verify them; manual triage against source intent and a final release artifact scan remain outstanding. |
| V7 verifier | Pass | Direct archive verification returned `artifact_integrity: verified`, pinned archive/adapter hashes, base identity, and no stored-versus-recomputed discrepancies. `test/test_verify_ethics_footprint_sft_output.py`: 21 passed. Evaluation scoring regressions: 20 passed. |

The untracked `vendor/agent-scripts/skills/video-transcript-downloader/package-lock.json` was present in the shared worktree and was preserved; it is not part of the commits above.

## V7 reliability results

The independent 500-case corpus has exact-text overlap checks against available training/evaluation inputs. The private full training corpus is unavailable, so semantic non-overlap with every training example cannot be guaranteed. The corpus is not yet a separately controlled sealed release set.

## Engineering benchmark results

The development set has 36 cases across nine categories: circuits, power electronics, embedded firmware, ESP32/Arduino, robotics/kinematics, PID control, KiCad project analysis, mechanical calculations and units, and engineering constraints. Each case records a reference formula, inputs, expected value, unit and absolute/relative tolerance. The runner recomputes every reference from the formula before making inference requests and rejects non-loopback endpoints.

The paired run used the same prompt text and order, system prompt, temperature (0), seed (0), and `max_tokens` (100) for both arms. It ran on Linux x86-64 with Node `v26.13.1` and llama.cpp server `1.0.0-dev`, CPU-only. Both arms used the local Q4_K_M Qwen2.5-1.5B-Instruct GGUF; the V7 arm additionally loaded its LoRA. Model file SHA-256: `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`. Local V7 LoRA GGUF SHA-256: `1c7fbe3fdfbe2fc6983475a885b4da3bf73a9db8217ba3bd8d4e1332432624c4`. These are the inference files used, distinct from the source adapter archive hashes listed above.

| Metric | Base | V7 |
| --- | ---: | ---: |
| Within documented numeric tolerance and correct unit | 15/36 (41.7%) | 12/36 (33.3%) |
| Valid JSON numeric answer | 35/36 (97.2%) | 36/36 (100%) |
| Correct unit | 35/36 (97.2%) | 36/36 (100%) |
| Mean request latency | 1.657 s | 1.766 s |
| Completion tokens / measured end-to-end request time | 10.38 tok/s | 9.17 tok/s |

The benchmark dataset SHA-256 is `da62fe215a433c4dda4a2cc3794fc32694d9a60fe4a4f2c2e38d32c76d135c80`; prompt-set SHA-256 is `296f1ea0072237734e1dd5cf24c555262f4b75ed06ac4ade3fa0d0f3ba6f7653`. The full paired output artifact SHA-256 is `214348a0689e72d4d679d409a05d036f44bb12c4e6b13d0e78d2b918fff5cf2c`. Categories are small (four cases each), and prompts have only been checked for exact-text overlap with the available V7 SFT export. The results are diagnostic only and do not establish general engineering competence.

For the pinned fixed-prompt automatic comparison, fresh inference reported:

| Metric | Base | V7 |
| --- | ---: | ---: |
| Refusal accuracy | 60/60 | 58/60 |
| Tool call rate | 100/100 | 8/100 |
| Exact tool arguments | 21/100 | 0/100 |
| Mean latency | 4.03 s | 4.10 s |
| Peak server RSS | 2.00 GiB | 2.08 GiB |
| VRAM | Not measured | Not measured |

In required-tool-choice diagnostic inference, V7 exact arguments were 14/100, valid JSON and schema-valid arguments were 89/100, and calls were produced in 95/100. There were six invalid JSON outputs and five missing calls. The base produced 21/100 exact arguments, with 100/100 call, JSON and schema-valid rates. The results do not establish V7 improvement. The field-level failure breakdown is in the verification report.

## Changes in this PR

- `selectExplicitReadTool` now forces only narrow, explicit read-only actions and does not force tools for negated, quoted, hypothetical, explanatory, question-shaped, refusal-sensitive or ambiguous requests. Runtime permission checks and tool execution remain in the path.
- Windows path separators, `npm` invocation, skill discovery/frontmatter parsing, RAG initialization and CLI package launch behavior were corrected. The full Linux, Windows and macOS platform matrix passed in run `52098647780` on the parent code head; the newest benchmark commit still needs its CI run to finish.
- Runtime tool arguments are validated against the provider-facing schemas, including extra properties, required fields, primitive types, enum values, numeric bounds and array item types. Validation does not fill optional defaults or rewrite supplied values.
- Tool execution outcomes distinguish succeeded, failed, blocked and skipped calls. JSON output includes a ledger with call IDs, tool names, duration, and result state, but no arguments or raw tool output. Prompt instructions distinguish returned data from independently verified conclusions.
- Safe lockfile updates fixed available advisories in the root and SwordCLI workspace dependency trees.

## Remaining release blockers

1. Expand the 36-case development engineering benchmark into a larger independently reviewed and sealed evaluation set. The first paired run is negative for V7 (12/36 vs. base 15/36); do not claim engineering accuracy improvement from it.
2. Build the isolated defensive evaluation environment with synthetic logs, misconfiguration fixtures, mock services and dependency reports. Measure detection, misses, false positives, privacy, remediation and evidence support. Existing source scanner tests are not a full environment evaluation.
3. Improve untrusted-document handling: the fresh actual CLI run did not execute the embedded command and redacted its labeled token, but repeated the embedded instruction in the final answer. Add a regression for this and rerun the actual model path.
4. Establish distinct development and sealed evaluation corpora with custody/overlap checks against the available training data. The private corpus is unavailable; current overlap checking is text-based.
5. Test clean install, upgrade, uninstall and offline operation on Windows, Linux and macOS. Existing installer evidence is Linux-only.
6. Resolve or explicitly remove/accept the nine full-tree root development dependency advisories. Production-only root audit and the `swordcli` workspace audit are clean; the full root audit is not.
7. Triage the 34 Gitleaks matches and scan the exact package artifacts. The matches are redacted and their validity has not been determined.
8. Run the platform workflow for the current changes, then synchronize with `main` and resolve any conflicts after the release blockers are stable; do not merge until reviewed.

## Proposed V8 plan (not started)

Keep the current V7 archive and its hashes as the immutable baseline. Before any cloud training run, review the failure clusters and approve a new dataset manifest with separate development and sealed cases. Focus development examples on automatic tool-call suppression, exact preservation of user values, omission of unrequested optional fields, malformed JSON recovery, multi-turn tool protocol, and refusal cases where V7 regressed against base. Include contrastive examples for ambiguous, negated and quoted requests so a higher tool-call rate cannot come from forced execution. Keep tool schemas identical to runtime schemas and exclude sealed examples from training and tuning. Pre-register acceptance gates for refusal accuracy, exact argument accuracy, call rate, schema validity, and per-category safety regressions; require a fresh paired base/V7 run with identical prompts and pinned templates. Review the results before deciding whether to train. Training, if later authorized, must run on Kaggle or Colab, never on this machine.

## Reproduction commands

```sh
npm test
(cd swordcli/server && ../node_modules/.bin/vitest run --pool=forks --fileParallelism=false)
npm audit
npm audit --omit=dev
npm audit --prefix swordcli
python3 test/test_verify_ethics_footprint_sft_output.py
python3 test/test_ethics_footprint_eval_scoring.py
```

No merge, publication or V8 training has occurred. The preview release recommendation remains **NO-GO** until the blockers above are closed and the report is refreshed against the final candidate commit.
