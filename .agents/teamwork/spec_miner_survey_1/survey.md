# SwordCLI / character-flow CLI Surface & Specification Survey

**Date**: 2026-10-05  
**Author**: `spec_miner_survey_1`  
**Target Codebase**: `/home/sword/Documents/Characters`  

---

## 1. Executive Summary

SwordCLI (`character-flow`) is a hybrid local coding assistant consisting of:
1. **The Entry Points & Launchers**: `bin/sword` and `sword.mjs` (which orchestrate background daemons, local LLM proxies, and TUI/agent execution).
2. **The Core Agent CLI**: `cli/flow.js`, handling interactive REPL turns, tool approvals, session persistence, RAG memory retrieval, and headless one-shot runs (`--json`).
3. **Subcommand Managers**: `cli/mcpManage.js` (stdio/http MCP server management) and `cli/routines.js` (standing task scheduling and execution).
4. **Local Proxy Stack**: `swordcli/server` (port 3001) or `sword-server` (port 3101), plus client web UI (port 3002).

This survey documents every CLI flag, option, parser, subcommand, and execution path, along with a comprehensive inventory of defects, quirks, and edge cases discovered during adversarial code and runtime analysis.

---

## 2. CLI Entry Points & Execution Paths

### 2.1 `bin/sword`
- **Location**: `bin/sword`
- **Role**: Lightweight user-facing wrapper. Resolves repository root directory and spawns `sword.mjs` with `process.argv.slice(2)` and `stdio: 'inherit'`.

### 2.2 `sword.mjs`
- **Location**: `sword.mjs`
- **Role**: Stack manager and orchestrator. Inspects `process.argv[2]`:
  - `mcp`: Direct delegation to `cli/mcpManage.js:runMcpCommand()` (no background services started).
  - `routine`: Direct delegation to `cli/routines.js:runRoutineCommand()` (no background services started).
  - `up`: Starts Ollama, swordcli API (:3001), sword-server (:3101), registers providers, starts Web UI (:3002).
  - `down`: Stops all background services using PID files in `.sword/`.
  - `status`: Probes ports, health endpoints, and PID liveness.
  - `logs`: Dumps the tail (last 2000 bytes) of service log files.
  - `backend`: Starts `sword-server` (:3101) only.
  - `api`: Starts `swordcli API` (:3001) only.
  - `web`: Starts Vite client (:3002) only.
  - `doctor`: Performs preflight diagnostic checks across endpoints, tokens, and model availability.
  - `agent-sessions`, `agent-tools`, `agent-models`: HTTP proxies to `sword-server` (:3101).
  - `agent-new <workdir> [title]`: POSTs new session to `sword-server` (:3101).
  - `models`: Queries `GET /v1/models` on `sword-server` and prints formatted model list.
  - `agent [agent args...]`: Starts backend services and spawns `cli/flow.js` with remaining arguments.
  - Default (no subcommand or arbitrary flags): Starts all background services, then spawns `cli/flow.js` with `process.argv.slice(2)`.

### 2.3 `cli/flow.js`
- **Location**: `cli/flow.js`
- **Role**: The core agent CLI.
- **Dispatch Order**:
  1. Subcommand intercepts:
     - `argv[0] === 'doctor'`: Spawns `sword.mjs doctor`.
     - `argv[0] === 'mcp'`: Invokes `runMcpCommand(argv)`.
     - `argv[0] === 'routine'`: Invokes `runRoutineCommand(argv)`.
  2. Flag parsing via Node.js `parseArgs` (`node:util`).
  3. Session & provider configuration (`configureSwordBackend`, `createSharedClient`, `resolveModel`).
  4. Execution branch:
     - If `--prompt` is passed: One-shot headless turn executed; outputs text or JSON.
     - Else: Enters interactive REPL (`repl()`).

---

## 3. CLI Flags and Options (`cli/flow.js`)

Parsed with `parseArgs` using strict options:

