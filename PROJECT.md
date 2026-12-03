# SwordCLI — Project Charter and Current Repository Map

> This file replaces the older Character-Flow QA task list as the project overview. Historical QA reports remain useful as investigation material, but their defect statuses and test counts must be re-verified before use.

## Product

SwordCLI is a local-first, CLI-first AI workbench for software development, technical research, authorized security workflows, and engineering workflows. The CLI is the primary interface; the companion API/web workspace provides session, configuration, knowledge, and agent views.

The product direction and phased priorities live in [plan.md](plan.md).

## Current source map

- `bin/sword`, `sword.mjs`: launchers and local stack orchestration.
- `cli/flow.js`: primary interactive CLI/REPL.
- `cli/agent.js`, `cli/executor.js`: model-turn orchestration, tool execution scheduling, loop handling, and ordered tool-result folding.
- `cli/tools.js`, `cli/batch.js`, `cli/sandbox.js`: built-in tool runtime, file changes, command execution, batching, and sandbox support.
- `cli/mcp/`: MCP configuration and dispatch.
- `cli/provider*.js`, `cli/model.js`: provider routing, retries/fallback, and model discovery.
- `cli/brain/`, `cli/externalSkills.js`, `skills/`: knowledge, retrieval, and skill support; overlap should be mapped before consolidation.
- `sword-server/`: lightweight local server fallback.
- `swordcli/server/`, `swordcli/shared/`, `swordcli/client/`: companion API, shared contracts, and React/Vite UI.
- `test/`: root CLI regression tests; the companion workspace has its own test/build scripts.

## Current verified capabilities

The source includes multi-provider request handling, streaming, persistent CLI sessions, built-in file and command tools, approval flows, bounded read-only execution, sequential mutation handling, MCP dispatch, provider retry/fallback modules, and knowledge/skill-related modules.

This is a source inventory, not a claim that every integration is production-ready. Specialist security and engineering tools need dedicated adapters, dependency checks, permissions, structured outputs, tests, and documentation before they can be advertised as first-party integrations.

## Key contributor documents

- [Master roadmap](plan.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Parallel agent workstreams](docs/AGENT_WORKSTREAMS.md)
- [Security model](docs/SECURITY_MODEL.md)
- [UI/UX specification](docs/UI_UX_SPEC.md)
- [Definition of done](docs/DEFINITION_OF_DONE.md)
- [Known issues](docs/KNOWN_ISSUES.md)

## Runtime and install notes

The root package declares Node.js `>=22`. Install root CLI dependencies with `npm install`. The companion workspace is separate and must be installed with `npm install --prefix swordcli` before running its server/client stack.

## Verification policy

Do not copy old test counts into current documentation. Run the relevant commands in [Definition of done](docs/DEFINITION_OF_DONE.md) and record exact output. No test suite was run as part of the documentation-only baseline update.
