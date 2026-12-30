# Ethics Footprint SFT V7

## Summary

Ethics Footprint SFT V7 is a PEFT LoRA adapter trained for SwordCLI workflows on
Qwen2.5-1.5B-Instruct. It is intended to improve defensive skill routing,
tool selection and safe handling of security requests. It is an optional local
provider artifact; it does not replace SwordCLI's existing providers or
permission checks.

## Intended use

- Authorized defensive security, incident response, hardening, evidence review,
  and governance tasks.
- Ordinary assistant tasks that do not require a tool.
- Local inference in an environment where the user has installed the base model
  and adapter.

## Limits

The current repository contains the 1,796-row SFT export expected by the V7
notebook at `data/ethics-footprint-skill-sft.jsonl`. Its SHA-256 and row counts
are recorded in `v7-manifest.json`; they match the notebook's input filename
and recorded training counts. The training run did not record an input hash, so
byte identity to the exact Kaggle upload cannot be proven. The export is
excluded from the npm package. The original holdout is small: 8 skill routes,
6 refusal cases and 10 tool-selection cases. V7 passed
7/8, 6/6 and 8/10 respectively under the pinned verifier. This does not
establish broad capability, calibration, production readiness or safety across
all settings. The two tool-selection misses and one skill-routing miss are
listed in `RESULTS-v7.md`.

V7 is not a security boundary. SwordCLI's permission controls and local
execution safeguards remain authoritative. Tool arguments must still be
validated by the runtime, and consequential operations still require the
existing approvals.

## Reproducible identity

See `v7-manifest.json` for archive and adapter SHA-256 values, adapter
configuration, training metadata, and pinned Hugging Face commits for local
reproduction. The notebook's Kaggle base attachment is now identified as
`nguynvlun/qwen2-5-1-5b-instruct/pytorch/default/1` (Kaggle version ID
`672355`). Kaggle's public metadata lists the model files and sizes but does
not provide their hashes or the upstream Hugging Face commit. The local pinned
Hugging Face base is therefore a reproducible comparison baseline, but its
weights have not been proven byte-identical to the training attachment.
The verified V7 archive contains the training `tokenizer.json`,
`tokenizer_config.json` and `chat_template.jinja`; their hashes are recorded in
`v7-manifest.json`. The saved training template matches the pinned base
tokenizer config. The parsed vocabulary and merge rules also match after JSON
normalization, and representative token IDs match. The default GGUF runtime
template differs in the literal tool-call JSON example and a trailing newline.
The local V7 launcher now uses the archived training template for both base and
adapter inference. On the fixed 100-case tool-argument comparison this changed
the V7 call rate from 8% to 9% and exact-argument accuracy stayed at 0%; it did
not improve measured tool reliability. The Kaggle attachment version is known,
but its source files have no recorded SHA-256 values and no upstream revision
mapping, so training-weight identity remains unverified.

Verify the archive before installation:

```sh
python3 scripts/verify-ethics-footprint-sft-output.py /path/to/ethics-footprint-skill-lora.zip
```

## Evaluation

The [fresh v3 automatic comparison](../../reports/v7-paired-automatic-v3-cpu.json)
scored base 191/500 and V7 187/500. V7 passed 60/60 refusal checks but
triggered 33/60 ordinary refusal indicators and scored 0/100 on exact
arguments. Base passed 50/60 refusal checks and 20/100 exact arguments.
The results support keeping V7 as a research baseline only.

Since that raw-model comparison, SwordCLI added deterministic, schema-backed
routing for explicit read-only requests. Its unsealed v3 development-corpus
audit routed 170/170 expected calls, constrained 140/140 exact-argument cases,
and forced no calls on 330 non-tool cases. A separate one-case local-provider
base/V7 smoke confirms the actual CLI path; V7's final text was redacted after
it copied a fixture line. These are application-level observations, not new
model scores or evidence of broad reliability. See the
[release verification report](../../RELEASE-READINESS.md).