| Flag | Short | Type | Default | Validation & Rules |
|------|-------|------|---------|---------------------|
| `--prompt` | `-p` | `string` | `undefined` | Required for non-interactive execution (`!isTTY`). Must not be empty or whitespace-only (`!values.prompt.trim()`). |
| `--cwd` | — | `string` | `process.cwd()` | Resolved via `realpath()`. Must be an existing directory (`stat(cwd).isDirectory()`). |
| `--model` | — | `string` | `undefined` | Overrides model. Priority: `--model` > `SWORD_MODEL` env > strongest backend model advertised in `/v1/models` > `auto`. Also checks custom providers registered in `.flow/providers.json`. |
| `--session` | — | `string` | `undefined` | Persists conversation in `PROJECT/.flow/<NAME>.json`. Mutually exclusive with `--shared`. |
| `--mode` | — | `string` | `'coding'` | Allowed values: `'coding'`, `'marketing-video'`. Any other value throws `Unknown mode: <mode>`. |
| `--persona` | — | `string` | `undefined` | Character persona. Supported: `izuku` (`KNOWN_PERSONAS = ['izuku']`). Unrecognized values emit warning and fall back to neutral default. Can also be set via `SWORD_PERSONA` env. |
| `--json` | — | `boolean` | `false` | Emits single-line JSON response. Requires `--prompt`. Formats: `{ response, toolsUsed, toolsRan }` or `{ response, degraded, toolsUsed, sessionSaved, retryAttempts, capability_lost }`. |
| `--help` | `-h` | `boolean` | `false` | Prints `HELP` banner and exits 0 immediately. |
| `--shared` | — | `boolean` | `false` | Connects/creates backend session via local API. Mutually exclusive with `--local`. Mutually exclusive with `--session`. |
| `--local` | — | `boolean` | `false` | Disables remote backend session sharing. Mutually exclusive with `--shared`, `--shared-session`, `--import-session`. |
| `--shared-session` | — | `string` | `undefined` | Resumes an existing backend session by ID. Workspace path must match current `--cwd`. Mutually exclusive with `--local`. |
| `--import-session` | — | `string` | `undefined` | Imports an existing local named session to the shared backend. Requires `--shared`. Mutually exclusive with `--local`. |
| `--team` | — | `boolean` | `false` | Runs multi-agent round-robin discussion across 10 character brains (`TEAM_CHARACTERS`), followed by a writer synthesis turn (`WRITER_CHARACTERS`). |
| `--team-rounds` | — | `string` | `'1'` | Deliberation rounds for team mode. Must be integer between 1 and 5 (`parseTeamRounds`). Throws if invalid. |

---

## 4. Subcommands Specification

### 4.1 MCP Management (`sword mcp` / `flow mcp`)
Managed by `cli/mcpManage.js`. Configuration written to `.sword/mcp.json` (project scope) or `~/.config/sword/mcp.json` (global scope).

- `mcp add <name> <command> [args...] [--env K=V] [--url URL] [--global] [--cwd DIR] [--disabled]`
  - Validates name regex: `^[A-Za-z0-9._-]+$`.
  - Supports `--env` secret expansion (`${env:VAR}`).
  - Exit codes: `0` (success), `2` (usage/validation error), `1` (IO error).
- `mcp remove <name> [--global | --cwd DIR]` (alias: `rm`)
  - Removes specified server from config.
  - Exit codes: `0` (removed), `1` (not found), `2` (missing name).
- `mcp list [--cwd DIR]` (alias: `ls`)
  - Displays project and global servers, transports, status (stdio/http/disabled), and redacted env counts.
  - Exit code: `0`.
- `mcp test <name> [--global | --cwd DIR]` (alias: `status`)
  - Actually establishes stdio MCP connection, initializes client, and lists discovered remote tools.
  - Exit codes: `0` (connected), `1` (failed to connect or disabled), `2` (missing name).
- `mcp show [name] [--global | --cwd DIR]`
  - Dumps redacted JSON representation of server configuration.
  - Exit codes: `0` (success), `1` (server not found).
- `mcp help` / `--help` / `-h`
  - Prints MCP usage instructions. Exit code: `0`.

### 4.2 Routine Management (`sword routine` / `flow routine`)
Managed by `cli/routines.js`. Definitions stored in `.sword/routines.json` (project) or `~/.config/sword/routines.json` (global). Run logs recorded in `.flow/routines/<name>/<NNNNNN>.json` (mode 0600).

