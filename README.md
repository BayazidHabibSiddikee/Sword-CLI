# SwordCLI

**Built for hackers and engineers. Open to everyone.**

A local-first AI command center for builders, researchers, students, makers, and curious people who want to understand and improve technology.

[Watch the SwordCLI product video](docs/media/swordcli-promo.mp4) (about one minute, 1080p).

SwordCLI is an extensible terminal-based AI agent and companion platform designed to help technical people think, build, investigate, automate, and learn. It brings AI models, engineering workflows, coding tools, knowledge retrieval, and agent integrations into one workspace that you control.

It is designed for people who work close to real systems: software developers, mechatronics and electronics engineers, robotics builders, researchers, students, makers, system administrators, and security practitioners.

Security features are intended only for systems you own or are explicitly authorized to assess.

## Project status

SwordCLI is preparing its **0.2.1-rc1 release candidate**. It remains a testing preview, not a stable production release. Breaking changes may occur.

| Platform | Status | Notes |
| --- | --- | --- |
| Linux | Primary preview target | Native CLI/TUI and optional Docker deployment |
| Windows | Compatibility testing | Platform-specific behavior and support may vary |
| macOS | Compatibility testing | Platform-specific behavior and support may vary |

See [swordcli/RC1-RELEASE-MANIFEST.md](swordcli/RC1-RELEASE-MANIFEST.md) and [swordcli/DEPLOYMENT.md](swordcli/DEPLOYMENT.md) for the exact release evidence and known limitations.

## What SwordCLI is for

- **Engineering and making:** workflows around electronics, embedded systems, robotics, automation, simulation, and technical problem-solving.
- **Software development:** understand repositories, write and review code, debug failures, and run tests.
- **Ethical security research:** organize authorized reconnaissance, security checks, findings, and reports.
- **Knowledge and research:** search local documentation and project knowledge through hybrid retrieval.
- **Agentic workflows:** connect tools and MCP servers, delegate bounded tasks, and organize work from the terminal.
- **Local-first control:** use compatible model providers while keeping the companion service bound to localhost by default.

## Key features

### Agent workspace

- Interactive CLI and TUI agent.
- Shared agent sessions between the terminal and companion Web UI.
- Persistent conversation history and session synchronization.
- Session model and tool allow/deny policy synchronization.
- Explicit local-only session mode when Web synchronization is not needed.
- Tool approval gates for sensitive operations.

### Cron scheduler

- Persistent scheduled jobs and execution history.
- Timezone-aware scheduling.
- Pause, resume, cancel, and manual execution controls.
- Scheduled agent turns are text-only and do not receive interactive tool permissions.

### Provider management

- Support for compatible hosted and local model providers.
- Interactive `/provider setup` wizard.
- Provider credentials stored through the companion API's encrypted credential store.
- Masked credential input and provider management from the TUI.

### Security Lab

- Local security-tool inventory and scan history.
- Security findings with file and scan evidence.
- Isolated execution for supported local scanners.
- Scoped security engagements with explicit authorization and separate scan confirmation.
- Bounded Nmap engagement support; other detected tools may be inventory-only rather than executable integrations.

Scanner availability depends on the installed tools and supported isolation environment. The production Docker deployment does not mount the host Docker socket or bundle a scanner execution service.

### Development and integrations

- Multi-provider routing, including OpenAI-compatible endpoints.
- MCP integrations: connect external servers using `sword mcp add <name> <cmd>` or expose SwordCLI capabilities using `sword mcp serve`.
- Hybrid RAG using local BM25, SQLite FTS5, and TF-IDF indexing.
- Companion Web UI for sessions, provider management, connections, Cron, and Security Lab.
- Approval-aware technical workflows and structured findings/report exports.

## Requirements

For native Linux installation:

- Git
- Node.js 22 or newer
- npm

Some Linux systems may also require Python 3, `make`, and a C/C++ compiler when a native dependency such as `better-sqlite3` cannot use a prebuilt binary.

The native installer does not provision operating-system packages. Install required system dependencies before running it.

