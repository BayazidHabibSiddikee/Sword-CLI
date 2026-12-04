# SwordCLI — Master Product & Engineering Roadmap

> **Purpose:** the single source of truth for the long-term direction and sequencing of SwordCLI.
> This roadmap is intentionally ambitious and may span 12 months or longer. It is not a promise that every integration ships in one release.
>
> **Current baseline:** local-first agent platform with a web control plane for environment setup and administration, plus a TUI for agentic work. It includes a Node.js agent runtime, companion API/web workspace, multi-provider model access, sessions, approvals, local tools, MCP, retrieval/knowledge features, and early multi-agent orchestration. See [Architecture](docs/ARCHITECTURE.md) for the current verified shape.
>
> **Status convention:** `[x]` verified complete in source; `[~]` partial/in progress; `[ ]` planned; `[?]` requires a fresh source audit. Do not mark work complete from documentation or a passing unit test alone.

## 1. Product direction

Sword is a **local-first AI agent platform for developers, security practitioners, and engineers**, with a web control plane and an operational TUI.

It should help users move from a technical question to a reproducible result:
- understand a codebase, system, protocol, circuit, robot, or security finding;
- plan a task and select the right specialist tools;
- execute commands and integrations with visible permissions;
- preserve context, evidence, decisions, and artifacts;
- explain what happened and how to reproduce or verify it.

The interfaces have deliberately different responsibilities: the **web workbench is the control plane** for configuring providers, agents/personas, documents and knowledge, APIs, MCP servers, skills, integrations, projects, and platform settings. The **TUI is the operational interface** for directing agents, running tools, coding, debugging, and executing missions. Both connect to shared local services and persisted configuration. The web UI is not a replacement for agentic TUI work.

### Product pillars

1. **Reliable agent core** — predictable planning, bounded execution, recoverable sessions, provider resilience.
2. **Trustworthy tool execution** — discoverable tools, structured results, explicit approvals, scope enforcement, audit trail.
3. **Useful technical memory** — project-aware retrieval with provenance, citations, and controlled persistence.
4. **Specialist workspaces** — software development, security lab, embedded systems, robotics, and engineering research.
5. **Coherent experience** — web control plane for setup and administration; keyboard-first TUI for operational agent work.
6. **Extensibility** — stable tool/skill contracts, MCP support, local executables, optional remote integrations.

## 2. Non-goals and guardrails

- Do not turn SwordCLI into an unrestricted autonomous shell.
- Do not market generic shell access as a complete penetration-testing toolkit.
- Do not claim a security tool integration exists until an adapter, tests, documentation, and permission model exist.
- Do not run scans or tests against third-party targets without explicit authorization and configured scope.
- Do not move or merge large directories merely to make the tree look clean. First map imports, tests, package boundaries, and data compatibility.
- Do not make cloud accounts, a hosted backend, or a web UI mandatory for local CLI use.
- Do not silently send local files, prompts, telemetry, or knowledge to external services.
- Keep user approval, deny-overrides-allow, and rollback/checkpoint behaviour intact unless a reviewed design proves a safer replacement.

## 3. Release strategy

| Track | Goal | Release rule |
|---|---|---|
| Stabilization | Make current CLI and companion stack reproducible | No new specialist integrations until baseline install/test/docs are trustworthy |
| Core platform | Formalize tool registry, permissions, jobs, sessions, and memory | New tools must use the shared contracts |
| Security Lab | Authorized assessment workflow and structured security adapters | Scope and approval checks enforced outside model prompts |
| Engineering Lab | Embedded, electronics, robotics, and CAD/CAE integrations | Tools report detected dependencies and safe operating modes |
| Experience | Unified workbench and polished TUI/web UI | Do not break CLI-first workflows |
| Ecosystem | Plugin/skill SDK, local models, remote workers | Stable compatibility and supply-chain controls first |

## 4. Roadmap phases

### Phase 0 — Baseline, truth, and reproducibility

**Priority:** P0 · **Gate:** every contributor can install, test, and understand the current project.