- `routine add <name> --prompt TEXT [--schedule S] [--tools a,b] [--global] [--cwd DIR]`
  - `S` = `on-demand` | `hourly` | `daily` | `weekdays` | `weekly` | `once` | `cron:"<expr>"`.
  - Validates name: `^[A-Za-z0-9._-]+$`. Requires non-empty prompt.
  - Exit codes: `0` (success), `2` (usage error), `1` (error).
- `routine list [--cwd DIR]`
  - Lists all routines across project and global scopes, schedule, and last-run timestamp and status.
  - Exit code: `0`.
- `routine remove <name> [--global | --cwd DIR]` (alias: `rm`)
  - Removes routine from configuration.
  - Exit codes: `0` (removed), `1` (not found), `2` (missing name).
- `routine schedule <name> [--cwd DIR]`
  - Generates the exact cron/systemd line to install into the OS scheduler.
  - Exit codes: `0` (success), `1` (not found), `2` (missing name).
- `routine run <name> [--cwd DIR] [--dry-run]`
  - Executes routine as a headless, read-only one-shot turn (`flow.js --prompt <prompt> --json --cwd <cwd>`).
  - Records run execution metrics and output.
  - Exit codes: `0` (success), `1` (run error or not found), `2` (missing name).
- `routine help` / `--help` / `-h`
  - Prints routine usage instructions. Exit code: `0`.

---

## 5. Interactive REPL Slash Commands (`cli/flow.js`)

When started interactively without `--prompt`, the CLI enters a persistent REPL loop (`handleLine`):

### 5.1 Fully Implemented Slash Commands
- `/help`: Prints full help message, command listing, and approval guide.
- `/status`: Prints mode, model, cwd, session ID / revision, message history count, context token consumption (`projectRequest`), running dollar/token usage (`usage.jsonl`), knowledge archive count, git diff (`sessionDiff`), loaded MCP server count, verified skills, and team consensus.
- `/team`: Toggles team collaboration mode ON / OFF.
- `/clear`: Empties the in-memory history and truncates persisted/shared session history.
- `/models`: Displays current active model and configuration guidance.
- `/web`: Opens browser via `xdg-open` / `open` / `cmd` to `http://localhost:3002`.
- `/download <url>` / `/scrape <url>`: Uses `fetchWebRendered` to download/render a public URL and prints character count and preview.
- `/undo`: Reverts all file writes and edits from the last turn using git checkpoints.
- `/rag add <path|url>` / `/rag search <query>`: Instructs the user to invoke the RAG tool directly via prompts.
- `/`: Prints the summary list of available slash commands.
- `/exit` / `/quit`: Terminates the session cleanly.

### 5.2 Partially Implemented / Defective Commands
- `/provider`:
  - `/provider` / `/provider list` / `/provider ls`: Correctly displays providers.
  - `/provider add <name> <baseUrl> <apiKey> <model>`: Correctly adds custom provider to `.flow/providers.json`.
  - `/provider remove <id>`: **BROKEN**. Line 867 passes `parts[1]` (`'remove'`) instead of `parts[2]` (`<id>`). Removing custom providers via REPL always fails silently.

### 5.3 Documented in `/` or Tab Completion but UNIMPLEMENTED in REPL (`cli/flow.js`)
When a user types any of these commands in the interactive REPL, `handleLine` has no handler for them. They fall through to line 1006 and fail with `Unknown command. Did you mean /<cmd>? Use /help.`:
- `/session`: Listed in `/` and tab completion. No handler in `handleLine`.
- `/history`: Listed in `/` and tab completion. No handler in `handleLine`.
- `/brain`: Listed in `/` and tab completion. No handler in `handleLine`.
- `/model <name>`: Listed in `/` and tab completion. Only bare `/models` is handled.
- `/character <name>`: Listed in `/` and tab completion. No handler in `handleLine`.
- `/team list`, `/team add <char>`, `/team remove <char>`: Listed in `/` and tab completion. Only bare `/team` is handled.
- `/routine <subcommand>`: Tab-completes all subcommands, but REPL has no `/routine` handler.
- `/tasks`: Included in `slashCommands` tab-completion, but only implemented in legacy `tui.js`.

---

## 6. Comprehensive Defects, Quirks, and Edge Cases