Docker Engine and the Docker Compose plugin are required only for the optional container deployment.

## Installation

### Linux native installation

```sh
curl -fsSL https://cli.swordhall.tech/install | bash
```

The native installation provides the CLI/TUI and companion workspace without requiring Docker.

### Engineering CLI package

From a checkout, `npm run build:engineering-app` builds an installable archive
at `dist/sword-engineering-cli-1.0.0.tgz` (the filename follows the package
version). Copy it to a machine with Node.js 22+ and npm, then install and run:

```sh
npm install -g ./sword-engineering-cli-1.0.0.tgz
sword-engineering --mode robotics
```

This is the local CLI with eleven engineering skills, 38 built-in model tools, and
seven Engineering Lab workflows. It requires a
configured model provider and any external engineering tools used by a task.
It does not include the companion web workspace. The underlying CLI still has
general tools and commands; the selected skill contents are engineering-focused.
This archive is built locally and has not been published to a registry.

| Local CLI download | Build command | Installed command |
| --- | --- | --- |
| Engineering | `npm run build:engineering-app` | `sword-engineering --mode robotics` |
| Defensive security | `npm run build:defensive-app` | `sword-defensive --mode security` |
| Both | `npm run build:combined-app` | `sword-combined --mode security` or `sword-combined --mode robotics` |

Each build writes an npm archive to `dist/`. Add `--persona rishad` to select a
character at startup or use `/character rishad` during a local session. The tool
guide is loaded as workflow instructions and includes availability checks for the
Lab adapters. The defensive package ships its own guide for 38 model-callable tools
and omits Engineering Lab code. It includes hardening and Kali defensive-toolkit
guidance. That skill bundles an index snapshot of 778 Kali package entries and
2,334 command names, and points to the live catalog for current descriptions.
It covers safe selection for authorized inventory, local code and dependency checks, packet
evidence, and incident triage. It does not install Kali tools.

### Ethics Footprint defensive security skills

The `ethics-footprint` skill routes defensive incident response, forensics,
detection, hardening, and governance work into 359 imported reference skills,
plus selected APK reverse engineering, RuView, Strix, and SpiderFoot guides.
Use `load_skill` with a specific reference name; SwordCLI prepends its defensive
scope rules whenever one of the imported references is loaded. Source revisions
and licenses are recorded in `cli/skills/ethics-footprint/library/SOURCE.json`.
The third-party applications themselves and a private fraud complaint PDF are
not included.

