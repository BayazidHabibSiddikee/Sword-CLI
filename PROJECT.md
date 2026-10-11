# Project: SwordCLI Adversarial QA, Defect Remediation & Regression Testing

## Architecture
SwordCLI / character-flow is a Node.js (ESM) CLI agent and TUI application with local/cloud LLM providers, tool execution pipelines, session persistence, and multi-agent coordination.
- **CLI Entry Points**: `sword.mjs` (orchestrator wrapper), `cli/flow.js` (primary interactive REPL & single-turn runner), `cli/tui.js` (alternate TUI).
- **Core Modules**:
  - `cli/ui.js`: Markdown formatting, terminal colors, banner rendering, stream animations.
  - `cli/flow.js`: REPL readline loop, slash command parsing (`handleLine`), tab-completion (`setupCompletion`), session lifecycle.
  - `cli/providerFallback.js` & `cli/providerRetry.js`: Provider health monitoring, retry loops, fallback cascades.
  - `cli/session.js`: Session creation, disk serialization (`~/.sword/sessions`), token tracking.
  - `cli/tools.js` & `cli/agent.js`: Tool definitions, MCP tool execution, approval gates, git snapshot undo checkpoints.
- **Test Infrastructure**: Node.js test runner (`node --experimental-test-module-mocks --test test/*.test.js`), 330 existing tests.

## Code Layout
- `cli/flow.js`: Primary CLI & interactive REPL implementation.
- `cli/ui.js` & `character-flow/cli/ui.js`: Terminal rendering & formatting.
- `cli/providerFallback.js`: Fallback notifications and provider cascade.
- `cli/session.js`: Session storage and serialization.
- `cli/tools.js`: Tool registry and routing.
- `cli/tui.js` & `cli/langgraph-agent.js`: TUI entry and agent graph.
- `sword.mjs`: Top-level CLI launcher & server coordinator.
- `test/`: Automated test suite (`test/*.test.js`).
- `QA_REPORT.md`: Comprehensive QA report detailing all tested scenarios and bugs found.

## Feature Inventory
| # | Feature / Defect | Description | Milestone | Source |
|---|------------------|-------------|-----------|--------|
| 1 | Degraded-Provider Garbled Text Glitch | Fix `parts.unshift(escaped)` in `markdownLite` in `cli/ui.js` and `character-flow/cli/ui.js` | M2 | Survey 1, 2, 3 |
| 2 | `/provider remove` argument bug | Pass `parts[2]` instead of `parts[1]` to `removeProvider` in `cli/flow.js:867` | M3 | Survey 1, 2 |
| 3 | Duplicate dead code in `cli/flow.js` | Remove duplicate `/provider` command block in `flow.js:924-959` | M3 | Survey 1, 2 |
| 4 | REPL Slash Commands Parity | Implement missing execution handlers for `/session`, `/history`, `/brain`, `/model`, `/character`, `/team`, `/routine` in `cli/flow.js` | M3 | Survey 1, 2, 3 |
| 5 | Tab-Completion `listModels` ReferenceError | Import `listModels` in `flow.js` and fix character list dynamic resolution | M4 | Survey 2 |
| 6 | Session Boot Crash Resilience | Wrap `loadSession` in try/catch in `flow.js` to prevent crashes on invalid/corrupt session files | M4 | Survey 2 |
| 7 | CLI `--version` / `-v` & `--help` Interception | Add `--version`/`-v` flag support to `flow.js` and early help interception in `sword.mjs` | M4 | Survey 1 |
| 8 | MCP Tool Routing in `createTools` | Ensure `run.mcp` is properly routed and registered in `cli/tools.js` / `cli/agent.js` | M5 | Survey 3 |
| 9 | TUI Boot Compatibility | Fix `createRequire` and CJS `require` in `cli/langgraph-agent.js` and `cli/tui.js` | M5 | Survey 2 |
| 10| Comprehensive Adversarial QA Report | Document all CLI flags, REPL commands, fallback, session, and subcommands in `QA_REPORT.md` | M1 | Request R1 |
| 11| Regression Test Suite Expansion | Add automated regression tests for every fix, ensuring 100% test pass (330+ tests) | M2-M6 | Request R3 |
| 12| Granular Git Commits and Pushes | Commit and push each fix individually with descriptive commit messages | M2-M5 | Request R4 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Comprehensive Adversarial QA Pass | Execute adversarial test scenarios across all CLI surfaces and generate QA_REPORT.md | None | DONE |
| M2 | Degraded-Provider Text Glitch Fix | Fix `cli/ui.js` `parts.unshift` bug, add regression test, commit & push | M1 | DONE |
| M3 | REPL Slash Commands & Provider Fixes | Implement missing slash commands, fix `/provider remove`, clean dead code, add regression tests, commit & push | M2 | DONE |
| M4 | Tab-Completion, Session Robustness & Flags | Fix `listModels` completion, session boot try/catch, `-v`/`--version`, early help, add regression tests, commit & push | M3 | DONE |
| M5 | Tool Routing MCP & TUI Compatibility | Fix MCP tool routing, TUI CJS/ESM compatibility, add regression tests, commit & push | M4 | DONE |
| M6 | Final Verification & Full Test Pass | Run full `npm test` (all 330+ tests + new tests), verify git push status, forensic audit | M5 | DONE |

## Interface Contracts
### `cli/ui.js:markdownLite(text, inlineOnly)`
- Input: string `text`, boolean `inlineOnly`.
- Output: ANSI-formatted string preserving exact sequential order of text before, within, and after inline code blocks (`parts.push(...)`).

### `cli/flow.js:handleLine(line)`
- Handled Commands:
  - `/session`: Display active session ID, token usage, turn count, list existing sessions.
  - `/history`: Display recent turns from session history.
  - `/brain`: Display context/memory status.
  - `/model <name>`: Switch active model or display current model if no arg.
  - `/character <name>`: Switch active character persona or display available characters.
  - `/team [list|add|remove]`: Manage team configuration.
  - `/provider remove <id>`: Calls `removeProvider(parts[2])`.
- Error behavior: Unrecognized commands give helpful suggestion without suggesting self when exact command exists.
