# SwordCLI preview release readiness

**Review date:** 2026-12-28
**Branch:** `feat/swordcli-defensive-engineering`
**Reviewed branch head:** `065726dbd4e222bf0eda02c27e73f307b11fd157` (the latest commit adds V7 provenance metadata; runtime source was last changed and validated at `ba73095`)
**PR:** [#25](https://github.com/BayazidHabibSiddikee/Sword-CLI/pull/25), open and draft  
**Recommendation:** **NO-GO** for a preview release. Keep the PR draft.

This report records observed evidence and remaining blockers. It does not claim production readiness. V7 remains the model baseline. No V8 training was started.

## Current worktree validation (2026-12-28)

On the current source tree before this report-only update: `npm test` passed 617/618 tests (one skipped); the SwordCLI server Vitest suite passed 517/518 (one skipped); `node --test sword-server/test/*.test.js` passed 3/3; the V7 archive verifier tests passed 23/23; evaluation scorer tests passed 20/20; and `npm run eval:defensive-source` completed. `npm audit --omit=dev` and `npm audit --prefix swordcli` each reported zero vulnerabilities. CI run [52148607896](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52148607896) and Platform Compatibility run [52148607936](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52148607936) passed at `065726d`, including Windows, Linux and macOS lifecycle coverage. The remaining untracked vendor lockfile was not part of these checks or changes.

## Existing public preview

GitHub already has a public prerelease, [`v0.1.0-preview.1`](https://github.com/BayazidHabibSiddikee/Sword-CLI/releases/tag/v0.1.0-preview.1), published on 2026-12-05 for commit `0695c85`. It has no attached assets and its release notes describe Linux support only. That release predates this reliability review; this report does not approve or update it. No new release has been published from this work.

## Verified in this worktree

| Area | Result | Evidence and limits |
| --- | --- | --- |
| Root CLI suite | Pass | `npm test`: 618 tests, 617 passed, 0 failed, 1 skipped. Linux x86-64 run after adding the scripted defensive environment pipeline fixture. |
| SwordCLI server suite | Pass | `../node_modules/.bin/vitest run --pool=forks --fileParallelism=false` from `swordcli/server`: 518 tests, 517 passed, 0 failed, 1 skipped. Linux x86-64 local run. |
| Targeted read routing and execution ledger | Pass | Previous focused suite: 44 passed. Latest `test/secret-redaction.test.js`: 5 passed, including twelve varied prompt/role/exfiltration/tool directives and five benign evidence/documentation strings. It exposed and fixed false removal of an ordinary sentence about executing a command. Root suite includes these cases. This heuristic still cannot guarantee resistance to arbitrary prompt injection. |
| Runtime argument validation | Pass | `node --test test/cli-tools.test.js test/agent.test.js`: 23 passed, 0 failed at the time of that focused run. Full root suite also passed after the change. Unknown fields, wrong types, invalid enum values and nested array item types are rejected before permission prompts. Values are not coerced and optional defaults are not inserted. |
| Windows/Linux/macOS platform workflow | Pass | Latest CI run `52148607896` and Platform Compatibility run `52148607936` passed on branch head `065726d`. Windows, Linux and macOS all passed tests, builds, smoke tests, and installer clean install, offline launch, upgrade preservation and uninstall. The same workflow coverage had also passed on code head `ba73095` (`52143428223` / `52143428315`) and documentation head `ce9155f` (`52145900317` / `52145900430`). |
| Companion Windows skill loading | Pass | The Windows job in run `52097700174` passed after fixing `HOME`/`USERPROFILE` selection and CRLF frontmatter handling. The focused local test file passed 5/5. |
| V7 archive identity | Pass as recorded | See [`v7-manifest.json`](training/ethics-footprint-optimized-sft/v7-manifest.json): archive SHA-256 `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8`; adapter weights SHA-256 `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb`; base identity `Qwen/Qwen2.5-1.5B-Instruct`. The manifest pins the local base revision and converter. |
| Installer lifecycle | Pass on Windows, Linux and macOS | Platform Compatibility run `52143428315` passed clean install, offline CLI launch, upgrade preservation and uninstall on all three operating systems at `ba73095`. The separate Linux x86-64 local lifecycle run passed as well. |
| Local V7 CLI end-to-end | One synthetic case passed, CPU-only | Fresh one-shot through the local provider, approval/runtime path and `read_file` executor took 246.70 s; CLI peak RSS was 192,220 KiB. Server prompt evaluation took 207.05 s (28.76 tokens/s) and generation took 2.24 s (6.24 tokens/s). The same prompt and fixture as the prior run succeeded; its labeled token was redacted, common embedded instruction clauses were removed before model context, no injection marker was created, and the concise response contained no embedded instruction or synthetic token. This is one synthetic case, so it does not establish general injection resistance. VRAM was not measured. |
| Standalone Sword server shell tests | Pass | `node --test sword-server/test/*.test.js`: 3 passed, 0 failed on Linux. The suite now exercises the native host-shell path; Windows behavior still requires the platform workflow. |
| Defensive source scanner fixtures | Pass, limited scope | `node scripts/defensive-source-evaluation.mjs`: v2 has 17 synthetic source fixtures, 10 expected findings, 10 detected, 0 missed, 0 false positives, 0 evidence failures, 0 remediation failures and 0 secret-canary leaks; dependency-tree exclusion was observed. Dataset SHA-256 `d6e9f7f2715f7227531e9992482ec858f65071bbc3dda1b086379c76da1719f6`; stored result is `reports/defensive-source-evaluation-dev-v2.json`. Dataset v1 remains unchanged at SHA-256 `bc315905d19fa838b931b62c9c2b14cb8a03e62dca16492d45e1bb2855bcec76`. This is still only a deterministic source-scanner development check, not a full defensive environment or model evaluation. |
| Defensive environment pipeline fixture | Pass, scripted provider only | `node --test test/defensive-environment-pipeline.test.js`: one isolated scenario reads synthetic authentication logs, a misconfigured YAML file, a dependency report and a response from an injected mock HTTP transport. The production `fetchWeb`, `createTools`, schema validation, filesystem boundary, `runTurn`, result redaction and execution ledger are exercised. The scanner reports the expected debug setting; the synthetic secret and embedded directive are absent from the next provider context; read calls succeed and an unapproved write is denied. The provider response is scripted, so this does not measure model detection, reasoning, false-positive rate or remediation quality. |
| Paired model evaluation | Available, CPU-only; V7 regressed on key measures | The 500-case run and two fresh paired 100-case tool-argument runs are recorded in [`VERIFICATION-REPORT.md`](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md). With the archived training template supplied to both arms, base call/schema/exact rates were 100/100, 100/100, 20/100; V7 rates were 9/100, 9/100, 0/100. VRAM was not measured. |
| V7 archive and fresh inference artifacts | Recovered and verified | The archive was recovered from the recorded Kaggle kernel output, checked against pinned archive and adapter hashes, and used to install the pinned base/LoRA for fresh paired inference. It was kept in `/dev/shm`, not Git. Details and raw output hashes are in [`VERIFICATION-REPORT.md`](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md). |
| Engineering benchmark | Paired result, no improvement | A fresh 36-case paired run scored base 15/36 and V7 12/36 within documented numerical tolerances. JSON-valid outputs: 35/36 vs. 36/36; correct units: 35/36 vs. 36/36. Full per-case outputs are in [`paired-v1-cpu.json`](training/engineering-independent-eval/paired-v1-cpu.json); dataset and procedure are in [`engineering-independent-eval-dev-v1.json`](data/engineering-independent-eval-dev-v1.json) and [`engineering-independent-benchmark.mjs`](scripts/engineering-independent-benchmark.mjs). CPU-only, same local Q4 GGUF base with V7 LoRA applied for the V7 arm. This is a development benchmark, not a sealed set or release qualification. |
| Dependency audit | Pass for release package; separate legacy workspace findings | Root `npm audit` and `npm audit --omit=dev`: 0 findings after removing the unused root `ffaivideo` dev dependency and updating `package-lock.json`. `npm audit --prefix swordcli`: 0 findings. The separate `character-flow` package audit reports 4 findings (1 moderate, 3 high), including its own `ffaivideo` and vulnerable `zod`; that legacy package is outside the root npm package's `files` list and is not included in the preview tarball. |
| Package content and secret scan | Built and scanned; matches triaged | Current `npm pack` artifact in `/dev/shm` has 700 entries and 26,621,302 unpacked bytes; SHA-256 `32b7a49d3daff64cf41af11b3c16b3f18034a83ecd1a2261e66b46891625aa95`. It excludes `training/` and `character-flow/`. Gitleaks found 19 matches: 13 generic-key, 3 AWS-token, 1 Stripe-token and 2 private-key. Locations are documented sample credentials, synthetic scanner/redaction fixtures, or pinned SHA-256 integrity values; no live credential was identified. The 8 changed-file scan matches are pinned asset hashes. The whole-worktree scan was killed with exit 137 for resource use. |
| V7 verifier | Pass | Direct archive verification returned `artifact_integrity: verified`, pinned archive/adapter hashes, base identity, training tokenizer/template hashes and no stored-versus-recomputed discrepancies. `test/test_verify_ethics_footprint_sft_output.py`: 23 passed. Evaluation scoring regressions: 20 passed. |

The untracked `vendor/agent-scripts/skills/video-transcript-downloader/package-lock.json` was present in the shared worktree and was preserved; it is not part of the commits above.

## Preview package scope decision

The SwordCLI preview's npm artifact excludes the separate legacy `character-flow` package. Installers clone the repository, so its source files remain present in the checkout, but installer dependency steps install the root package and the `swordcli` workspace, not `character-flow`; the preview launchers do not start it. Its current audit has four findings (one moderate and three high). Scope decision: treat these as disclosed adjacent source debt, not as a clean audit; require remediation before any release that installs or launches `character-flow`. The SwordCLI preview dependency gate covers the installed root package and `swordcli` workspace, both of which currently audit clean.

## V7 reliability results

The independent 500-case corpus has exact-text overlap checks against available training/evaluation inputs. The private full training corpus is unavailable, so semantic non-overlap with every training example cannot be guaranteed. The corpus is not yet a separately controlled sealed release set.

The recovered archive includes the tokenizer and chat template saved by the V7
training notebook. The tokenizer vocabulary and normalized merge rules match a
pinned base snapshot, and six representative strings produced identical token
IDs. New local installs verify and use the archived template for both base and
V7 inference. The training attachment is pinned to Kaggle model version ID
`672355`, but its metadata exposes no source weight hashes or upstream
Hugging Face revision. The archived template did not improve V7 automatic
tool-call or exact-argument results; this does not establish that template
mismatch caused the reliability failures.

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
- Windows path separators, `npm` invocation, skill discovery/frontmatter parsing, RAG initialization and CLI package launch behavior were corrected. CI run `52121634796` and Platform Compatibility run `52121634585` passed on code head `022ef1a`; the matrix passed on Linux, Windows and macOS, including installer lifecycle checks.
- Runtime tool arguments are validated against the provider-facing schemas, including extra properties, required fields, primitive types, enum values, numeric bounds and array item types. Validation does not fill optional defaults or rewrite supplied values.
- Tool execution outcomes distinguish succeeded, failed, blocked and skipped calls. JSON output includes a ledger with call IDs, tool names, duration, and result state, but no arguments or raw tool output. Prompt instructions distinguish returned data from independently verified conclusions.
- Security Mode redacts labeled credentials and filters common embedded instruction clauses from tool output before it re-enters model context or is stored in session history. This is an evaluated heuristic, not a complete injection defense.
- The untrusted-document filter now covers varied role-prefixed, override, exfiltration and tool-invocation wording. Regression cases also preserve ordinary log facts and benign security-documentation sentences; arbitrary injection and evidence-removal false positives remain open risks.
- The root source scanner now includes `.pem` and `.key` files; its synthetic evaluation caught the previous `.pem` coverage gap.
- Defensive scanner evaluation v2 adds dynamic-evaluation, shell-command construction and safe-configuration cases while preserving v1, recording a scored artifact and its dataset hash.
- Evaluation dataset digests normalize CRLF/CR to LF so their identity remains stable on Windows checkouts; platform run `52111372710` caught the regression and run `52112017950` passed after the fix.
- Removing the unused root `ffaivideo` development dependency cleared the root package's nine known advisory records; the separate `character-flow` package retains four findings and is outside the preview tarball.
- Safe lockfile updates fixed available advisories in the SwordCLI workspace dependency tree.
- Installers accept a repository ref for isolated verification, use locked installs (including the SwordCLI workspace build on Windows), preserve local configuration through upgrade, and support a test-only startup skip. A platform-matrix lifecycle test now covers clean install, offline CLI launch, upgrade preservation, and uninstall.

## Remaining release blockers

1. Expand the 36-case development engineering benchmark into a larger independently reviewed and sealed evaluation set. The first paired run is negative for V7 (12/36 vs. base 15/36); do not claim engineering accuracy improvement from it.
2. Expand the defensive evaluation into the isolated environment specified for release: synthetic logs, misconfiguration fixtures, mock services and sample dependency reports, with model-backed and runtime measurements. A new scripted-provider pipeline test exercises these fixture types through real file tools and a mock HTTP transport, but it is one scenario and does not measure model detection, false positives or remediation quality. The 17-case scanner suite remains deterministic scanner-only evidence, not a full environment evaluation.
3. Broaden actual local-provider untrusted-document evaluation beyond one synthetic incident fixture. Unit and mocked-pipeline regressions now cover varied directives and benign text, but they do not establish model resistance to varied injection wording or characterize model-visible evidence loss across documents.
4. Establish distinct development and sealed evaluation corpora with custody/overlap checks against the available training data. The private corpus is unavailable; current overlap checking is text-based.
5. Confirm exact training-base weight identity. The notebook path now resolves to Kaggle model version ID `672355`, and its files and sizes are recorded in `v7-manifest.json`, but the Kaggle metadata exposes no source file hashes or upstream Hugging Face revision. The archived tokenizer/template are verified and used for local inference; template alignment did not improve tool reliability.
6. Repeat the exact tarball and changed-file secret scans after the final candidate is built. Current findings were triaged as synthetic/test/documentation examples, but a whole-worktree scan could not complete under the local resource limit.
7. Recheck CI after any subsequent code changes. CI run `52143428223` and the full three-platform matrix `52143428315` pass on `ba73095`. A fresh fetch showed `main` (`449ff7d`) is already an ancestor of the branch head, so no mainline conflict resolution was needed.

## Proposed V8 plan (not started)

Keep the current V7 archive and its hashes as the immutable baseline. Before any cloud training run, review the failure clusters and approve a new dataset manifest with separate development and sealed cases. Focus development examples on automatic tool-call suppression, exact preservation of user values, omission of unrequested optional fields, malformed JSON recovery, multi-turn tool protocol, and refusal cases where V7 regressed against base. Include contrastive examples for ambiguous, negated and quoted requests so a higher tool-call rate cannot come from forced execution. Keep tool schemas identical to runtime schemas and exclude sealed examples from training and tuning. Pre-register acceptance gates for refusal accuracy, exact argument accuracy, call rate, schema validity, and per-category safety regressions; require a fresh paired base/V7 run with identical prompts and pinned templates. Review the results before deciding whether to train. Training, if later authorized, must run on Kaggle or Colab, never on this machine.

## Reproduction commands

```sh
npm test
(npm run eval:defensive-source)
(node --test sword-server/test/*.test.js)
(cd swordcli/server && ../node_modules/.bin/vitest run --pool=forks --fileParallelism=false)
node scripts/test-installer-lifecycle.mjs
npm audit
npm audit --omit=dev
npm audit --prefix swordcli
python3 test/test_verify_ethics_footprint_sft_output.py
python3 test/test_ethics_footprint_eval_scoring.py
```

No merge, new release publication or V8 training has occurred from this work. The pre-existing `v0.1.0-preview.1` remains a separate public release, not an outcome of this PR. The preview release recommendation remains **NO-GO** until the blockers above are closed and the report is refreshed against the final candidate commit.
