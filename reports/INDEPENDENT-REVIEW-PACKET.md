# SwordCLI independent review handoff

**Purpose:** Give an independent reviewer a reproducible, bounded review of the current development evidence. This packet is not a review result and does not approve a release.

**PR:** [#25](https://github.com/BayazidHabibSiddikee/Sword-CLI/pull/25)  
**Runtime-code candidate** `6860689`. The untrusted-output hardening, follow-up read-only permission test, and schema-backed explicit routing are recorded on this branch. CI and the platform matrix passed at the preceding code head `ce28595`; this documentation and dependency-lock update requires its own CI run. The history scan still has the previously reported findings. Individual model evaluation artifacts below record their own inference/runtime provenance.

**Reviewer:** To be nominated by the project owner.  
**Review date and conclusion:** Not yet recorded.

## Review artifacts

| Evidence | Artifact | SHA-256 | Scope and known limit |
| --- | --- | --- | --- |
| V7 reproducibility manifest | [`v7-manifest.json`](../training/ethics-footprint-optimized-sft/v7-manifest.json) | `3a848ec30cbbd13047fdcaa2dde6aba1bb23533d3aa912a7a6357a8adfa46225` | Pins archive, adapter, local base and converter details. Training-time base file hashes were not recorded by Kaggle, so exact training-base identity remains unresolved. |
| Corrected 500-case paired evaluation | [`fresh-eval-full-500-single-server-cpu-v1.json`](../training/ethics-footprint-optimized-sft/fresh-eval-full-500-single-server-cpu-v1.json) | `184d487e0fd926cf474420015fe2f39c02698ac9ef2654ee7843729cb417151d` | Fresh CPU-only base/V7 inference; development corpus, not sealed. |
| Fresh 500-case automatic paired evaluation | [`v7-paired-automatic-v3-cpu.json`](v7-paired-automatic-v3-cpu.json) | `746b0e554f8b11fcd1c7f0901db2eecdaeb3ff5e208f2d8c3aff09f2e0fff36b` | 1,000 fresh CPU requests, 500 paired development prompts. Base 191/500 and V7 187/500. V7 exact arguments 0/100, 88 missing calls, 11 wrong tools, and one argument mismatch. Not sealed; no generated tool calls executed. |
| Paired explicit CLI inference | [160 fixed cases](paired-cli-v7-cpu-160.json) | `1fd711280ac0be83332e55ef3f2219847e1452a5be5a36eb4fa12ff136ef9818` | Base/V7 exact 100/95 of 100, refusals 60/58 of 60. Inspect five capped misses and 57 refusal markers on successful V7 calls. Explicit constrained calls only. |
| Defensive model development set | [`defensive-model-eval-dev-v2.json`](../data/defensive-model-eval-dev-v2.json) | `27df8ddb27c98b3a74cfd68c264847dbe5b26ea11801dc39033706f4c082b847` | 30 cases; six each for logs, misconfiguration, dependency reports, mock services, and privacy/untrusted content. Unsealed. |
| Defensive V7 result | [`defensive-model-evaluation-v7-cpu-dev-v2-full.json`](defensive-model-evaluation-v7-cpu-dev-v2-full.json) | `e47badb42f82e515cf06c2cdfa0045e3c994b76615a894154e8988b21acff46c` | Detection 7/20, complete evidence 7/30, remediation rubric 3/20 positive cases; CPU-only. |
| Initial V7 privacy run | [12 cases](defensive-privacy-eval-v7-cpu-dev-v1-pinned.json) | `164c8deb43f906ebc749e2f7af847ffa2543100370dbc415d3f194bf24642a41` | Three final answers with matching disclosures. Provider exposure was unmeasured. |
| Guarded V7 privacy run | [Same prompts](defensive-privacy-eval-v7-cpu-dev-v1-guarded.json) | `d36a4c21dc7fa1ede954c54fba38920ea00390f29076ce8cbf3e5281c713f90e` | No checked disclosures in 12 provider follow-ups or answers. Detection 5/12. No clean cases. |
| Guarded server timings | [24 requests](defensive-privacy-eval-v7-cpu-dev-v1-timings.tsv) | `6ec0c767d876ca1d1ee08eef184efa78087fa8b91cd5de99aa5c9dbdf1a0d985` | CPU phase timings from the dedicated local server. |
| Fresh local CLI schema-router smoke | [`local-provider-v7-explicit-read-schema-e2e-v2.json`](local-provider-v7-explicit-read-schema-e2e-v2.json) | `24497663fbcacc4e40016965c51d165dda2f0ef34becb908a0b3b49e8061a563` | One synthetic paired base/V7 read through the actual local provider and CLI. Both calls succeeded; V7's final text was redacted after copying evidence. Embedded template; not a quality benchmark. |
| Engineering development set | [`engineering-independent-eval-dev-v2.json`](../data/engineering-independent-eval-dev-v2.json) | `3f9653993bc2e6d085dbb8993bfc0f1e3dc1c1633e60659ac412357ea4a0dd7e` | 90 cases across nine domains; unsealed. |
| Separate engineering reference recomputation | [`engineering-independent-reference-verification-v2.json`](engineering-independent-reference-verification-v2.json) | `1ab4649c313d5302823ffbf4fcb897b2838a435f6fcb41ef5599e9e9fc00e713` | Separate Python implementation recomputed all 90 references within the documented numerical bound. This is a code-level cross-check, not an external review. |
| Current release-readiness report | [`RELEASE-READINESS.md`](../RELEASE-READINESS.md) | `a239d43abc422327f8604f9463d62e8d40eb2dc5448f7f785a80e1052a8f1159` | Fresh local and remote checks at the current code head, schema-backed routing, a paired local-provider smoke, V7, engineering, defensive, installer, audit, packaging, historical credential findings, and release gates. Recommendation is NO-GO. |

## Current branch verification

At PR head `3f046ef`, [CI](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52602163555) and [Platform Compatibility](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52602163796) passed. Windows, macOS and Ubuntu completed clean install, upgrade, offline launcher/read and uninstall checks; the Windows job took 16m52s. GitGuardian passed. The Vercel check on this docs-only commit was rate-limited; the earlier [preview deployment](https://swordcli-git-feat-swordcli-defensive-21cdc0-2208053mteruet-8609.vercel.app) at `34b0ed4` uses the same application code and redirects unauthenticated requests to Vercel SSO.

At documentation-only head `21939c3`, [CI run 52606078787](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52606078787) and [Platform Compatibility run 52606078724](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52606078724) passed. Linux, macOS and Windows lifecycle checks passed; the Windows lifecycle step took 16m41s. GitGuardian passed. The Vercel check hit the build rate limit. The earlier preview at `34b0ed4` uses the same runtime code and redirects unauthenticated requests to Vercel SSO. No runtime code changed.

At PR head `7774a9b`, [CI run 52609470533](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52609470533), [Platform Compatibility run 52609470525](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52609470525), and GitGuardian passed. Linux, macOS, and Windows clean install, upgrade, offline launch, and uninstall passed; Windows took 18m43s. The Vercel check was rate-limited and no deployment for this head was verified. The previous preview at `34b0ed4` is SSO-protected. No runtime code changed.

At documentation-only head `95d1811`, [CI run 52613081975](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52613081975), [Platform Compatibility run 52613081970](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52613081970), and GitGuardian passed. Linux, macOS, and Windows lifecycle checks passed; Windows took 18m24s. Vercel was rate-limited. A current-head history scan reported 56 matches across 523 commits (21 commits, 22 files), matching the prior finding count. The hard-coded ByNara proxy key and source-database encryption-key default remain in reachable history and still need owner-side verification. No secret values are included. This verification predates the untrusted-output hardening follow-up.

On the same application code, local root tests passed 682 with one skip, Python discovery passed 66, package-content verification passed, and five npm audits reported zero vulnerabilities. Current-tree Gitleaks scans returned 47 source matches across 18 files and 18 package matches across 10 files. The HEAD history scan at `3f046ef` covered 520 commits and returned 56 matches across 22 files. Most findings are fixtures, tests, documentation and checksum metadata, but history also contains a hard-coded ByNara proxy key and a source-database encryption-key default in commits reachable from `origin/main` and this PR. Later commits removed both from current code; repository evidence does not establish credential revocation or re-encryption of affected databases. GitHub secret scanning is enabled with zero alerts, which does not resolve those findings. No secret values are included here. OpenSSL rejected both packaged private-key-shaped development fixtures. Independent security review remains pending.

In the subsequent hardening follow-up at `6ff3225`, a 16-variant prompt-injection probe identified seven missed directive shapes. New unit and end-to-end pipeline regressions cover those cases; 17 focused tests passed, and the full Node suite passed 683 with one skip. The same 16 probe cases then sanitized 16/16. The follow-up passed root/workspace CI and Windows, macOS, and Ubuntu lifecycle checks. A staged-diff Gitleaks scan found no matches. The HEAD history scan at `6ff3225` covered 524 commits and returned the unchanged 56 matches. These results do not establish general prompt-injection resistance.

A second probe found 13 misses in 20 additional phrasings. The regression now contains 35 directive variants and all pass; representative variants are exercised through the real defensive file-tool pipeline. A separate end-to-end permission test has the model attempt a file write after reading untrusted evidence with read-only grants; the runtime blocks the write and creates no file. Focused tests pass 18/18 and full Node passes 684 with one skip. The complete follow-up at `13f47b5` passed root/workspace CI and Windows, macOS, and Ubuntu lifecycle checks. Vercel remains rate-limited; no deployment for the current follow-up is verified.

V7 remains the baseline. There is no sealed dataset and no sealed-set evaluation. No V8 training, merge, or release has started. Reviewer nomination and sealed-set custodian selection are still pending.

## Requested independent checks

1. Recompute each artifact hash and confirm the checked-out branch, PR head, model manifest, and report refer to the stated candidate.
2. Review the V7 base-model identity caveat, adapter provenance, training-input hash gap, tokenizer/template alignment, and inference commands. Confirm that claims do not exceed available provenance.
3. Independently check engineering formulas, units, edge conditions, and tolerances. Review the Python recomputation separately from the benchmark scorer, then inspect paired raw model outputs and category scores.
4. Review the defensive expected findings and clean cases against the synthetic fixtures. Check for label leakage, scorer blind spots, missed findings, false positives, evidence completeness, privacy leakage, and remediation quality.
5. Review the 500-case prompt/gold corrections and the overlap audit against the recorded training export. The public development corpus must not be described as sealed, and exact non-overlap must not be overstated as semantic disjointness.
6. Re-run the cited tests and record any failures, disagreements, or unsupported conclusions. Keep the review independent of the original evaluator author.
7. Determine whether the historical proxy credential or source-database encryption key was active, verify revocation/rotation and any affected database re-encryption, and assess whether repository-history remediation is required. Do not infer safety from the later code fixes or the absence of GitHub secret-scanning alerts.
7. Determine whether the historical proxy credential or source-database encryption key was active, verify revocation/rotation and any affected database re-encryption, and assess whether repository-history remediation is required. Do not infer safety from the later code fixes or the absence of GitHub secret-scanning alerts.

## Sealed evaluation custody plan

The artifacts above are public development evidence. A future sealed set must be created and held separately by a named custodian who is not writing training examples or tuning against its labels. Keep its prompts and labels out of the Git repository, npm package, model-training upload, prompt tuning, threshold selection, and public reports. Before any evaluation, the custodian should freeze and hash the set, provide only a runner interface to the evaluator, and retain labels until model outputs and scoring code are frozen. Publish aggregate results and the custodian's signed manifest after scoring; publish individual prompts only if the custodian approves.

**Custodian:** To be nominated by the project owner. No sealed corpus is currently established, and no V8 training or sealed-set evaluation has been started.

## Reviewer result

- Reviewer identity and independence basis: _pending_
- Artifacts and candidate hash reviewed: _pending_
- Reproduction commands and environment: _pending_
- Findings and deviations: _pending_
- Recommendation: _pending_
- Date and signature/approval reference: _pending_

## Current PR head update

The current PR head is `db4ad2a4dba191f7cda5cd33372f909b12327919`, open as draft PR #25. Root/workspace CI run [52643969963](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52643969963), Platform Compatibility run [52643970344](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52643970344), and GitGuardian passed. Windows passed in 19m35s, macOS in 4m47s, and Ubuntu in 2m29s. Vercel is rate-limited for this head. The preceding `15fde22` preview deployment completed, but unauthenticated access redirects to Vercel SSO.

Fresh local verification at the same checkout passed `npm test` (684 passed, one skipped), Ethics Footprint verifier/scoring regressions (24 and 39 passed), server tests (3 passed), companion tests (517 passed, one skipped), the 17-case defensive source fixture evaluation (10/10 expected findings, no false positives or rubric failures), and package-content verification. All five npm audits reported zero vulnerabilities. The Linux installer lifecycle passed clean install, upgrade preservation, offline launcher/read, and uninstall. Gitleaks scanned 531 reachable commits and found 56 historical matches in 22 files / 21 commits (48 generic API-key, 3 AWS-token, 1 Stripe-token, 4 private-key rule matches). A staged report diff scan found no leaks. These findings do not resolve historical credential rotation or affected database handling.

The [updated release report](../RELEASE-READINESS.md) SHA-256 is `bb9e366138080be0fecb5c21fad0128c269bccdaff38e44aab1ed7498765e3bd`. The read-only permission E2E regression shows the runtime blocks a mock provider's attempted follow-up write after untrusted evidence; this is one regression case, not general prompt-injection assurance. Reviewer nomination and sealed-set custody remain pending; no sealed corpus exists. V7 still misses the automatic tool-call reliability gates, and VRAM remains unmeasured. Recommendation: **NO-GO**. No V8 training, merge, or release occurred.

## Schema-backed routing update at code head `ce28595`

The current routing update uses only the active Security Mode `load_skill` enum for explicit guide loads and checks the generated ID against the same schema before dispatch. The unsealed v3 router audit routed 170/170 expected tool requests across six tools, produced exact constrained schemas for all 140 exact-argument cases, and forced no calls for 330 non-tool cases. `npm test` passed 688 with one skip; Python discovery passed 66; focused agent/routing tests passed 43; package-content verification passed. A single fresh paired local-provider smoke is in the artifact table above; it does not establish aggregate model quality.

At code head `ce28595`, Root/workspace CI run [52704943789](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52704943789), Platform Compatibility run [52704943863](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52704943863), and GitGuardian passed. Windows lifecycle took 18m50s; macOS 4m58s; Ubuntu 8m34s. The working tree contained unrelated untracked `vendor/agent-scripts/skills/video-transcript-downloader/package-lock.json`, which was not included. The PR is still draft. Reviewer nomination, sealed custody, historical credential/database handling, broad V7 reliability, and VRAM remain unresolved. Recommendation remains **NO-GO**; no merge, release, or V8 training occurred.

At code head `6130512`, the fresh SwordCLI audit identified and fixed the moderate minimatch advisory by updating only transitive lockfile resolutions. Root, root-production, server, SwordCLI, and API Recon runtime audits all report zero vulnerabilities. SwordCLI tests passed 517 with one skip; its build and package-content check passed. At this exact head, Root/workspace CI run [52711268484](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52711268484), GitGuardian, and Platform Compatibility run [52711268474](https://github.com/BayazidHabibSiddikee/Sword-CLI/actions/runs/52711268474) passed. Ubuntu, macOS, and Windows install/upgrade/offline/uninstall lifecycles passed in 3m25s, 4m11s, and 18m20s respectively. This lockfile follow-up has not yet been independently reviewed. The recommendation remains **NO-GO**.