### Defect 1: Degraded-Provider Garbled Text in `cli/ui.js:186` (`markdownLite`)
- **Severity**: High (Observable user-facing text corruption)
- **Root Cause**: In `cli/ui.js` inside `markdownLite(text, true)`:
  ```javascript
  180:   escaped = after;
  181:   continue;
  ...
  186: parts.unshift(escaped);
  187: return parts.join('');
  ```
  `parts.unshift(escaped)` puts any trailing text that follows the last backtick code block at the *beginning* (index 0) of the output array instead of the end!
- **Manifestation**:
  In `cli/providerFallback.js` line 152:
  `... • Start the local stack: \`./sword.mjs up\`  then re-run sword`
  Because ` then re-run sword` comes after the code block `./sword.mjs up`, `markdownLite` prepends it to index 0:
  ` then re-run swordRun \`sword doctor\` for an automated diagnosis...`
- **Proof of Concept**:
  `markdownLite("Use \`cmd\` to run", true)` outputs `" to runUse \`cmd\`"`.

### Defect 2: Broken `/provider remove` Argument Indexing in `cli/flow.js:867`
- **Severity**: Medium (Command failure)
- **Root Cause**:
  ```javascript
  867: } else if (sub === 'remove' && parts[1]) {
  868:   removeProvider(parts[1]);
  869:   console.error(`Provider removed`);
  ```
  For input `/provider remove test-id`, `parts` is `['/provider', 'remove', 'test-id']`.
  `parts[1]` is `'remove'`. It calls `removeProvider('remove')` instead of `removeProvider(parts[2])`. The specified provider is never deleted.

### Defect 3: Duplicate Dead-Code `/provider` Block in `cli/flow.js:924-959`
- **Severity**: Low (Dead / buggy duplicate code)
- **Root Cause**: Lines 924–959 contain an identical `if (line.startsWith('/providers') || line.startsWith('/provider'))` block that is completely unreachable. Furthermore, inside that block, `add` checks `parts[1]`, `parts[2]`, `parts[3]`, which had even worse index offsetting (`name = parts[1]` which is `'add'`).

### Defect 4: Unimplemented Documented Slash Commands in `cli/flow.js`
- **Severity**: High (Broken user expectations & misleading suggestions)
- **Root Cause**: `/` command list, `/help`, and `buildCompletions()` advertise `/session`, `/history`, `/brain`, `/model <name>`, `/character <name>`, `/team list`, `/team add`, `/team remove`, `/routine`, but `handleLine` omits their handlers.
- **Manifestation**:
  Typing `/team list` produces:
  `Unknown command. Did you mean /team list? Use /help.` (A circular, paradoxical error message).

### Defect 5: Unhandled `/routine` in Interactive REPL
- **Severity**: Medium (Missing feature parity)
- **Root Cause**: Tab-completion completes `/routine add`, `/routine list`, `/routine remove`, etc., and `runRoutineCommand` is imported, but `handleLine` has no `if (line.startsWith('/routine'))` branch.

### Defect 6: Missing `-v` / `--version` CLI Flags
- **Severity**: Medium (Standard CLI expectation failure)
- **Root Cause**: Neither `flow.js` `parseArgs` options nor `sword.mjs` defines `-v` or `--version`.
- **Manifestation**:
  `sword -v` or `flow --version` throws `Error: Unknown option '-v'`.

### Defect 7: `sword --help` and `sword -h` Spins Up Background Stack
- **Severity**: Medium (Unnecessary resource consumption / latency)
- **Root Cause**: `sword.mjs` checks subcommands (`mcp`, `routine`, `up`, `doctor`, etc.) before falling through to the default full agent run at line 553. Because `--help` is not checked, `sword --help` launches Ollama, swordcli API, sword-server, and Vite web client just to print help text.

### Defect 8: `sword help` Crashes with Positional Argument Error
- **Severity**: Medium (CLI convention failure)
- **Root Cause**: Running `sword help` falls through `sword.mjs` to `flow.js help`. `flow.js` uses `parseArgs` with default `allowPositionals: false`, throwing `Error: Unexpected argument 'help'. This command does not take positional arguments`.

