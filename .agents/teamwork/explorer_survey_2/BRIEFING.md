# BRIEFING — 2026-10-05T08:24:20Z

## Mission
Comprehensive read-only survey of SwordCLI's interactive REPL and Session Handling surface.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, surveyor
- Working directory: /home/sword/Documents/Characters/.agents/teamwork/explorer_survey_2
- Original parent: 6cb63416-385c-4742-9765-9c8af2704093
- Milestone: Survey Phase - REPL and Session Handling Investigation

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Output only to /home/sword/Documents/Characters/.agents/teamwork/explorer_survey_2/
- Follow 5-component handoff protocol in handoff.md

## Current Parent
- Conversation ID: 6cb63416-385c-4742-9765-9c8af2704093
- Updated: 2026-10-05T08:24:20Z

## Investigation State
- **Explored paths**:
  - `cli/flow.js` (lines 1-1115): interactive REPL loop, handleLine, makeInterface, completer, session lifecycle, provider retry, fallback logic.
  - `cli/ui.js`: `markdownLite`, `closestCommand`, `KNOWN_COMMANDS`, `banner`, `statusLine`, `thinkingIndicator`.
  - `cli/agent.js`: `loadSession`, `saveSession`, `sessionPath`, `runTurn`.
  - `cli/providerFallback.js`: `attemptFallback`, `fallbackNotice`, degraded messages.
  - `cli/shared.js`: `createSharedClient`, session routes, revision conflict handling.
  - `cli/sessionDiff.js`: git tree diffing against session baseline.
  - `cli/historyArchive.js`: `archiveMessages`, placeholder stub, retention threshold.
  - `cli/providers.js`: `addProvider`, `removeProvider`, `listProviders`.
  - `cli/routines.js`: routine storage, schedules, headless runner.
  - `cli/team.js`: multi-round voting aggregation, consensus calculation.
  - `cli/tui.js` & `cli/langgraph-agent.js`: TUI implementation, crash on load due to `createRequire`, `require()` in ESM.
  - `test/`: `ui.test.js`, `flow-cli.test.js`, `tui-persistence.test.js`, `session-diff.test.js`, test suite baseline (330 tests pass).
- **Key findings**:
  1. Root cause of degraded-provider "then re-run sword" text glitch: `parts.unshift(escaped)` in `cli/ui.js:186` unshifts the trailing remainder to the front of the string.
  2. Slash command gap: `/session`, `/history`, `/brain`, `/model`, `/character`, `/team list`, `/team add`, `/team remove` are advertised in `/` and autocompleted by tab-completion, but omitted in `handleLine` in `cli/flow.js`, triggering `Did you mean /<cmd>?`.
  3. Duplicate `/provider` handler in `cli/flow.js:924` (dead code) and argument parsing bug in `/provider remove` (`parts[1]` instead of `parts[2]`).
  4. Tab-completion ReferenceError on undeclared `listModels`, empty `chars = []` stub, duplicate commands in array, and complete lack of file path tab completion.
  5. Session persistence risks: double-read at startup, startup crash on corrupt session or >1MB file without try/catch, `flag: 'wx'` EEXIST race condition in `saveSession`, and lost `archivedCount` across session resumes.
  6. Startup crash in `cli/langgraph-agent.js:18` (`createRequire is not defined`) breaking `cli/tui.js`, plus ESM `require()` call in `cli/tui.js:401`.
  7. Infinite latching of `ctrlCArmed` across long idle delays without expiration timer.
- **Unexplored areas**: None within the assigned survey scope.

## Key Decisions Made
- Forensic code inspection and empirical validation with Node.js subcommands confirm all findings with exact lines and reproducibility proofs.

## Artifact Index
- DISPATCH.md — Incoming message record
- BRIEFING.md — Situational awareness and state
- progress.md — Liveness heartbeat and progress
- survey.md — Comprehensive survey report
- handoff.md — 5-component handoff report