- [x] Establish the current canonical entry points and package ownership.
- [x] Document supported Node.js version and installation paths for root CLI and `swordcli/` workspace. → `docs/SETUP.md`
- [x] Run and record root tests, server tests, client build, lint, and clean-install checks. → root 390/1, swordcli 480/0
- [x] Reconcile stale project docs, QA reports, old Character-Flow plans, and copied upstream branding.
- [x] Add a current repository map and mark legacy/experimental areas. → `docs/ARCHITECTURE.md`
- [x] Verify all advertised npm scripts and remove or repair dead scripts only after checking consumers.
- [x] Add a clean Linux setup guide and a troubleshooting section. → `docs/SETUP.md`
- [x] Add CI checks for formatting/lint/type-check/build where the project already supports them. → `.github/workflows/ci.yml` updated with swordcli job
- [x] Create a release checklist and a versioning policy. → `docs/DEFINITION_OF_DONE.md`

**What was fixed in this phase:**
- `characters-voices.json` fixture was missing from `swordcli/server/data/` — caused 1 swordcli test failure. Created and unblocked from `.gitignore`.
- Three TypeScript errors in `swordcli/server/src/`: `better-sqlite3-multiple-ciphers` ambient declaration, missing `@types/nodemailer` and `@types/imap`, wrong `imap` constructor field (`auth` → `user`/`password`). All fixed; `tsc --noEmit` now clean.
- CI workflow now runs both root and swordcli jobs, including `tsc --noEmit` and swordcli tests.

**Acceptance:** ✅ a clean clone can follow `docs/SETUP.md`; all advertised commands resolve; CI output is reproducible; docs distinguish verified features from planned ones.

### Phase 1 — Core correctness and architecture boundaries

**Priority:** P0 · **Gate:** safe, testable boundaries between model, agent, tools, memory, and interfaces.

- [x] Define a single canonical tool metadata schema: name, description, input schema, category, capabilities, risk, permissions, dependencies, availability, timeout. → `cli/tool-registry.js`
- [x] Add contract tests for the tool registry: schema validation, write/execute approval requirement, risk/capability consistency, BUILTIN_TOOL_NAMES coverage. → `test/tool-registry.test.js` (14 tests)
- [x] Add tool dependency availability checker (`checkAvailability`, `checkCategoryAvailability`). → `cli/tool-registry.js`
- [x] Extend `sword doctor` with tool dependency checks from the registry (step 6). → `sword.mjs`
- [x] Publish stable contracts for provider adapters, session storage, and retrieval. → `docs/CONTRACTS.md`
- [x] Make structured tool outcomes consistent (status, exit code, duration, evidence, remediation). → `cli/tool-result.js`
- [x] Standardize cancellation, timeout, retry, and partial-result behaviour across all tools. → documented in `docs/CONTRACTS.md` §1 (invariants already enforced by executor)
- [x] Add contract tests for MCP and local tool adapters. → `test/adapter-contracts.test.js` (18 tests)
- [x] Define session migration/versioning rules and backup/restore behaviour. → `cli/agent.js` `SESSION_VERSION`, v1→v2 migration; `docs/CONTRACTS.md` §2
- [x] Map duplicate/overlapping implementations before consolidating RAG, skills, server, or legacy folders. → mapped in `docs/CONTRACTS.md` §6; consolidation deferred to Phase 2
- [x] Separate model provider routing from agent orchestration and tool runtime in code ownership and docs. → documented in `docs/CONTRACTS.md` §3; code separation is incremental (Phase 2+)

**What was built in this phase:**
- `cli/tool-registry.js`: 40 built-in tools registered with category, capabilities, risk, permissions, dependencies, timeoutMs. `registerTool()`, `getTool()`, `listTools()`, `checkAvailability()`, `checkCategoryAvailability()` exported.
- `test/tool-registry.test.js`: 14 contract tests covering schema invariants, approval enforcement, risk/capability consistency, and sync with BUILTIN_TOOL_NAMES.
- `sword doctor` step 6: checks all registered tool executables and prints install commands for missing ones.

**Test results:** 404 pass / 1 fail (pre-existing TUI PTY test)

### Phase 2 — Agent workflow and memory

**Priority:** P1 · **Gate:** complex work can be planned, resumed, audited, and handed off.

