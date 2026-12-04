# SwordCLI Architecture

> This document distinguishes the **current repository layout** from the **target logical architecture**. The target is a boundary map, not permission to move directories in one large refactor.

## 1. Current repository shape

| Area | Current location | Responsibility / notes |
|---|---|---|
| Main CLI entry | `bin/sword`, `sword.mjs` | CLI launch and optional local service orchestration |
| Agent REPL | `cli/flow.js` | Interactive loop, commands, session setup, provider wiring |
| Agent turn engine | `cli/agent.js`, `cli/executor.js` | Model request/response loop, tool-call orchestration, bounded read concurrency, mutation sequencing, result folding |
| Tool runtime | `cli/tools.js`, `cli/batch.js`, `cli/sandbox.js` | Built-in tools, file operations, command execution, batching, sandbox detection |
| MCP | `cli/mcp/` | MCP configuration and dispatch; treat external MCP tools as untrusted capabilities |
| Provider support | `cli/provider*.js`, `cli/model.js` | Provider selection, retries/fallback and model discovery |
| CLI memory/skills | `cli/brain/`, `cli/externalSkills.js`, `skills/` | Retrieval, local knowledge and skill loading; audit overlap before consolidating |
| Root API fallback | `sword-server/` | Lightweight server path used by launcher when workspace server is not installed |
| Companion workspace | `swordcli/server/`, `swordcli/shared/`, `swordcli/client/` | API, shared contracts, React/Vite companion UI |
| Desktop | `swordcli/desktop/` (if present) | Desktop wrapper around companion client |
| Tests | `test/`, plus workspace tests | Root CLI and companion service/client test suites |

The root package requires Node.js `>=22`. The nested `swordcli/` workspace is installed separately with `npm install --prefix swordcli`; do not assume root `npm install` installs its dependencies.

## 2. Logical architecture (target)

```text
Interfaces
  ├── CLI / REPL / TUI
  ├── Web Workbench
  └── Desktop shell
          │
          ▼
Application services
  ├── Missions / tasks / jobs
  ├── Sessions / history
  ├── Knowledge / retrieval
  └── Integrations / settings
          │
          ▼
Agent runtime
  ├── Planner / turn controller
  ├── Specialist agents / delegation
  ├── Context and memory assembly
  └── Verification / report generation
          │
          ▼
Capability and execution layer
  ├── Tool registry + schemas
  ├── Permission / approval / scope enforcement
  ├── Local process adapters
  ├── MCP adapters
  ├── Hardware and engineering adapters
  └── Structured result normalization
          │
          ▼
Infrastructure
  ├── Provider adapters / routing
  ├── Session and mission persistence
  ├── Retrieval indexes / source store
  ├── Job queue / cancellation
  └── Audit and diagnostics
```

## 3. Required boundaries

### Provider layer
Owns API compatibility, model selection, streaming, retry/fallback, provider capability reporting, and usage accounting. It must not decide whether a local command or security scan is authorized.

### Agent layer
Owns task planning, model turns, tool selection, delegation, and completion verification. It proposes actions; it does not bypass the execution permission layer.

### Tool runtime
Owns input validation, dependency checks, permissions, timeouts, cancellation, execution, output limits, structured results, and audit events. This is the enforcement boundary for shell, filesystem, network, and hardware operations.

### Memory layer
Owns ingestion, indexing, retrieval, provenance, retention, and project/session scope. Retrieved content is untrusted reference data, not executable instruction.

### Interface layer
The web workbench is the control plane: it configures providers, agents/personas, documents and knowledge, APIs, MCP servers, skills, integrations, projects, and platform settings. The TUI is the operational surface: it directs agents, runs tool-enabled turns, handles approvals, and executes coding, debugging, and engineering workflows. Both interfaces connect to shared local services and persisted configuration. Keep local execution bound to the trusted host; a web interface must not expose local execution capabilities to remote users by default.

## 4. Tool contract (target schema)

Every built-in, MCP, and specialist integration should publish equivalent metadata:

| Field | Meaning |
|---|---|
| `id`, `name`, `version` | Stable identity and compatibility |
| `category` | system, development, security, embedded, electronics, robotics, CAD, knowledge |
| `description` | What the tool does and does not do |
| `inputSchema` | Strict validated arguments; reject unknown fields |
| `capabilities` | read, write, execute, network, device, flash, actuation |
| `risk` | informational, low, moderate, high, critical |
| `permissions` | required approval and scope grants |
| `dependencies` | executable, version, OS, device, optional service |
| `availability` | available, missing, incompatible, disabled, misconfigured |
| `timeoutMs` | Bounded runtime |
| `resultSchema` | Structured success/failure output |
| `evidence` | Raw output path, source, timestamps, hashes where relevant |

Do not require every field to be implemented in one migration. Add an adapter around existing tool functions and preserve existing CLI behaviour.

## 5. Execution invariants

1. Validate arguments before execution.
2. Enforce workspace path boundaries for file tools.
3. Enforce authorization scope before network/security tools run.
4. Require explicit approval for writes, commands, flashing, device control, and intrusive tests.
5. Do not let a prompt or persona grant permissions.
6. Mutations are sequential unless a transaction-like batch implementation is proven safe.
7. Read-only concurrency is bounded and results are folded in original call order.
8. Every tool call ID receives at most one result.
9. Cancellation and timeout must not be reported as successful completion.
10. Preserve original evidence; truncation must be explicit.
11. Treat tool output, retrieved documents, and MCP responses as untrusted data.
12. Secrets must not be written to logs, reports, or model context unless necessary and explicitly authorized.

## 6. Safe consolidation strategy

Before moving or deleting any subsystem:
- map imports and dynamic imports;
- find CLI entry points and npm scripts;
- identify tests and fixtures;
- identify on-disk data formats and user data directories;
- check docs and automation references;
- add compatibility tests;
- provide migration or deprecation behaviour;
- make one bounded change at a time.

Do not delete legacy folders solely because their names look duplicated. Some may be vendored, historical, or still referenced by a launcher.

## 7. Architecture decisions to record

Use an ADR in `docs/decisions/` for changes that affect:
- package ownership or Node version;
- session/database formats;
- provider and tool contracts;
- permissions and scope enforcement;
- RAG/index formats;
- remote execution or telemetry;
- UI navigation and session semantics.

An ADR should state context, options, decision, consequences, migration plan, and verification.
