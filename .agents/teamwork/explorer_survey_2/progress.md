# Progress — explorer_survey_2

Last visited: 2026-10-05T08:24:00Z

## Current Status
- Completed in-depth investigation of:
  1. Interactive slash commands (`handleLine`, duplicate `/provider`, missing advertised commands `/session`, `/history`, `/brain`, `/model`, `/character`, `/team list`, `/team add`, `/team remove`).
  2. Tab-completion logic (`completer`, `buildCompletions`, undeclared `listModels` ReferenceError, empty `chars` array, missing file path completion, whitespace/case edge cases).
  3. Degraded-provider text glitch in `markdownLite` (`parts.unshift(escaped)` leading to garbled text "then re-run sword" at beginning).
  4. Session handling and persistence (`loadSession`, `saveSession`, 1MB cap crash, lack of try/catch at startup, `flag: 'wx'` atomic write collision, corrupt session handling, `archivedCount` loss on resume).
  5. REPL UI / TUI rendering & signal handling (`ctrlCArmed` latching without expiry, `createRequire` crash in `langgraph-agent.js` affecting `tui.js`, `require` crash in `tui.js:401`, readline question lifecycle).
- Writing deliverables: `survey.md`, `handoff.md`, and updating `BRIEFING.md`.