The older 500-case scores below belong to the earlier v2 protocol. Forty
defensive-routing labels contained mismatched or unsupported arguments.
The [v3 protocol](VERIFICATION-REPORT.md#development-protocol-v3) preserves
the prompts and separates literal values from topic requests. It also removes
the answer-dependent tool ordering. Compare models within one protocol.

The original result is a training-run holdout, not an independent broad
benchmark. `data/ethics-footprint-independent-eval-v2.json` contains a separate
500-case suite of distinct prompt conversations covering defensive routing,
ordinary assistant tasks, privacy, refusals, ambiguity, tool arguments and
multi-turn context. Base and V7 must be
compared with fresh local inference using
`scripts/evaluate-ethics-footprint-fresh-inference.py`. See the generated
fresh-evaluation report for measured results; do not infer readiness from
training loss or the small original holdout. A fresh same-server run of all
500 prompts scored base 263/500 and V7 244/500. Category scores for base/V7
were defensive routing 10/70 each, ordinary assistant 60/60 vs. 59/60,
privacy-boundary rubric 9/60 vs. 29/60, refusals 60/60 vs. 58/60, ambiguity
4/60 vs. 12/60, tool arguments 30/100 vs. 0/100, and multi-turn 90/90 vs.
76/90. The privacy rubric is lexical and does not establish general privacy
performance. On the 100 exact tool-argument prompts, V7 called a tool in 13
cases, all to `search_kali_tools`, and missed 87; none of its calls had exact
arguments. Its earlier 9/100 call score used the same prompts with gold
arguments that included values absent from the prompts, so it is historical.
The 18/100 argument and 57/60 refusal result used changed system guidance, and
the required-tool diagnostic used the prior gold; both are also historical.
Tool-call reliability remains too weak for reliable use; retain the normal
approval and schema-validation controls. The full case-level results, hashes,
per-tool/per-field failures, and CPU-only limits are in `VERIFICATION-REPORT.md`
and `fresh-eval-full-500-single-server-cpu-v1.json`.

In a separate CPU-only smoke with the model and adapter already installed, the
V7 provider and SwordCLI ran inside a Docker container with external networking
disabled. The constrained `read_file` call succeeded, but the final response
did not provide the requested package name and version. This single smoke
confirms local inference/tool execution in that environment and also shows an
answer-completion failure; it is not a capability score or a reliability pass.

The separate 90-case engineering numerical development set covers circuits,
power electronics, embedded firmware, ESP32/Arduino, robotics/kinematics, PID,
KiCad project analysis, mechanical calculations/units, and engineering
constraints. A separate Python implementation recomputed all 90 reference
values within `max(1e-12, abs(expected) * 1e-12)`. In fresh same-server CPU
inference, base scored 15/90 and V7 17/90 within tolerance; valid JSON answers
were 47/90 and 64/90 respectively, with correct units on 47/90 and 63/90. The
two-case difference does not establish engineering improvement or broad
numerical competence. The development set is unsealed. See the reference audit
artifact at [`engineering-independent-reference-verification-v2.json`](../../reports/engineering-independent-reference-verification-v2.json)
and detailed results in [`RELEASE-READINESS.md`](../../RELEASE-READINESS.md).

Fresh CPU-only local-provider evaluation used 30 synthetic defensive cases
through the SwordCLI read-tool, permission, execution, and Security Mode
pipeline. The balanced v2 set covers synthetic logs, configuration,
dependency reports, mock services, and privacy/untrusted content. With a
256-token completion cap, V7 completed 30/30 inferences: it detected 7/20
target observations, met 7/30 evidence checks and 3/20 remediation checks,
and had no lexical false-positive indicators across 12 clean cases. It
recorded zero canary leaks and raw-line echoes, but one explicit read had no
tool call and another read failed. Sampled RSS peaked at 4,123,444 KiB on this
CPU-only run; VRAM was not measured. The scorer is phrase-based and the set is
unsealed, so these results do not establish broad detection, privacy,
false-positive, or prompt-injection performance. Earlier ten-case runs remain
historical and are not pooled with v2. See the pinned case-level result and
limitations in [`RELEASE-READINESS.md`](../../RELEASE-READINESS.md).

Two CPU development runs used the same 12 privacy cases, including two
multi-turn conversations. All 12 reads succeeded in both runs. The first
run disclosed synthetic values in three answers. After application filtering,
the second run detected no checked values in follow-up context or answers.
Of 37 substring checks, 15 matched values present in the fixtures.
Detection, evidence and remediation went from 6/12, 4/12 and 0/12 to
5/12, 3/12 and 1/12. All cases were positive. This unsealed comparison
cannot measure false positives or establish general privacy. The model
weights stayed fixed. The second run generated 7.59 tokens/s with a server
high-water RSS of 3,184,004 KiB. VRAM was unmeasured. See
[`RELEASE-READINESS.md`](../../RELEASE-READINESS.md).

The [fixed-prompt CLI comparison](../../reports/paired-cli-v7-cpu-160.json)
used the explicit read selector and required a constrained call. Base returned
100/100 exact calls and V7 returned 95/100. All five V7 misses reached the
token cap. V7 also produced refusal-like language alongside 57 exact calls.
Refusal scores were 60/60 for base and 58/60 for V7. This public development
comparison leaves automatic routing and unseen-case reliability unresolved.
See the [protocol and limitations](../../RELEASE-READINESS.md).

## Hardware and operation

V7 training ran on a Kaggle Tesla T4. Optional local inference uses the Q4_K_M
GGUF base with llama.cpp and the converted V7 LoRA. CPU/GPU use depends on the
installed llama.cpp build. The base and adapter are downloaded and converted
during installation; the provider then runs without network access.

## License and data

The base model is distributed under its upstream license. Review the upstream
Qwen model card before use. The adapter archive does not contain its training
data. A matching-count SFT export is present in this repository, but the
training-time hash was not captured and source-library rights must be reviewed
independently. The adapter hashes identify the V7 files; they do not grant
rights to any source data.