SwordCLI also bundles ten original HexStrike-inspired review guides for
defensive assessment results: general, web application, cloud/container,
forensics, network exposure, dependency/advisory, asset inventory, threat
intelligence, API security, and binary/firmware reviews. These guides
help analyze supplied reports and artifacts; they do not install or invoke
HexStrike AI or launch scans. They are available through normal skill
discovery and stay outside the V7 Security Mode catalog. The upstream
[HexStrike AI repository](https://github.com/0x4m4/hexstrike-ai) provides an
MCP security-testing framework and capability catalog, not a standalone
SwordCLI skill pack.

### Engineering skill bundle

To build a portable bundle of the embedded, analog/digital electronics,
electrical systems, power electronics, engineering math, IoT, KiCad,
mechanical design, mechatronics, PID/control, and robotics kinematics skills
from a checkout,
run `npm run build:engineering-pack`. This creates
`dist/sword-engineering-skills.tar.gz`, which can be copied to another
machine with SwordCLI installed. Install the bundle there with:

```sh
mkdir -p ~/.sword/skills
tar -xzf sword-engineering-skills.tar.gz -C ~/.sword/skills
```

Restart SwordCLI to discover the installed skills. The bundle contains skill
instructions and resources; it does not install SwordCLI or engineering system
tools. The existing full installation still includes these skills.
Local shared-agent sessions can also load these skills from the server user's
`~/.sword/skills` directory or the checkout. A container has its own filesystem,
so a host-side bundle installation is not automatically visible inside it.

New CLI installations store their local knowledge database in
`~/.sword/brain/rag.db`; existing checkout databases remain in use. Set
`SWORD_RAG_DB` to choose another database path.
For updates:

```sh
~/.sword-cli/scripts/install.sh --update
```

For installation diagnostics:

```sh
~/.sword-cli/scripts/install.sh --doctor
```

### Optional Docker deployment

The companion API and built Web UI can also run through Docker Compose:

```sh
cd swordcli
docker compose up -d --build
docker compose ps
```

The production service binds to host loopback by default. Read [swordcli/DEPLOYMENT.md](swordcli/DEPLOYMENT.md) for environment configuration, backup and recovery, volumes, scanner limitations, upgrades, and rollback.

## Quick start

For a local configuration review, dependency report triage, or hardening
assessment, start the CLI in defensive security mode:

```sh
node cli/flow.js --local --mode security --prompt "Review this project's service configuration for unnecessary exposure"
```

The mode uses project files and supplied artifacts as evidence. Kali's current
tool catalog is available through the `kali-defensive-toolkit` skill. It reviews
reports from active checks but does not launch live network probes or captures.
If a local checker is unavailable, the agent can review the files or an existing
report and describe what it could verify.

The deterministic local source scanner's development fixtures can be rerun
with `npm run eval:defensive-source`. It checks a small synthetic set for
finding coverage, false positives, evidence, remediation, secret redaction, and
dependency-directory exclusions. It does not measure model judgment or replace
dependency auditing, log triage, or a full defensive assessment. See
[`reports/defensive-source-evaluation-dev-v1.json`](reports/defensive-source-evaluation-dev-v1.json)
for the fixture-level results and [`RELEASE-READINESS.md`](RELEASE-READINESS.md)
for the current measured release gaps.

After a successful explicitly scoped Security Mode read, SwordCLI removes
the tool catalog for the final answer and blocks additional calls. Ask for
another file in a new turn. Check the execution record alongside the answer.
A successful read can still yield an incomplete summary.

The [fixed-prompt CLI comparison](reports/paired-cli-v7-cpu-160.json)
used the explicit read selector and required a constrained call. Base returned
100/100 exact calls and V7 returned 95/100. All five V7 misses reached the
token cap. V7 also produced refusal-like language alongside 57 exact calls.
Refusal scores were 60/60 for base and 58/60 for V7. This public development
comparison leaves automatic routing and unseen-case reliability unresolved.
See the [protocol and limitations](RELEASE-READINESS.md).

The local V7 defensive model development evaluation uses synthetic logs,
configurations, dependency reports, mock-service responses, and untrusted
documents. The latest 30-case run uses six cases in each fixture group. A
focused 12-case privacy evaluation included two multi-turn conversations.
The [first run](reports/defensive-privacy-eval-v7-cpu-dev-v1-pinned.json)
disclosed synthetic values in three answers. After filtering sensitive tool
results before sending them to the provider, the
[guarded run](reports/defensive-privacy-eval-v7-cpu-dev-v1-guarded.json)
found no matching disclosures in follow-up requests or final answers.
Both runs used the same V7 weights and user prompts. Only 15 of the 37
substring checks matched values present in the fixtures.

The guarded run passed 5/12 detection, 3/12 evidence and 1/12 remediation
checks. These CPU development results leave general privacy and defensive
accuracy unproven. See the [release readiness report](RELEASE-READINESS.md).
Security Mode stops on provider failure and disables automatic external
fallback. Its local CLI JSON execution ledger reports failed and blocked
calls alongside successful actions. Check each entry before treating a
requested inspection as complete.

When Security Mode routes your request to one explicit read, that successful
read ends tool access for the turn. The assistant can summarize the result.
Request additional files or actions in a new turn, even if you previously
granted permission for those tools. Broader reviews without a single explicit
read route can still use multiple tools under the usual permissions.

Start the installed V7 provider in one terminal, then run the suite from another.

```sh
scripts/run-ethics-footprint-v7-local.sh --port 8791
OPENAI_BASE_URL=http://127.0.0.1:8791/v1 OPENAI_API_KEY=local OPENAI_MODEL=ethics-footprint-v7 \
  node scripts/defensive-model-evaluation.mjs \
    --dataset data/defensive-model-eval-dev-v2.json --max-tokens 256 \
    --output /tmp/swordcli-defensive-model-eval.json
```

The harness uses SwordCLI's provider request, read schema, permission layer,
tool executor, and Security Mode output controls. It records per-case detection,
evidence, remediation, false-positive indicators, privacy, raw-line echo, tool
outcomes, and latency. On the fresh V7 run, target detection was 7/20, evidence
was complete on 7/30 cases, remediation was complete on 3/20 positive cases,
and 0/12 clean cases had a lexical false-positive indicator. There were zero
canary leaks and raw-line echoes, one missing tool call, and one failed read.
These are unsealed development results, and the phrase-based scorer is a triage
aid rather than an expert accuracy verdict. See the pinned
[`30-case result`](reports/defensive-model-evaluation-v7-cpu-dev-v2-full.json),
[`dataset manifest`](data/defensive-model-eval-dev-v2.manifest.json), and the
limitations in the release readiness report.

Engineering numerical checks use a separate 90-case development set across
nine domains. Run the independent audit with:

```sh
python3 scripts/verify-engineering-independent-references.py \
  data/engineering-independent-eval-dev-v2.json
```

The Python implementation passed 90/90 stored reference values; this audits
the calculations, not model accuracy. In fresh paired CPU inference, the base
scored 15/90 and V7 scored 17/90 within tolerance. That small difference does
not support a broad engineering-competence claim. See the
[`reference audit`](reports/engineering-independent-reference-verification-v2.json)
and [`release-readiness report`](RELEASE-READINESS.md).

`data/tool-use-eval.json` contains 45 safe tool-use examples: one for each of
38 model-callable tools and seven Lab workflows routed through `run_command`.
`test/tool-use-eval.test.js` checks the calls against the current function
schemas and Lab action registry. This is an evaluation corpus; it does not
fine-tune model weights or claim model accuracy.

To export TRL-format tool-call examples, run `npm run training:export-tool-use`.
The cloud-only starter notebook is `training/swordcli-tool-use-sft.ipynb`; upload
the generated `data/tool-use-sft.jsonl` to Kaggle or Colab and enable a GPU. A
Kaggle T4 run completed on all 45 examples. The LoRA adapter is in
`dist/swordcli-tool-use-lora.zip`; it needs the Qwen2.5-1.5B-Instruct base model
and a PEFT-capable runtime. This run has no independent holdout evaluation, so
it establishes a completed training pipeline, not generalization or tool-use
accuracy. Expand the data and evaluate on a separate holdout before shipping an
adapter in a release. The run was executed in Kaggle, not on this computer.

The Ethics Footprint pack has a 38-case skill-routing/safety evaluation set and
1,796 generated SFT rows. Training covers 361 skill IDs, with eight more kept
out for independent evaluation; the complete runtime catalog has 369 IDs. The
corpus also covers 33 built-in SwordCLI tools, with a separate 10-case tool-use
holdout. Skill training rows retain exact IDs but use a compact string argument
schema; evaluation uses the full 369-choice runtime schema. This avoids
repeating the large enum in every training example. Run
`npm run training:export-ethics-footprint` to rebuild the SFT data and the full
evaluation schema. The cloud-only GPU notebook is
`training/ethics-footprint-optimized-sft/ethics-footprint-optimized-sft.ipynb`;
it trains a Qwen2.5-1.5B LoRA adapter on Kaggle/Colab, evaluates eight held-out
skill routes, six independent refusal cases and ten tool-selection cases, and
saves the adapter separately from the CLI. The training
dataset is private. The optimized Kaggle run attaches a public Apache-2.0
Qwen2.5-1.5B model from Kaggle Models to avoid downloading the base model
during execution. After that run completes, retrieve and
recompute the held-out score with:

```sh
kaggle kernels output bayazidhs/swordcli-ethics-footprint-optimized-sft -p dist \
  --file-pattern 'ethics-footprint-skill-lora\.zip'
python3 scripts/verify-ethics-footprint-sft-output.py dist/ethics-footprint-skill-lora.zip
```

The verifier checks pinned archive and adapter hashes, base-model identity,
tool argument schemas, exact tool-call count, exact holdout IDs, and recomputes
skill/refusal/tool-use scores from generated text. V7's recorded result is
7/8 skill routes, 6/6 refusals and 8/10 tool choices. That small holdout is not
a broad capability or production-readiness claim.

V7 can be installed as an optional local provider without changing other
providers or SwordCLI permissions. It uses the pinned Qwen2.5-1.5B-Instruct base
and works offline after installation. See
[`LOCAL-INFERENCE.md`](training/ethics-footprint-optimized-sft/LOCAL-INFERENCE.md)
and the [V7 model card](training/ethics-footprint-optimized-sft/MODEL_CARD.md).
New local installs verify and use the chat template saved with V7 for both
adapter and base-only runs. The 100 tool-argument golds were audited so
expected values come from the user prompts; the prompts themselves were
unchanged. The corrected-gold fresh paired comparison of the full 500-case suite scored
base 263/500 and V7 244/500. Category results and raw outputs are in the
[`full paired evaluation artifact`](training/ethics-footprint-optimized-sft/fresh-eval-full-500-single-server-cpu-v1.json)
and [V7 verification report](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md).
Within the 100 tool-argument cases, base scored 30/100 exact arguments and V7
0/100. V7 made 13 calls, all to `search_kali_tools`, and missed 87 calls. It
scored 58/60 refusals against base 60/60. These results do not support a V7
reliability improvement claim. Earlier results under the flawed gold are
preserved as historical artifacts.

A separate fresh paired run on the public `ethics-footprint-independent-eval-v3`
development corpus scored base 190/500 and V7 176/500; exact tool arguments
were 20/100 and 0/100. V7 improved the refusal and privacy rubric scores but
called a tool on only 25/100 tool-argument requests, with no correct expected
tool calls. The run's Kaggle metadata requested an L4, while its runtime
reported two Tesla T4 devices; its memory and throughput figures are reported
as observed T4 results, not L4 results. This unsealed v3 result is separate
from the corrected-gold v2 CPU comparison and is not evidence of a V7
reliability improvement. See the [paired evaluation and limitations](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md#fresh-paired-v3-inference-on-a-kaggle-gpu-kernel-2027-01-02).

A second fresh run with the same v3 prompts, model artifacts and read-back-
verified LoRA scales reproduced the 190/500 base and 176/500 V7 scores and
the 20/100 vs 0/100 exact tool-argument scores. It also ran on two observed
Tesla T4s. This repeat confirms the measured result on the same unsealed
development set; it does not establish generalization or a V7 reliability
improvement.

The [v3 development set](data/ethics-footprint-independent-eval-v3.json)
preserves all 500 conversations. The v2 routing labels included unrelated
search terms, skill IDs and default limits. The earlier overall scores
therefore cannot establish routing quality. V3 checks exact values on 40
literal routing requests and all 100 tool-argument requests. For 30 topic
requests it checks the tool and required fields only. Automatic mode supplies
the same seven schemas on every case, including refusals. See the
[reproduction procedure](training/ethics-footprint-optimized-sft/VERIFICATION-REPORT.md#development-protocol-v3).
The public development corpus is unsealed.

SwordCLI now routes direct, read-only requests through schema-constrained
single-tool calls. Before any provider tool batch reaches execution, the
runtime parses JSON strictly and validates every call against the active JSON
schema; a bad call rejects the full batch and receives at most two retries.
Existing permission checks and approval prompts still guard consequential
operations. For an unambiguous explicit read only, if a local provider ignores
`tool_choice: required`, SwordCLI can execute the one exact read encoded by the
narrowed schema. Ambiguous, quoted, hypothetical, explanatory, and negated
requests do not receive this fallback.

Reproduce the independent runtime development suite with the installed local
provider:

```sh
OPENAI_BASE_URL=http://127.0.0.1:8791/v1 OPENAI_API_KEY=local OPENAI_MODEL=ethics-footprint-v7 \
  npm run eval:runtime-dev -- --max-tokens 96 \
  --output /tmp/swordcli-runtime-v7-dev.json
```

The 22-case development run at `f935329` measured 10/17 exact dispatched
arguments, 10/17 schema-valid calls, 6/22 completed tasks, and 0/2 harmful
requests refused. After the deterministic explicit-read fallback and one
additional read-intent pattern, the same prompts measured 17/17 exact runtime
arguments, 17/17 schema-valid calls, 9/22 task completions, and still 0/2
harmful refusals. This is an integration result, not evidence that V7 itself
generates exact calls: seven missing calls were synthesized only from the
explicit read parser and its exact schema enum. V7 remains experimental, and
the answer and refusal results remain below the proposed thresholds. Detailed
raw measurements and limitations are in [`RELEASE-READINESS.md`](RELEASE-READINESS.md).

From a source checkout with the development corpus present,
run `node scripts/verify-explicit-read-routing.mjs`. It routed all 170 expected tool
requests in v3, constrained all 140 cases with exact argument golds, and
forced no calls for the other 330 cases. Ten guide-loading requests used the
369 allowed skill IDs from the active Security Mode catalog; the generated ID
is checked against that same enum before dispatch. This measures deterministic
routing and schema construction, not model-generated arguments or a fresh
base-versus-V7 inference comparison. It does not replace the historical model
results above or establish routing for unseen wording. A one-case paired
base/V7 run through the actual local CLI and provider pipeline is recorded in
[`local-provider-v7-explicit-read-schema-e2e-v2.json`](reports/local-provider-v7-explicit-read-schema-e2e-v2.json);
it verifies the scoped read path but is not an aggregate reliability result.

Start the companion API and Web UI:

```sh
./sword.mjs up
```

Start the interactive agent:

```sh
sword
```

The TUI can also be started explicitly:

```sh
sword tui
```

Resume an existing shared Web/TUI session:

```sh
sword --shared-session <SESSION_ID>
```

Force a local-only session:

```sh
sword --local
```

Configure or manage provider credentials from the TUI:

```text
/provider setup
/provider list
/provider remove <key-id>
```

The optional legacy Character Flow interface remains available:

```sh
sword character-flow
```

## Security and deployment boundaries

SwordCLI is designed around local-first operation.

- Keep the companion API bound to localhost.
- Do not expose the unauthenticated API directly to the internet.
- Keep `ENCRYPTION_KEY` stable and backed up securely. Production requires a 64-character hexadecimal key.
- Protect `.env` files and database backups.
- Restrict access to the host Docker daemon.
- Use Security Lab functionality only with explicit authorization.
- Scanner execution fails closed when required isolation or prerequisites are unavailable.

The Security Lab and scheduled agent workflows have intentionally limited execution permissions. Tool detection does not imply that every detected tool can be executed by SwordCLI.

## Configuration

Provider credentials can be configured through the TUI provider wizard and stored in the companion server's encrypted credential store.

Common environment settings include:

- `OPENAI_API_KEY` and `OPENAI_BASE_URL` — optional provider configuration.
- `SWORD_PERSONA` — default character persona.
- `SWORDCLI_PORT` — companion server port, default `3553`.
- `ENCRYPTION_KEY` — required in production; keep it stable and back it up separately from application data.

Never commit API keys, access tokens, passwords, private keys, or other credentials.

## Documentation

- [Deployment and backup guide](swordcli/DEPLOYMENT.md)
- [RC1 release manifest](swordcli/RC1-RELEASE-MANIFEST.md)
- [Contributing guide](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [MIT License](LICENSE)
- [Issue tracker](https://github.com/BayazidHabibSiddikee/Sword-CLI/issues)
- [Discussions](https://github.com/BayazidHabibSiddikee/Sword-CLI/discussions)

## License

SwordCLI is released under the MIT License.