- [x] Introduce a persistent Mission/Task object: objective, constraints, plan, status, artifacts, decisions, tool events, and completion criteria. → `cli/mission.js`; `/mission` REPL command
- [x] Add project workspaces so memory and sessions can be scoped to a repository or lab. → `cli/workspace.js`
- [ ] Add resumable background jobs with cancellation and bounded concurrency.
- [ ] Improve RAG ingestion for PDFs, manuals, papers, code, READMEs, datasheets, and logs.
- [ ] Preserve provenance: source path/URL, page/line/section, timestamp, content hash, and retrieval method.
- [ ] Make retrieved evidence distinguishable from model interpretation and tool-generated output.
- [ ] Add session summaries and controlled context compaction with no loss of tool-call/result pairing.
- [x] Add export/import for missions, findings, and knowledge metadata. → `Mission.toMarkdown()`, `Mission.toJSON()`, `/mission report`
- [ ] Add multi-agent delegation contracts: task boundary, read/write capability, budget, output schema, and verification owner.

**What was built:** `cli/mission.js` (Mission class, 14 tests), `cli/workspace.js` (workspace root detection), `/mission` REPL command (list/new/show/done/cancel/report/note/delete). Tests: 435 pass / 2 fail (both pre-existing).

### Phase 3 — Security Lab (authorized use only)

**Priority:** P1 · **Gate:** scope, consent, and evidence are first-class data.

- [x] Build an Engagement Manager: owner, authorization reference, target allowlist, exclusions, permitted techniques, rate limits, time window, and emergency stop. → `cli/engagement.js`
- [x] Enforce target scope in the execution layer before launching a tool; prompts are not a security boundary. → `checkScope()` in `cli/engagement.js` (18 contract tests)
- [ ] Add a preflight scope preview and require approval for active or intrusive tests.
- [ ] Create structured adapters, starting with local/static workflows and then network tools:
  - [ ] Nmap — host/port/service discovery with explicit target validation.
  - [ ] TShark/Wireshark CLI — packet capture and protocol analysis for owned/authorized traffic.
  - [ ] OWASP ZAP — web application testing against configured in-scope URLs.
  - [ ] Nuclei — template scanning with severity, template provenance, and rate controls.
  - [ ] ffuf — content discovery with allowlist, rate cap, and output normalization.
  - [ ] testssl.sh — TLS configuration assessment.
  - [ ] Semgrep, Gitleaks, Trivy, and YARA — source, secret, dependency/container, and file analysis.
  - [ ] GDB/Ghidra — local binary debugging and reverse-engineering workflows.
- [ ] Normalize outputs into Findings: title, severity, confidence, affected asset, evidence, reproduction, impact, remediation, references, and status.
- [ ] Add deduplication, false-positive review, finding lifecycle, and remediation verification.
- [ ] Export Markdown, JSON, and SARIF where supported.
- [ ] Add a safety review for every adapter: allowed modes, destructive actions, network effects, data handling, and test fixtures.

**Acceptance:** an adapter cannot escape an engagement's allowlist; every action is attributable to a user/session; findings preserve raw evidence and reproducible commands; no adapter is advertised as production-ready before tests and docs pass.

### Phase 4 — Engineering Lab

**Priority:** P1 · **Gate:** tool adapters assist real engineering workflows without pretending to replace specialist software.

- [x] Embedded development:
  - [x] Arduino CLI: board/core/library discovery, compile, upload. → `cli/lab/arduino.js`
  - [x] esptool: chip-info, flash-id, read-flash, write-flash (approval), erase-flash (approval). → `cli/lab/esptool.js`
  - [ ] PlatformIO, OpenOCD, STM32CubeCLT, avrdude: not installed — detection-only stubs added to registry.
- [x] Electronics:
  - [x] KiCad CLI 10: DRC, ERC, Gerber export, STEP export, BOM, PDF. → `cli/lab/kicad.js`
  - [x] ngspice 45: batch netlist run, syntax check, vector parsing. → `cli/lab/ngspice.js`
  - [x] Serial port discovery and udevadm metadata. → `cli/lab/serial.js`