### Defect 9: `--prompt ""` Falsy Precedence Error in `flow.js`
- **Severity**: Low (Misleading error message)
- **Root Cause**:
  `if (values.json && !values.prompt) throw new Error('--json requires --prompt');`
  When `--prompt ""` (empty string) is provided, `!values.prompt` is true. The error thrown is `--json requires --prompt` instead of `Prompt must not be empty`.

### Defect 10: Inconsistent Help Formatting in `HELP` String (`cli/flow.js`)
- **Severity**: Low (Aesthetic)
- **Root Cause**:
  Lines 159-160 have 3-space indentation for `--json` and `--help`, while earlier flags have 2 spaces. Line 164 has 5 spaces for `sword mcp`.

### Defect 11: Duplicate Entries in Tab Completion `slashCommands`
- **Severity**: Low (Redundancy)
- **Root Cause**: Lines 397-400 in `cli/flow.js` contain `'undo'` twice and `'provider'` twice in the `slashCommands` array.

---

## 7. Features Discovered

## Features Discovered
| # | Category | Feature | Description | Inputs | Outputs | Error Behavior | Discovered Via |
|---|----------|---------|-------------|--------|---------|----------------|----------------|
| 1 | Launcher | `sword up` | Starts all local stack daemons (Ollama, swordcli API :3001, sword-server :3101, web :3002) | None | Service startup status lines | Logs failure if port blocked or missing package | `sword.mjs:296` |
| 2 | Launcher | `sword down` | Gracefully terminates all background services via PID files in `.sword/` | None | Stop confirmation messages | None | `sword.mjs:307` |
| 3 | Launcher | `sword status` | Reports port listening status, HTTP health, and process PIDs of all stack services | None | Service status table | None | `sword.mjs:308` |
| 4 | Launcher | `sword logs` | Displays the last 2000 bytes of logs for all background services | None | Formatted log tails | Prints `(none)` if log absent | `sword.mjs:318` |
| 5 | Diagnostics | `sword doctor` | Preflight diagnostic tool testing external endpoints, local servers, model catalogs | None | Checkmarks/warnings and copy-paste remediation steps | Exit code 1 on degraded/fixable issues | `sword.mjs:329` |
| 6 | Launcher | `sword models` | Queries sword-server `/v1/models` and prints model IDs and names | None | List of available models | Exit code 1 if server unreachable | `sword.mjs:498` |
| 7 | Launcher | `sword agent-sessions` | Proxies GET `/api/sessions` on sword-server (:3101) | None | JSON session array | Exit code 1 on HTTP error | `sword.mjs:473` |
| 8 | Launcher | `sword agent-tools` | Proxies GET `/api/tools` on sword-server (:3101) | None | JSON tool definitions | Exit code 1 on HTTP error | `sword.mjs:473` |
| 9 | Launcher | `sword agent-models` | Proxies GET `/v1/models` on sword-server (:3101) | None | JSON model catalog | Exit code 1 on HTTP error | `sword.mjs:473` |
| 10 | Launcher | `sword agent-new` | Creates a new agent session on sword-server (:3101) | `<workdir> [title]` | JSON created session object | Exit code 1 on HTTP error | `sword.mjs:486` |
| 11 | Launcher | `sword agent` | Starts stack services and spawns `cli/flow.js` with remaining arguments | `[agent args...]` | Terminal hands off to agent | Exits with child exit code | `sword.mjs:508` |
| 12 | MCP | `sword mcp add` | Registers a stdio or http/sse MCP server in `.sword/mcp.json` or `~/.config/sword/mcp.json` | `<name> <command> [args...] [--env K=V] [--url U] [--global] [--cwd DIR] [--disabled]` | Success confirmation | Exit code 2 on invalid name or syntax | `cli/mcpManage.js:163` |
| 13 | MCP | `sword mcp remove` | Removes an MCP server from configuration | `<name> [--global \| --cwd DIR]` | Removal confirmation | Exit code 1 if not found; 2 if missing name | `cli/mcpManage.js:185` |
| 14 | MCP | `sword mcp list` | Displays all configured MCP servers across project and global scopes | `[--cwd DIR]` | Formatted table of servers and status | Exit code 0 | `cli/mcpManage.js:214` |
| 15 | MCP | `sword mcp test` | Establishes live stdio connection to MCP server and lists available tools | `<name> [--global \| --cwd DIR]` | Connection status and discovered tool names | Exit code 1 if server unreachable or disabled | `cli/mcpManage.js:228` |
| 16 | MCP | `sword mcp show` | Displays redacted JSON config for specified server or entire file | `[name] [--global \| --cwd DIR]` | Redacted JSON | Exit code 1 if name not found | `cli/mcpManage.js:262` |
| 17 | Routine | `sword routine add` | Defines a standing task in `.sword/routines.json` or global config | `<name> --prompt TEXT [--schedule S] [--tools a,b] [--global] [--cwd DIR]` | Success message & cron schedule line | Exit code 2 if name/prompt missing | `cli/routines.js:257` |
| 18 | Routine | `sword routine list` | Lists all defined routines and their last run status | `[--cwd DIR]` | Formatted routine table | Exit code 0 | `cli/routines.js:266` |
| 19 | Routine | `sword routine remove` | Deletes a standing routine | `<name> [--global \| --cwd DIR]` | Removal confirmation | Exit code 1 if not found; 2 if missing name | `cli/routines.js:278` |
| 20 | Routine | `sword routine schedule` | Outputs copy-paste crontab installation line | `<name> [--cwd DIR]` | Crontab snippet | Exit code 1 if not found; 2 if missing name | `cli/routines.js:285` |
| 21 | Routine | `sword routine run` | Executes a routine headlessly as a one-shot turn and records output | `<name> [--cwd DIR] [--dry-run]` | Execution status, tool count, log path | Exit code 1 on turn error | `cli/routines.js:297` |
| 22 | Agent Flag | `--prompt` (`-p`) | Runs a single turn task headlessly or interactively | `string` | Assistant response / tool execution | Throws if empty or missing in non-TTY | `cli/flow.js:223` |
| 23 | Agent Flag | `--cwd` | Sets project workspace root | `string` (directory path) | Context anchored to directory | Throws `ENOENT` or `--cwd must be a directory` | `cli/flow.js:243` |
| 24 | Agent Flag | `--model` | Overrides LLM model | `string` (model id) | Provider routed to model | Falls back gracefully if model invalid | `cli/flow.js:282` |
| 25 | Agent Flag | `--session` | Saves/resumes conversation in `.flow/<NAME>.json` | `string` (session name) | Conversation history restored | Mutually exclusive with `--shared` | `cli/flow.js:342` |
| 26 | Agent Flag | `--mode` | Sets agent behavior mode | `'coding'` \| `'marketing-video'` | System prompt tailored to mode | Throws `Unknown mode: <mode>` | `cli/flow.js:233` |
| 27 | Agent Flag | `--persona` | Selects character persona | `'izuku'` | System prompt augmented with persona | Warns on unknown persona and defaults to neutral | `cli/flow.js:236` |
| 28 | Agent Flag | `--json` | Formats output as machine-readable JSON | Boolean | Single JSON object on stdout | Throws if `--prompt` missing | `cli/flow.js:232` |
| 29 | Agent Flag | `--help` (`-h`) | Displays CLI help message | Boolean | Help text printed to stdout | Exit code 0 | `cli/flow.js:231` |
| 30 | Agent Flag | `--shared` | Creates remote backend session | Boolean | Session created and shared | Mutually exclusive with `--local`, `--session` | `cli/flow.js:246` |
| 31 | Agent Flag | `--local` | Forces local ephemeral/session storage | Boolean | Offline/local operation | Mutually exclusive with `--shared`, `--shared-session` | `cli/flow.js:245` |
| 32 | Agent Flag | `--shared-session` | Resumes remote backend session by ID | `string` (session UUID) | Restores shared session | Throws if session belongs to different workspace | `cli/flow.js:294` |
| 33 | Agent Flag | `--import-session` | Copies local session to shared backend | `string` (local session name) | Session synced to backend | Throws if `--shared` not set | `cli/flow.js:280` |
| 34 | Agent Flag | `--team` | Activates multi-agent round-robin deliberation | Boolean | Team discussion transcript + writer response | Degrades silently if agents fail | `cli/flow.js:606` |
| 35 | Agent Flag | `--team-rounds` | Configures number of deliberation rounds (1..5) | Integer string (`'1'`..'5') | Runs N rounds of team deliberation | Throws if outside 1..5 | `cli/flow.js:281` |
| 36 | REPL Command | `/status` | Displays comprehensive session, token budget, usage, and git diff status | None | Detailed multi-line status report | Best-effort; never throws | `cli/flow.js:790` |
| 37 | REPL Command | `/team` | Toggles team collaboration mode in REPL | None | `[System] Team mode is now ON/OFF` | None | `cli/flow.js:837` |
| 38 | REPL Command | `/clear` | Clears conversation history | None | `Conversation cleared.` | None | `cli/flow.js:842` |
| 39 | REPL Command | `/provider add` | Adds custom LLM provider in REPL | `<name> <baseUrl> <apiKey> [model]` | `Provider added: <name>` | None | `cli/flow.js:860` |
| 40 | REPL Command | `/web` | Launches web interface in default browser | None | Opens browser to `http://localhost:3002` | Prints manual URL if spawn fails | `cli/flow.js:888` |
| 41 | REPL Command | `/download` / `/scrape` | Downloads / renders web page and prints preview | `<url>` | Extracted markdown preview | Prints `Web fetch failed: <error>` | `cli/flow.js:912` |
| 42 | REPL Command | `/undo` | Rollbacks all file modifications from previous turn | None | Git checkpoint rollback confirmation | Prints `Nothing to roll back` if unchanged | `cli/flow.js:987` |

