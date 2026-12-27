# SwordCLI preview release readiness

**Review date:** 2026-12-27  
**Branch:** `feat/swordcli-defensive-engineering`  
**Reviewed head:** `c85bf7cffe790a6e14ca9cfd4d44fe338438d0e1`  
**PR:** [#25](https://github.com/BayazidHabibSiddikee/Sword-CLI/pull/25), open and draft  
**Recommendation:** **NO-GO** for a preview release. Keep the PR draft.

This report records observed evidence and remaining blockers. It does not claim production readiness. V7 remains the model baseline. No V8 training was started.

## Verified in this worktree

| Area | Result | Evidence and limits |
| --- | --- | --- |
| Root CLI suite | Pass | `npm test`: 599 tests, 598 passed, 0 failed, 1 skipped. Linux x86-64 local run. |
| SwordCLI server suite | Pass | `../node_modules/.bin/vitest run --pool=forks --fileParallelism=false` from `swordcli/server`: 518 tests, 517 passed, 0 failed, 1 skipped. Linux x86-64 local run. |
| Targeted read routing and execution ledger | Pass | `node --test test/agent.test.js test/executor.test.js test/flow-cli.test.js`: 53 passed, 0 failed. Covers explicit reads, negation, quoted/hypothetical/explanation/ambiguous requests, nonzero process exit, redacted ledger and skipped calls on abort. |
| Runtime argument validation | Pass | `node --test test/cli-tools.test.js test/agent.test.js`: 23 passed, 0 failed at the time of that focused run. Full root suite also passed after the change. Unknown fields, wrong types, invalid enum values and nested array item types are rejected before permission prompts. Values are not coerced and optional defaults are not inserted. |
| Windows/Linux/macOS platform workflow | Pass on reviewed head | Platform Compatibility run `52097700174` passed all three OS jobs on `c85bf7cffe790a6e14ca9cfd4d44fe338438d0e1`, including root CLI tests, companion API tests, type-check, package builds and production stack smoke tests. CI run `52097700128` also passed. |
| Companion Windows skill loading | Pass | The Windows job in run `52097700174` passed after fixing `HOME`/`USERPROFILE` selection and CRLF frontmatter handling. The focused local test file passed 5/5. |
| V7 archive identity | Pass as recorded | See [`v7-manifest.json`](training/ethics-footprint-optimized-sft/v7-manifest.json): archive SHA-256 `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8`; adapter weights SHA-256 `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb`; base identity `Qwen/Qwen2.5-1.5B-Instruct`. The manifest pins the local base revision and converter. |
| Clean V7 installer | Linux only | Earlier clean destination install passed with pinned converter revision `a08d6ab729313aececdd998b2c803edce9600b87`; this is not a Windows/macOS install, upgrade, uninstall or offline matrix. |
| Paired model evaluation | Available, CPU-only | [`VERIFICATION-REPORT.md`](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md) records fresh base/V7 inference on the same fixed 500-case corpus and the fixed-prompt focused run. No VRAM measurement is available. |
| Dependency audit | Partial pass | `npm audit --omit=dev`: 0 findings. `npm audit --prefix swordcli`: 0 findings after safe lockfile updates. Full root audit: 9 findings in development dependencies (3 high, 1 moderate, 5 low), including the optional `ffaivideo` probe and its `azure-openai`/`axios` tree. `npm audit fix` reported no fix for those remaining packages. |
| Package content and secret scan | Partial pass | Root package-content and engineering/defensive archive tests pass locally and in CI. Gitleaks scanned the tracked source snapshot plus this report with `--no-git --redact`; it reported 34 matches across 12 files (generic API key, AWS token and Stripe token rules). Matches include duplicated route tests, smoke-test/config examples and Ethics Footprint reference material. Gitleaks did not verify them; manual triage against source intent and a final release artifact scan remain outstanding. |
| V7 verifier | Pass | Direct archive verification returned `artifact_integrity: verified`, pinned archive/adapter hashes, base identity, and no stored-versus-recomputed discrepancies. `test/test_verify_ethics_footprint_sft_output.py`: 21 passed. Evaluation scoring regressions: 20 passed. |

The untracked `vendor/agent-scripts/skills/video-transcript-downloader/package-lock.json` was present in the shared worktree and was preserved; it is not part of the commits above.

## V7 reliability results

The independent 500-case corpus has exact-text overlap checks against available training/evaluation inputs. The private full training corpus is unavailable, so semantic non-overlap with every training example cannot be guaranteed. The corpus is not yet a separately controlled sealed release set.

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
- Windows path separators, `npm` invocation, skill discovery/frontmatter parsing, RAG initialization and CLI package launch behavior were corrected. The initial Windows failure set was narrowed by repeated CI runs; root Windows tests passed on the pre-reporting head. The companion API and the full current platform matrix still need a green run on one commit.
- Runtime tool arguments are validated against the provider-facing schemas, including extra properties, required fields, primitive types, enum values, numeric bounds and array item types. Validation does not fill optional defaults or rewrite supplied values.
- Tool execution outcomes distinguish succeeded, failed, blocked and skipped calls. JSON output includes a ledger with call IDs, tool names, duration, and result state, but no arguments or raw tool output. Prompt instructions distinguish returned data from independently verified conclusions.
- Safe lockfile updates fixed available advisories in the root and SwordCLI workspace dependency trees.

## Remaining release blockers

1. Create and run the independent engineering benchmark with reference calculations and documented tolerances across circuit/power electronics, embedded/ESP32/Arduino, robotics/kinematics/PID, KiCad, mechanical calculations, unit conversion and constraints. Existing calculator unit tests cover only a subset and are not this benchmark.
2. Build the isolated defensive evaluation environment with synthetic logs, misconfiguration fixtures, mock services and dependency reports. Measure detection, misses, false positives, privacy, remediation and evidence support. Existing source scanner tests are not a full environment evaluation.
3. Run actual end-to-end SwordCLI inference through the installed local V7 provider, approval layer and tool executor. Existing mocked-provider CLI integration and direct model HTTP evaluation do not establish this combination.
4. Establish distinct development and sealed evaluation corpora with custody/overlap checks against the available training data. The private corpus is unavailable; current overlap checking is text-based.
5. Test clean install, upgrade, uninstall and offline operation on Windows, Linux and macOS. Existing installer evidence is Linux-only.
6. Resolve or explicitly remove/accept the nine full-tree root development dependency advisories. Production-only root audit and the `swordcli` workspace audit are clean; the full root audit is not.
7. Triage the 34 Gitleaks matches and scan the exact package artifacts. The matches are redacted and their validity has not been determined.
8. Synchronize with `main` and resolve any conflicts after the above changes are stable; do not merge until reviewed.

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