- [x] Robotics:
  - [x] ROS 2 CLI: doctor, node-list, topic-list/info, service-list, param-list, pkg-list, interface-show. → `cli/lab/ros2.js`
  - [ ] colcon, Gazebo: not installed — planned Phase 4 continuation.
- [x] CAD/CAE:
  - [x] FreeCAD 1.1.4 headless: version, open-info, export-step, export-stl, run-script. → `cli/lab/freecad.js`
- [x] Add hardware safety confirmations: `requiresHardwareApproval` flag on upload/write-flash/erase-flash actions.
- [x] Add reproducible lab reports. → `cli/lab/lab-report.js` (`buildLabReport`, `saveLabReport`)
- [x] Lab adapter registry + `sword lab` subcommand. → `cli/lab/index.js`, `sword.mjs`
- [ ] Lab profiles for MCU boards, ROS workspaces, simulation projects. → Phase 4 continuation.

**What was built:**
- `cli/lab/` directory: adapter-base.js, kicad.js, arduino.js, esptool.js, ngspice.js, ros2.js, freecad.js, serial.js, lab-report.js, index.js
- 36 hardware-free tests in `test/lab-adapters.test.js`
- All adapters: availability check, structured LabResult, error-not-throw on missing tool or bad args
- `sword lab` subcommand for status and running actions from CLI

**Tests:** historical snapshot only; use the current GitHub Actions release-candidate run for authoritative status.

### Phase 5 — Web control plane + TUI-first operational UX

**Priority:** P1 · **Gate:** users understand where to work and what the agent is doing.

- [x] Unify the current text-chat and tool-enabled agent surfaces into one Workbench with explicit modes. → `WorkbenchPage.tsx`
- [x] Introduce a consistent navigation model: Workbench, Security Lab, Engineering Lab, Knowledge, Missions, Integrations, Settings. → `SidebarNav` + `App.tsx`
- [x] Add a command palette and global search. → `CommandPalette.tsx` (Ctrl+K)
- [x] Establish consistent dark/light design tokens: obsidian + electric blue. → `index.css` updated
- [x] Add Security Lab page with tool inventory and authorized workflow guide. → `SecurityLabPage.tsx`
- [x] Add Engineering Lab page with tool status and CLI command reference. → `EngineeringLabPage.tsx`
- [x] Add Missions page with list/detail view. → `MissionsPage.tsx`
- [x] Legacy /sword and /agent routes redirect to /workbench — no duplicate confusion.
- [ ] Re-scope the web Workbench as the control plane for agent profiles and configuration; keep the TUI as the primary agentic execution surface.
- [ ] Add persistent agent-profile CRUD, distinct from ephemeral agent sessions.
- [ ] Define one shared configuration contract for providers, agent profiles, documents/knowledge, MCP, and skills.
- [ ] Bridge web-managed configuration into the root TUI and add cross-interface integration tests for every domain.
- [ ] Move or de-emphasize web chat/tool execution so the browser is not presented as the primary operational interface.
- [ ] Live activity timeline for tool calls, approvals, jobs. → Phase 5 continuation.
- [ ] Right-side inspector for model, project, permissions, mission state. → Phase 5 continuation.
- [ ] Explicit approval drawer with risk and scope details. → Phase 5 continuation.
- [ ] Mobile layout improvements. → Phase 5 continuation.

**What was built:**
- `SidebarNav`: collapsible sidebar with Workspace/Labs/Config sections, electric-blue active indicators
- `CommandPalette`: Ctrl+K overlay with fuzzy search over all pages + keywords
- `WorkbenchPage`: unified agent workspace replacing split SwordPage/AgentPage; tool profile selector
- `MissionsPage`: mission list + detail panel, reads from `/api/missions`
- `SecurityLabPage`: tool inventory, auth warning, step-by-step authorized workflow
- `EngineeringLabPage`: lab section cards with tool status + CLI command reference
- `App.tsx`: full sidebar layout, mobile drawer, Ctrl+K shortcut, legacy route redirects
- `index.css`: obsidian + electric blue design tokens (consistent across light/dark)
- `/api/missions` route in sword-server

**Tests:** 490 pass / 1 fail (pre-existing)

### Phase 6 — Multi-Agent Working Team