---

## 8. Edge Cases

## Edge Cases
| # | Feature | Input | Observed Behavior |
|---|---------|-------|-------------------|
| 1 | `markdownLite` | `"Run \`sword doctor\` then re-run sword"` | Garbled text: `" then re-run swordRun \`sword doctor\`"` due to `parts.unshift(escaped)` bug in `cli/ui.js:186`. |
| 2 | `node cli/flow.js -v` | `-v` | `Error: Unknown option '-v'` (fails with exit code 1; flag not defined in `parseArgs`). |
| 3 | `node cli/flow.js --version`| `--version` | `Error: Unknown option '--version'` (fails with exit code 1; flag not defined in `parseArgs`). |
| 4 | `./sword.mjs --help` | `--help` | Unintentionally boots background stack (Ollama, API :3001, sword-server :3101, web :3002) before printing help text. |
| 5 | `./sword.mjs help` | `help` | Boots background stack, then crashes with `Error: Unexpected argument 'help'. This command does not take positional arguments`. |
| 6 | `node cli/flow.js up` | `up` | Crashes with `Error: Unexpected argument 'up'. This command does not take positional arguments`. |
| 7 | `cli/flow.js` `--prompt ""` | `--prompt "" --json` | Throws `Error: --json requires --prompt` instead of `Prompt must not be empty` due to falsy check. |
| 8 | `cli/flow.js` `--prompt "   "` | `--prompt "   " --json` | Throws `Error: Prompt must not be empty` (trim check succeeds). |
| 9 | `cli/flow.js` `--cwd` | `--cwd /nonexistent/path --prompt "test"` | Throws `Error: ENOENT: no such file or directory, realpath '/nonexistent/path'`. |
| 10 | `cli/flow.js` `--cwd` | `--cwd package.json --prompt "test"` | Throws `Error: --cwd must be a directory` (file rejected). |
| 11 | `cli/flow.js` `--mode` | `--mode invalid --prompt "test"` | Throws `Error: Unknown mode: invalid`. |
| 12 | `cli/flow.js` `--persona` | `--persona turing --prompt "hi"` | Emits `[sword] unknown persona "turing" — available: izuku. Using the neutral default.` and runs with neutral default. |
| 13 | `cli/flow.js` `--team-rounds` | `--team-rounds 0 --prompt "hi"` | Throws `Error: --team-rounds must be an integer 1..5`. |
| 14 | `cli/flow.js` `--team-rounds` | `--team-rounds 6 --prompt "hi"` | Throws `Error: --team-rounds must be an integer 1..5`. |
| 15 | `cli/flow.js` Session modes | `--local --shared --prompt "hi"` | Throws `Error: --local and --shared are mutually exclusive; choose one session mode`. |
| 16 | `cli/flow.js` Session modes | `--local --shared-session x --prompt "hi"` | Throws `Error: --local cannot be combined with shared-session or import-session`. |
| 17 | `cli/flow.js` Session modes | `--shared --session x --prompt "hi"` | Throws `Error: Use --import-session NAME with --shared to copy a local session, not --session`. |
| 18 | `cli/flow.js` REPL `/provider remove` | `/provider remove custom-1` | Tries to remove provider with ID `'remove'` because `parts[1]` is passed instead of `parts[2]`. Target provider is not removed. |
| 19 | `cli/flow.js` REPL `/team list` | `/team list` | Suggests `Unknown command. Did you mean /team list? Use /help.` because `/team list` is not handled in `handleLine`. |
| 20 | `cli/flow.js` REPL `/session` | `/session` | Suggests `Unknown command. Did you mean /session? Use /help.` because `/session` is not handled in `handleLine`. |
| 21 | `cli/flow.js` REPL `/history` | `/history` | Suggests `Unknown command. Did you mean /history? Use /help.` because `/history` is not handled in `handleLine`. |
| 22 | `cli/flow.js` REPL `/brain` | `/brain` | Suggests `Unknown command. Did you mean /brain? Use /help.` because `/brain` is not handled in `handleLine`. |
| 23 | `cli/flow.js` REPL `/character` | `/character izuku` | Suggests `Unknown command. Did you mean /character? Use /help.` because `/character` is not handled in `handleLine`. |
| 24 | `cli/flow.js` REPL `/routine` | `/routine list` | Suggests `Unknown command. Did you mean /routine? Use /help.` because `/routine` is not handled in `handleLine`. |
| 25 | `cli/mcpManage.js` | `mcp add` (missing args) | Prints usage and exits with code 2. |
| 26 | `cli/mcpManage.js` | `mcp add "bad name!" "echo"` | Exits with code 2: `server name must match [A-Za-z0-9._-]`. |
| 27 | `cli/mcpManage.js` | `mcp remove nonexistent` | Exits with code 1: `"nonexistent" not found in ...`. |
| 28 | `cli/mcpManage.js` | `mcp invalid-subcommand` | Prints error and help, exits with code 2. |
| 29 | `cli/routines.js` | `routine add` (missing prompt) | Prints usage and exits with code 2. |
| 30 | `cli/routines.js` | `routine remove nonexistent` | Exits with code 1: `routine "nonexistent" not found in ...`. |
| 31 | `cli/routines.js` | `routine invalid-subcommand` | Prints error and help, exits with code 2. |
| 32 | `sword.mjs` | `sword unknown-cmd` | Spins up entire background stack, then passes `unknown-cmd` to `flow.js`, which errors with `Unexpected argument 'unknown-cmd'`. |

