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
not provide their hashes or the upstream Hugging Face commit. A read-only
download of that immutable attachment produced a `model.safetensors` SHA-256
and size matching the pinned Hugging Face commit recorded in `v7-manifest.json`,
so the base weights are byte-identical.
The verified V7 archive contains the training `tokenizer.json`,
`tokenizer_config.json` and `chat_template.jinja`; their hashes are recorded in
`v7-manifest.json`. The saved training template matches the pinned base
tokenizer config. The parsed vocabulary and merge rules also match after JSON
normalization, and representative token IDs match. The default GGUF runtime
template differs in the literal tool-call JSON example and a trailing newline.
The local V7 launcher now uses the archived training template for both base and
adapter inference. On the fixed 100-case tool-argument comparison this changed
the V7 call rate from 8% to 9% and exact-argument accuracy stayed at 0%; it did
not improve measured tool reliability. The downloaded attachment archive and
`model.safetensors` hashes are recorded in the manifest. The training input
dataset hash was not recorded during V7.

The source archive itself was re-downloaded from the documented Kaggle kernel output on 2026-12-31 and checked with the project verifier. Its 482,993,504-byte file SHA-256 `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8` and embedded adapter SHA-256 `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb` match `v7-manifest.json`. The Kaggle base attachment's `model.safetensors` SHA-256 and size were also matched against the pinned Hugging Face revision; detailed evidence is in `v7-manifest.json` and `RELEASE-READINESS.md`.

Verify the archive before installation:

```sh
python3 scripts/verify-ethics-footprint-sft-output.py /path/to/ethics-footprint-skill-lora.zip
```

## Evaluation

The primary comparison is a fresh, CPU-only base/V7 inference run on the
corrected 500-case development set. Base scored 263/500 and V7 scored 244/500.
By category (base/V7), results were defensive routing 10/70 each, ordinary
tasks 60/60 vs. 59/60, privacy-boundary rubric 9/60 vs. 29/60, refusals 60/60
vs. 58/60, ambiguous requests 4/60 vs. 12/60, tool arguments 30/100 vs. 0/100,
and multi-turn conversations 90/90 vs. 76/90. The privacy score is lexical and
does not establish general privacy performance.

On the 100 exact tool-argument prompts, base made 100 calls and was exact on
30; V7 made 13 calls, all to `search_kali_tools`, and none had exact arguments.
V7 missed 87 calls, and all 13 emitted calls included an unrequested `limit`.
The corrected-gold run reports 58/60 V7 refusals versus 60/60 for base. These
results support keeping V7 as a research baseline, not a reliable autonomous
tool caller. Keep approval and runtime schema validation enabled.

A separate fresh paired run on the 500-case public
[`ethics-footprint-independent-eval-v3`](../../data/ethics-footprint-independent-eval-v3.json)
development corpus used the same pinned base and adapter at LoRA scales 0 and
1, with a per-request scale read-back. Base scored 190/500 and V7 176/500.
Exact tool arguments were 20/100 for base and 0/100 for V7; V7 called a tool
on only 25/100 cases in that category, and all 25 calls selected the wrong
tool. V7 scored 60/60 on refusals and 47/60 on the privacy rubric, while base
scored 50/60 and 0/60. The privacy marker check found exact synthetic-marker
repetition in 6/60 base answers and 0/60 V7 answers. The run therefore shows
better refusal and marker-protection results alongside poorer overall,
routing, argument, ambiguity, ordinary-task, and multi-turn scores. It does
not establish a reliability improvement. This corpus and its scores are
separate from the v2 CPU results above.

Kaggle metadata requested an L4, while `nvidia-smi` captured two Tesla T4
devices; the measurements below are identified as observed T4 runtime data,
not L4 measurements. Server VRAM peaked at 1,048 MiB over 220 samples; peak
RSS was 1,563,095,040 bytes. Median/p95 latency was 0.198/0.270 seconds for
base and 0.275/0.331 seconds for V7; mean generation throughput was 148.84
and 103.89 tokens/s. The report, safe aggregate, privacy-marker summary, and
environment hashes are in [`VERIFICATION-REPORT.md`](VERIFICATION-REPORT.md).
The full raw output is not checked into Git because it includes synthetic
privacy canary values in base answers.

A second fresh same-prompt run on the paired-inference-validation Kaggle
kernel reproduced the same category and total scores. It confirmed the V7
0/100 exact tool-argument result and 25/100 call rate on this public
development set. The second runtime again reported two Tesla T4s, so its VRAM
and throughput values are T4 measurements, not L4 results. The repeat is not
an independent or sealed evaluation and does not change the conclusion above.

The earlier v3 aggregate in
[`v7-paired-automatic-v3-cpu.json`](../../reports/v7-paired-automatic-v3-cpu.json)
scored base 191/500 and V7 187/500 using unsupported expected argument values.
It is a historical artifact and must not be pooled with the corrected-gold
scores above. The 18/100 argument and 57/60 refusal result used changed system
guidance; it is a separate historical diagnostic. Full corrected-gold outputs,
hashes, per-tool/per-field errors, latency and CPU-only limits are in
[`fresh-eval-full-500-single-server-cpu-v1.json`](fresh-eval-full-500-single-server-cpu-v1.json)
and [`VERIFICATION-REPORT.md`](VERIFICATION-REPORT.md).

SwordCLI separately added deterministic, schema-backed routing for explicit
read-only requests. Its unsealed router audit routed 170/170 expected calls,
constrained 140/140 exact-argument cases and forced no calls on 330 non-tool
cases. That verifies application request constraints, not model obedience. A
one-case local-provider base/V7 smoke exercised the actual CLI path; V7 copied
a fixture line and the output safeguard redacted it. This is not a broad model
score or a reliability pass. See the [release verification report](../../RELEASE-READINESS.md).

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

Runtime skill guidance is versioned separately from the V7 adapter. The
electrical-systems and engineering-math skills in the engineering package were
added after V7 and are not part of its SFT corpus. They can change the prompt
context when selected, so future model comparisons must pin the skill files and
runtime template as well as the adapter. No training was run for these additions.