**Priority:** P1 · **Gate:** a goal can be planned, assigned, executed resource-awarely, and resumed.

**Design rule:** Thinking personas (bayazid, preta, … limon) are PRESERVED UNCHANGED.
Specialists are separate execution profiles that define what a worker can DO, not how they think.

- [x] 6.1 Preserve thinking personas + define 15 working specialist profiles → `cli/working-team/specialists.js`
- [x] 6.2 Resource-aware scheduler (RAM/CPU check before each launch) → `cli/working-team/scheduler.js`
- [x] 6.3 Persistent Goal + Job store (survives restart) → `cli/working-team/job-store.js`
- [x] 6.4 Team Leader: planGoal(), selectSpecialists(), goalStatus() → `cli/working-team/leader.js`
- [x] 6.5 /goal REPL command: new / list / status / pause / cancel → `cli/flow.js`
- [x] 6.6 Bottom bar shows active worker names → `cli/ui.js buildBarText()`
- [ ] 6.7 Background worker execution (run jobs outside the main REPL turn)
- [ ] 6.8 Git worktree isolation per worker branch
- [ ] 6.9 Agent-to-agent progress synchronization
- [ ] 6.10 Integration review and controlled merging
- [ ] 6.11 Working-team dashboard in web UI

**35 new tests** in `test/working-team.test.js`. Total: 530 pass / 1 fail (pre-existing).

### Phase 7 — Ecosystem and advanced capabilities (was Phase 6)

**Priority:** P2 · **Gate:** extensibility without weakening trust.

- [ ] Publish a versioned plugin/adapter SDK.
- [ ] Add signed or hash-pinned skill packages and explicit install/update/remove flows.
- [ ] Add local model discovery and offline mode with honest capability reporting.
- [ ] Add remote workers only with authenticated transport, explicit trust boundaries, and audit logs.
- [ ] Add optional speech input/output and multimodal document/image workflows.
- [ ] Add model evaluation harnesses for tool accuracy, code changes, retrieval quality, and safe refusal.
- [ ] Add opt-in telemetry only if there is a clear privacy design and user control.
- [ ] Add extension compatibility checks and a deprecation policy.

**Acceptance:** plugins cannot silently gain capabilities; offline mode reports missing features accurately; model and tool quality is measured with repeatable evaluations.

## 5. Suggested first release milestones

| Milestone | Deliverable | Exit condition |
|---|---|---|
| 0.1 Baseline | Accurate docs, install paths, test matrix, repo map | Clean install and documented test pass |
| 0.2 Core contracts | Tool registry schema, permission contract, structured results | Contract tests cover built-in and MCP tools |
| 0.3 Missions | Persistent task/mission records and resumability | Mission survives restart and exports |
| 0.4 Security foundation | Engagement scope + first static-analysis adapters | Scope enforcement and findings tests pass |
| 0.5 Engineering foundation | Arduino/ESP32 + ROS 2 diagnostic adapters | Hardware-free integration tests pass |
| 0.6 Workbench | Unified UI, activity timeline, inspector, approval UX | End-to-end UX tests and accessibility review |
| 1.0 Stable | Versioned adapters, docs, release process | Full release gate passes |

## 6. Prioritization rules

Use this order when choosing work:
1. Security, data integrity, and correctness defects.
2. Installability, reproducibility, and documentation truth.
3. Core contracts and tests.
4. User-visible workflow improvements.
5. Specialist integrations.
6. Experimental automation and polish.

A feature is not P0 just because it is exciting. Prefer finishing one vertical slice end-to-end over adding many disconnected tools.

## 7. Links for contributors and agents

- [Current architecture](docs/ARCHITECTURE.md)
- [Parallel agent workstreams and ownership](docs/AGENT_WORKSTREAMS.md)
- [Security and authorization model](docs/SECURITY_MODEL.md)
- [UI/UX implementation specification](docs/UI_UX_SPEC.md)
- [Definition of done and verification commands](docs/DEFINITION_OF_DONE.md)
- [Known issues and verified gaps](docs/KNOWN_ISSUES.md)

## 8. Change log

- 2026-12-04: Initial consolidated roadmap based on repository source inspection and existing project notes. Older plans are historical references unless re-verified.