---

## 9. Recommendations for the Fixing Agents

1. **`cli/ui.js`**:
   - In `markdownLite` line 186, change `parts.unshift(escaped);` to `parts.push(escaped);`.
   - Add regression tests in `test/ui.test.js` asserting exact string matching when text follows an inline code block (e.g. `` `cmd` then re-run ``).

2. **`cli/flow.js`**:
   - In `parseArgs` options (line 223), add `version: { type: 'boolean', short: 'v' }`. Handle `if (values.version)` to print package version and exit 0.
   - In `handleLine`:
     - Fix `/provider remove <id>`: Change line 867 to `removeProvider(parts[2])`.
     - Remove the duplicate dead-code block at lines 924–959.
     - Implement the documented slash commands:
       - `/team list`, `/team add <char>`, `/team remove <char>`.
       - `/routine` (delegate to `runRoutineCommand`).
       - `/session`, `/history`, `/brain`, `/model <name>`, `/character <name>` (or provide clean feedback).
     - Fix `--prompt ""` validation logic so empty string outputs `Prompt must not be empty`.
     - Clean up duplicate entries in `slashCommands` (`'undo'`, `'provider'`).
     - Align indentation in `HELP` text.

3. **`sword.mjs`**:
   - Intercept `--help`, `-h`, `help`, `--version`, `-v` at the top of the command dispatcher *before* spinning up background services.
   - For `--help` / `-h` / `help`, forward directly to `flow.js --help` without starting Ollama, API, server, or web.
   - For `--version` / `-v`, output version from `package.json` and exit 0.
