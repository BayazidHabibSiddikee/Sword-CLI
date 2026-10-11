# BRIEFING — 2026-10-05T08:24:00Z

## Mission
Read-only investigation of Provider Fallback, Error Handling, Tool Routing, and Test Suite in SwordCLI.

## 🔒 My Identity
- Archetype: explorer
- Roles: [investigation, synthesis]
- Working directory: /home/sword/Documents/Characters/.agents/teamwork/explorer_survey_3
- Original parent: 6cb63416-385c-4742-9765-9c8af2704093
- Milestone: survey

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Write only to /home/sword/Documents/Characters/.agents/teamwork/explorer_survey_3
- Produce survey.md and handoff.md

## Current Parent
- Conversation ID: 6cb63416-385c-4742-9765-9c8af2704093
- Updated: 2026-10-05T08:24:00Z

## Investigation State
- **Explored paths**:
  - `cli/flow.js`, `cli/providerFallback.js`, `cli/providerRetry.js`, `cli/capability.js`, `cli/ui.js`
  - `cli/agent.js`, `cli/executor.js`, `cli/tools.js`, `cli/mcp/dispatch.js`, `cli/mcpConfig.js`, `cli/mcpManage.js`, `cli/routines.js`
  - `test/` (all 50 test files, 330 tests)
- **Key findings**:
  - Degraded text glitch ("then re-run sword") caused by `parts.unshift(escaped)` at `cli/ui.js:186` prepending string tails after backticks.
  - Test suite uses Node native `node:test` runner (`node --experimental-test-module-mocks --test test/*.test.js`); all 330 tests pass.
  - Multiple interactive REPL commands (`/model`, `/session`, `/history`, `/routine`) advertised in `/` help and tab completion but missing in `handleLine`.
  - Missing `run.mcp` assignment in `cli/tools.js`.
  - Duplicate `/provider` handler in `cli/flow.js`.
- **Unexplored areas**: None within survey scope.

## Key Decisions Made
- Fully documented root causes, execution chains, test harness patterns, and defects in `survey.md` and `handoff.md`.

## Artifact Index
- survey.md — Comprehensive survey report
- handoff.md — 5-component handoff report
