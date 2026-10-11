# SwordCLI / character-flow Comprehensive Adversarial QA Report

**Date**: 2026-10-05  
**Auditor**: `challenger_m1_qa` (Teamwork Empirical Challenger)  
**Target Codebase**: `/home/sword/Documents/Characters`  
**Test Harness**: Node.js v26.10.0 (Linux x86_64, util-linux `script` PTY, mock HTTP provider fixtures, direct subprocess spawning)  
**Baseline Test Suite**: 330 passing tests (`npm test` duration: ~18.8s)

---

## 1. Executive Summary

An exhaustive adversarial quality assurance assessment was conducted across all user-facing and programmatic interaction surfaces of **SwordCLI** (`bin/sword`, `sword.mjs`, and `cli/flow.js`). The testing encompassed:
- **CLI Flags & Argument Parsing**: Options validation, mutual exclusivity, edge cases, help and version flag handling.
- **Interactive REPL Slash Commands**: Command dispatch, argument parsing, lifecycle handling, missing command stubs, and feedback paradoxes.
- **Tab-Completion Engine**: Slash command expansion, subcommands, model discovery, persona suggestions, and file path autocompletion.
- **Session Durability & Serialization**: Cold starts, persistence formats, corrupt files, oversized inputs, directory mismatches, atomic temp writes, and resume state tracking.
- **Provider Fallback & Output Formatting**: Fallback escalation chains, offline failure modes, and the degraded-provider garbled text glitch ("then re-run sword").
- **Subcommands & Orchestration**: MCP server management (`cli/mcpManage.js`), routines task scheduler (`cli/routines.js`), launcher stack controls (`sword.mjs`), and TUI entrypoints (`cli/tui.js`).
- **Signal & Error Handling**: Stdin stream closure, pipe EOF, Ctrl+C / Ctrl+D signal lifecycle, and JSON stdout hygiene.

### Key Finding Highlights
1. **Critical Output Corruption Confirmed**: The degraded-provider text glitch ("then re-run sword" prepended to error output) was reproduced in live REPL turns and isolated to `parts.unshift(escaped)` in `cli/ui.js:186` and `character-flow/cli/ui.js:122`.
2. **20 Distinct Bugs Uncovered and Empirically Reproduced**:
   - 4 Critical/High severity bugs crashing processes or breaking core functionality (`markdownLite` reversal, broken `/provider remove`, missing MCP tool routing in `createTools`, TUI `ReferenceError`).
   - 7 High severity command/completion omissions (advertised `/session`, `/history`, `/brain`, `/model`, `/character`, `/routine` commands unhandled in REPL; silent `listModels` ReferenceError in tab completion; unhandled crash on corrupt/oversized sessions).
   - 9 Medium/Low severity UX, CLI standard conformance, and race condition defects (`sword.mjs` stack boot on `--help`, missing `-v`/`--version`, `delete` operator defect in `mcp remove`, `flag: 'wx'` session collision, missing path completion).

---

## 2. Methodology & Test Matrix

Testing utilized a multi-tier empirical strategy:
1. **Direct Process Invocation**: Headless execution of `cli/flow.js` and `sword.mjs` with various flag permutations and invalid inputs to test argument parsers and exit codes.
2. **Pseudo-Terminal (PTY) REPL Emulation**: Utilizing util-linux `script -qec ... /dev/null` with a local mock OpenAI-compatible HTTP fixture to evaluate interactive REPL turns, tab completions, signal interrupts, and slash commands.
3. **Fault Injection & Chaos Testing**: Injecting corrupted JSON files, oversized session payloads (>1MB), stale `.tmp` lockfiles, missing environment variables, and HTTP 500 error responses to trigger circuit breakers and fallback pipelines.
4. **Unit & Component Isolation**: Direct programmatic evaluation of exported parsing, formatting, and management modules (`ui.js`, `mcpManage.js`, `routines.js`, `providers.js`, `tools.js`).

### Test Matrix Overview
| Suite | Category | Scenarios Tested | Pass | Fail |
|---|---|---|:---:|:---:|
| **TS-01** | CLI Flags & Arguments | `--help`, `-h`, `help`, `--version`, `-v`, `--json`, `--prompt ""`, `--mode`, `--team-rounds`, `--cwd`, session flag exclusivity | 7 | 5 |
| **TS-02** | Interactive REPL Slash Commands | `/help`, `/status`, `/team`, `/team list`, `/clear`, `/models`, `/model <name>`, `/session`, `/history`, `/brain`, `/character`, `/routine list`, `/provider`, `/provider remove`, `/undo`, `/`, `/unknown` | 7 | 10 |
| **TS-03** | Tab-Completion Engine | Slash commands, routine subcommands, `/model <TAB>`, `/character <TAB>`, file path autocompletion (`./<TAB>`) | 2 | 3 |
| **TS-04** | Session Handling & Persistence | Save, resume, corrupt JSON session, >1MB oversized session, CWD mismatch, `.tmp` file collision with `flag: 'wx'`, `archivedCount` recovery | 2 | 5 |
| **TS-05** | Provider Fallback & Text Glitch | Transient failure retry, circuit breaker trigger, fallback cascade, `markdownLite` inline code block ordering, live REPL output inspection | 3 | 2 |
| **TS-06** | Subcommands (`mcp`, `routine`, `sword`) | `mcp list`, `mcp add`, `mcp remove nonexistent`, `routine add`, `routine remove`, `sword status`, `sword logs`, `sword doctor`, `sword models`, `sword agent-sessions` | 9 | 1 |
| **TS-07** | Tool Routing & Ecosystem | Built-in tools execution, batch operations, MCP tool routing through `createTools` (`execute.mcp`), TUI script startup (`cli/tui.js`) | 2 | 2 |
| **TS-08** | Signals & Process Hygiene | Stdin pipe without prompt, stdin pipe with prompt, stdout JSON purity, Ctrl+D exit, Ctrl+C turn cancellation, Ctrl+C arming latency | 5 | 1 |
| **TOTAL** | **8 Suites** | **59 Distinct Test Cases** | **37** | **22** |

---

## 3. Comprehensive Test Cases Executed

### Suite TS-01: CLI Flags & Non-interactive Mode

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-01.01** | Standard `--help` flag | `node cli/flow.js --help` | Exit 0, display CLI usage text | Exit 0, displays usage banner | **PASS** |
| **TC-01.02** | Short `-h` flag | `node cli/flow.js -h` | Exit 0, display CLI usage text | Exit 0, displays usage banner | **PASS** |
| **TC-01.03** | Standard `--version` flag | `node cli/flow.js --version` | Exit 0, display package version | `Error: Unknown option '--version'` (Exit 1) | **FAIL** |
| **TC-01.04** | Short `-v` flag | `node cli/flow.js -v` | Exit 0, display package version | `Error: Unknown option '-v'` (Exit 1) | **FAIL** |
| **TC-01.05** | Positional `help` argument | `node cli/flow.js help` | Exit 0, display help or route to help | `Error: Unexpected argument 'help'. This command does not take positional arguments` (Exit 1) | **FAIL** |
| **TC-01.06** | `sword.mjs --help` startup overhead | `node sword.mjs --help` | Fast help display without starting background services | Boots Ollama, swordcli API, sword-server, web before printing help | **FAIL** |
| **TC-01.07** | `sword.mjs help` command | `node sword.mjs help` | Display help | Boots background stack, then crashes with `Unexpected argument 'help'` | **FAIL** |
| **TC-01.08** | `--json` requires `--prompt` | `node cli/flow.js --json` | `Error: --json requires --prompt` (Exit 1) | `Error: --json requires --prompt` (Exit 1) | **PASS** |
| **TC-01.09** | `--json` with empty `--prompt ""` | `node cli/flow.js --json --prompt ""` | `Error: Prompt must not be empty` | `Error: --json requires --prompt` (misleading error message) | **FAIL** |
| **TC-01.10** | `--json` with whitespace `--prompt "   "` | `node cli/flow.js --json --prompt "   "` | `Error: Prompt must not be empty` | `Error: Prompt must not be empty` (Exit 1) | **PASS** |
| **TC-01.11** | Invalid `--mode` argument | `node cli/flow.js --mode invalid --prompt "hi"` | `Error: Unknown mode: invalid` (Exit 1) | `Error: Unknown mode: invalid` (Exit 1) | **PASS** |
| **TC-01.12** | Invalid `--team-rounds` range | `node cli/flow.js --team-rounds 0 --prompt "hi"` | `Error: --team-rounds must be an integer 1..5` (Exit 1) | `Error: --team-rounds must be an integer 1..5` (Exit 1) | **PASS** |
| **TC-01.13** | Non-existent `--cwd` directory | `node cli/flow.js --cwd /no/such/dir --prompt "hi"` | `Error: ENOENT: ... realpath` (Exit 1) | `Error: ENOENT: no such file or directory, realpath ...` (Exit 1) | **PASS** |
| **TC-01.14** | File passed as `--cwd` | `node cli/flow.js --cwd package.json --prompt "hi"` | `Error: --cwd must be a directory` (Exit 1) | `Error: --cwd must be a directory` (Exit 1) | **PASS** |
| **TC-01.15** | Mutually exclusive `--local` & `--shared` | `node cli/flow.js --local --shared --prompt "hi"` | `Error: --local and --shared are mutually exclusive` (Exit 1) | `Error: --local and --shared are mutually exclusive; choose one session mode` (Exit 1) | **PASS** |
| **TC-01.16** | Mutually exclusive `--local` & `--shared-session` | `node cli/flow.js --local --shared-session x --prompt "hi"` | `Error: --local cannot be combined with shared-session...` (Exit 1) | `Error: --local cannot be combined with shared-session or import-session` (Exit 1) | **PASS** |

---

### Suite TS-02: Interactive REPL Slash Commands

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-02.01** | `/help` command | `/help` | Complete help listing with slash commands | Prints help banner + status/team hints | **PASS** |
| **TC-02.02** | `/status` command | `/status` | Context tokens, budget %, usage, MCP, skills, team consensus | Displays full status line, context budget, usage | **PASS** |
| **TC-02.03** | Bare `/team` toggle | `/team` | Toggles team mode ON/OFF | `[System] Team mode is now ON` | **PASS** |
| **TC-02.04** | Advertised `/team list` | `/team list` | Displays list of 10 team member characters | `Unknown command. Did you mean /team list? Use /help.` | **FAIL** |
| **TC-02.05** | Advertised `/team add <char>` | `/team add izuku` | Adds character or manages team composition | `Unknown command. Did you mean /team add? Use /help.` | **FAIL** |
| **TC-02.06** | `/clear` command | `/clear` | Clears in-memory history and truncates session file | `Conversation cleared.` | **PASS** |
| **TC-02.07** | `/models` command | `/models` | Displays available / current models | Displays current active model | **PASS** |
| **TC-02.08** | Advertised `/model <name>` switch | `/model gpt-4` | Switches active model dynamically | `Unknown command. Did you mean /model? Use /help.` | **FAIL** |
| **TC-02.09** | Advertised `/session` info | `/session` | Displays session name, turn count, token stats | `Unknown command. Did you mean /session? Use /help.` | **FAIL** |
| **TC-02.08** | Advertised `/history` turns | `/history` | Displays recent turns from session history | `Unknown command. Did you mean /history? Use /help.` | **FAIL** |
| **TC-02.11** | Advertised `/brain` persona info | `/brain` | Displays active persona brain / character details | `Unknown command. Did you mean /brain? Use /help.` | **FAIL** |
| **TC-02.12** | Advertised `/character <name>` | `/character izuku` | Switches active character persona | `Unknown command. Did you mean /character? Use /help.` | **FAIL** |
| **TC-02.13** | `/routine list` in REPL | `/routine list` | Displays routine table inside REPL | `Unknown command. Did you mean /provider? Use /help.` | **FAIL** |
| **TC-02.14** | `/provider list` | `/provider list` | Displays local, remote, and custom providers with IDs | Displays list (IDs omitted) | **PASS** |
| **TC-02.15** | `/provider add` | `/provider add custom http://127.0.0.1 key mod` | Adds provider to `.flow/providers.json` | `Provider added: custom` | **PASS** |
| **TC-02.16** | `/provider remove <id>` | `/provider remove custom` | Removes specified provider | Passes `'remove'` as ID to `removeProvider`; target provider NOT deleted | **FAIL** |
| **TC-02.17** | Duplicate `/provider` dead code | Lines 924–959 | Clean single handler | Unreachable duplicate block with broken argument indexing | **FAIL** |
| **TC-02.18** | `/undo` command | `/undo` | Rollback file modifications from last turn | Rollback succeeds or reports nothing to roll back | **PASS** |
| **TC-02.19** | Summary menu `/` | `/` | Menu listing of available commands | Prints menu containing commands missing from `handleLine` | **FAIL** |
| **TC-02.20** | Unknown command suggestion | `/unknwn` | Did you mean closest command? | Suggests closest command accurately | **PASS** |

---

### Suite TS-03: Tab-Completion Engine

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-03.01** | Slash command completion | `/st<TAB>` | Completes to `/status` | Completes to `/status` | **PASS** |
| **TC-03.02** | Routine subcommand completion | `/routine <TAB>` | Shows `add`, `list`, `remove`, `schedule`, `run` | Completes to routine subcommands | **PASS** |
| **TC-03.03** | Model autocompletion | `/model <TAB>` | Shows available model names from catalog | Silently throws `ReferenceError: listModels is not defined`; zero completions | **FAIL** |
| **TC-03.04** | Character autocompletion | `/character <TAB>` | Shows available character names (`TEAM_CHARACTERS`) | `chars = []` hardcoded empty stub; zero completions | **FAIL** |
| **TC-03.05** | File path completion | `./<TAB>` | Shows matching files/directories in CWD | No filesystem completer implemented; zero completions | **FAIL** |

---

### Suite TS-04: Session Handling & Durability

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-04.01** | Named session save & resume | `--session valid_session` | Saves turns to `.flow/valid_session.json` and resumes | Saves and resumes correctly | **PASS** |
| **TC-04.02** | Corrupted session JSON on boot | `.flow/corrupt.json` with `{ bad json` | Graceful warning; fallback to clean session | Uncaught `SyntaxError: Expected property name...` crashes process (Exit 1) | **FAIL** |
| **TC-04.03** | Oversized session (>1MB) | `.flow/large.json` > 1,000,000 bytes | Graceful warning; fallback to clean session | Uncaught `Error: Unsafe session file` crashes process (Exit 1) | **FAIL** |
| **TC-04.04** | Session CWD mismatch | `data.cwd !== currentCwd` | Graceful warning; fallback to clean session | Uncaught `Error: Invalid session` crashes process (Exit 1) | **FAIL** |
| **TC-04.05** | Double read on startup | Startup execution tracing | Single disk read and parse | Read twice on lines 342 and 348 | **FAIL** |
| **TC-04.06** | Atomic temp save collision | Stale `.tmp` file in `.flow/` | Overwrite stale `.tmp` and complete save | `EEXIST: file already exists` thrown by `flag: 'wx'` (Exit 1) | **FAIL** |
| **TC-04.07** | Resume loses `archivedCount` | Resumed session with archive stub | Restores `archivedCount` from history | Resets `archivedCount = 0`, undercounting archived history | **FAIL** |

---

### Suite TS-05: Provider Fallback & Degraded-Provider Glitch

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-05.01** | `markdownLite` inline backtick text order | `markdownLite("Run \`cmd\` then exit", true)` | `"Run \`cmd\` then exit"` (styled) | `" then exitRun \`cmd\`"` (trailing text prepended to front) | **FAIL** |
| **TC-05.02** | Live REPL degraded-provider fallback | Mock provider HTTP 500 in interactive REPL | Begins with `[Degraded] Primary provider failed...` followed by diagnosis | Begins with `"  then re-run sword[SwordCLI: No provider available]"` | **FAIL** |
| **TC-05.03** | Transient failure retry loop | Mock provider HTTP 500 (3 attempts) | 3 retries with backoff and jitter | Retries 1..3 executed with backoff logged | **PASS** |
| **TC-05.04** | Capability loss structured event | After provider failure | `[sword] {"event":"capability_lost", ...}` | Structured JSON capability-lost event logged to stderr | **PASS** |
| **TC-05.05** | Fallback to direct free URL | Mock failure with fallback URL | Queries SWORD_FREE_FALLBACK_URL | Fallback URL attempted with timeout | **PASS** |

---

### Suite TS-06: Subcommands (`mcp`, `routine`, `sword`)

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-06.01** | `sword mcp list` | `node cli/flow.js mcp list` | Displays configured MCP servers (Exit 0) | Displays project and global servers (Exit 0) | **PASS** |
| **TC-06.02** | `sword mcp add` invalid name | `node cli/flow.js mcp add "bad name!" "echo"` | `server name must match [A-Za-z0-9._-]` (Exit 2) | Error printed, exits with code 2 | **PASS** |
| **TC-06.03** | `sword mcp remove` non-existent | `node cli/flow.js mcp remove nonexistent` | `Error: "nonexistent" not found` (Exit 1) | Prints `Removed MCP server "nonexistent"` (Exit 0) due to JS `delete` bug | **FAIL** |
| **TC-06.04** | `sword routine list` | `node cli/flow.js routine list` | Lists defined routines (Exit 0) | Lists routines table (Exit 0) | **PASS** |
| **TC-06.05** | `sword routine add` missing prompt | `node cli/flow.js routine add test-rtn` | `usage: routine add ...` (Exit 2) | Usage printed, exits with code 2 | **PASS** |
| **TC-06.06** | `sword routine remove` non-existent | `node cli/flow.js routine remove nonexistent` | `routine "nonexistent" not found` (Exit 1) | Error printed, exits with code 1 | **PASS** |
| **TC-06.07** | `sword status` | `node sword.mjs status` | Table of stack service ports & health (Exit 0) | Ports, PIDs, health table displayed (Exit 0) | **PASS** |
| **TC-06.08** | `sword logs` | `node sword.mjs logs` | Tail of background service logs (Exit 0) | Tails of ollama, sword-server, swordcli, web (Exit 0) | **PASS** |
| **TC-06.09** | `sword doctor` | `node sword.mjs doctor` | Preflight diagnostic report (Exit 0 or 1) | Diagnoses local backends and model state (Exit 0) | **PASS** |
| **TC-06.10** | `sword models` | `node sword.mjs models` | Catalog of models from sword-server (Exit 0) | Lists 8 available models (Exit 0) | **PASS** |

---

### Suite TS-07: Tool Routing & Ecosystem

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-07.01** | Built-in read/write tools | Tool execution pipeline | Safe execution, approval prompts, diffs | Read/write/edit tools execute with approval | **PASS** |
| **TC-07.02** | MCP tool routing in `runTurn` | Tool call `mcp__server__tool` via `createTools` | Invokes `execute.mcp(...)` on server | `execute.mcp` undefined; returns `{ error: '... (no MCP servers configured)' }` | **FAIL** |
| **TC-07.03** | TUI entrypoint startup | `node cli/tui.js` | Launches interactive TUI | Crashes immediately: `ReferenceError: createRequire is not defined` | **FAIL** |
| **TC-07.04** | TUI CJS `require('fs')` | `cli/tui.js:401` inspection | ESM imports | CJS `require('fs')` inside ES module | **FAIL** |

---

### Suite TS-08: Signal Handling & Process Hygiene

| ID | Test Scenario | Command / Input | Expected Output | Actual Output | Status |
|---|---|---|---|---|:---:|
| **TC-08.01** | Stdin pipe without `--prompt` | `echo "hi" \| node cli/flow.js` | `Error: Non-interactive usage requires --prompt` (Exit 1) | `Error: Non-interactive usage requires --prompt TEXT` (Exit 1) | **PASS** |
| **TC-08.02** | `--json` stdout isolation | `node cli/flow.js --prompt "hi" --json 2>/dev/null` | Valid JSON object with no ANSI or extra text | Emits clean parseable JSON on stdout | **PASS** |
| **TC-08.03** | Ctrl+D clean exit | Send `\x04` at REPL prompt | Clean exit with code 0: `Session closed by Ctrl+D.` | Clean exit with code 0: `Session closed by Ctrl+D.` | **PASS** |
| **TC-08.04** | Ctrl+C turn cancellation | Send `\x03` during active turn | Aborts turn, prints `Cancelled.`, returns to prompt | Aborts turn, returns to prompt, session persists | **PASS** |
| **TC-08.05** | Ctrl+C arming latency | Send `\x03` once, wait, send `\x03` | Disarm after 2.5s; second Ctrl+C clears prompt | No timer; stays armed indefinitely; abruptly exits session | **FAIL** |

---

## 4. Detailed Bug Catalog

### BUG-01 (CRITICAL): Degraded-Provider Garbled Text Glitch
- **Severity**: Critical (User-facing text corruption on all fallback notices)
- **Affected Files**:
  - `cli/ui.js`, line 186
  - `character-flow/cli/ui.js`, line 122
- **Root Cause**:
  In `markdownLite(text, interactive)`:
  ```javascript
  180:   escaped = after;
  181:   continue;
  ...
  186: parts.unshift(escaped); // BUG: unshift places trailing text at index 0!
  187: return parts.join('');
  ```
  When the string contains inline backtick code blocks (e.g., `` `./sword.mjs up` ``), the remaining text following the last backtick is stored in `escaped`. Calling `parts.unshift(escaped)` prepends the trailing text to the beginning of the rendered string rather than appending it to the end (`parts.push(escaped)`).
- **Reproduction**:
  ```bash
  node -e "import('./cli/ui.js').then(m => console.log(m.markdownLite('Start \`code\` then re-run sword', true)))"
  # Output: " then re-run swordStart `code`"
  ```
- **Impact**: All degraded turns output garbled text starting with `"  then re-run sword[SwordCLI: No provider available]"`, corrupting diagnostic guidance for all users.

---

### BUG-02 (HIGH): Argument Parsing Index Bug in `/provider remove`
- **Severity**: High (Feature breakage)
- **Affected File**: `cli/flow.js`, line 867
- **Root Cause**:
  ```javascript
  850: const parts = line.split(/\s+/);
  851: const sub = parts[1] || '';
  ...
  867: } else if (sub === 'remove' && parts[1]) {
  868:   removeProvider(parts[1]);
  869:   console.error(`Provider removed`);
  ```
  For input `/provider remove test-prov`:
  - `parts[0]` = `'/provider'`
  - `parts[1]` = `'remove'` (`sub`)
  - `parts[2]` = `'test-prov'`
  The code passes `parts[1]` (`'remove'`) instead of `parts[2]`. `removeProvider('remove')` executes and the target provider is never deleted.
- **Reproduction**: Enter `/provider remove custom` in REPL. Output claims `Provider removed`, but `custom` remains in `.flow/providers.json`.
- **Impact**: Users cannot remove custom providers from the interactive REPL.

---

### BUG-03 (LOW/MEDIUM): Duplicate Dead-Code Block in `cli/flow.js`
- **Severity**: Low / Maintenance
- **Affected File**: `cli/flow.js`, lines 924–959
- **Root Cause**: An entire 36-line block `if (line.startsWith('/providers') || line.startsWith('/provider'))` is duplicated after `/download`. Because the first block at lines 849–874 always returns on matching inputs, lines 924–959 are 100% unreachable dead code. Furthermore, inside the duplicate block, `add` references `parts[1]` as name and `parts[2]` as baseUrl, exhibiting worse argument indexing.
- **Impact**: Code bloat, confusion during maintenance, dead code carrying buggy indexing.

---

### BUG-04 (HIGH): Documented Slash Commands Unhandled in Interactive REPL
- **Severity**: High (Broken user expectations & misleading error messages)
- **Affected File**: `cli/flow.js`, lines 788–1013
- **Root Cause**: The `/` help menu (lines 961–985), `/help` output, and tab-completion (`buildCompletions()`) advertise:
  - `/session`
  - `/history`
  - `/brain`
  - `/model <name>`
  - `/character <name>`
  - `/team list`, `/team add <char>`, `/team remove <char>`
  - `/routine`
  However, `handleLine(line)` has no handlers for any of these commands. Input falls through to line 1006 (`closestCommand`), producing circular error messages:
  `Unknown command. Did you mean /session? Use /help.`
- **Reproduction**: Enter `/session` or `/model gpt-4` or `/team list` in the REPL.
- **Impact**: Documented features fail completely; the CLI insults user intelligence by suggesting the exact command just entered.

---

### BUG-05 (HIGH): Undeclared `listModels` Throws Silent `ReferenceError` in Tab Completion
- **Severity**: High (Autocompletion failure)
- **Affected File**: `cli/flow.js`, line 431
- **Root Cause**:
  ```javascript
  430: try {
  431:   const models = listModels?.() ?? [];
  432:   for (const m of models) {
  433:     completions.add(`/model ${m}`);
  434:   }
  435: } catch { }
  ```
  `listModels` is never imported in `cli/flow.js`. In ESM strict mode, accessing an undeclared identifier with optional chaining (`listModels?.()`) throws `ReferenceError: listModels is not defined`. The empty `catch {}` block silences the error, resulting in model completion never functioning.
- **Reproduction**: Type `/model ` and press `<TAB>`.
- **Impact**: `/model` autocompletion is completely broken.

---

### BUG-06 (MEDIUM): Hardcoded Empty `chars = []` Stub in Tab Completion
- **Severity**: Medium (Missing functionality)
- **Affected File**: `cli/flow.js`, lines 414–417
- **Root Cause**:
  ```javascript
  414: const chars = [];
  415: for (const char of chars) {
  416:   completions.add(`/character ${char.name}`);
  417: }
  ```
  `chars` is hardcoded to an empty array. Character personas from `KNOWN_PERSONAS` or `TEAM_CHARACTERS` are never added.
- **Impact**: `/character <TAB>` autocompletion is completely non-functional.

---

### BUG-07 (MEDIUM): Complete Absence of File Path Tab Completion
- **Severity**: Medium (CLI usability gap)
- **Affected File**: `cli/flow.js`, lines 443–445
- **Root Cause**: The readline `completer` function only filters `buildCompletions()` (which contains only slash commands). No filesystem matching (`fs.readdir`) is performed when user input contains path characters (`./`, `/`, `../`, or following tools/commands).
- **Impact**: Users cannot autocomplete file paths in interactive sessions.

---

### BUG-08 (HIGH): Unhandled Exceptions on Corrupt / Oversized Sessions Crash CLI Boot
- **Severity**: High (Process crash on startup)
- **Affected Files**: `cli/flow.js`, line 342; `cli/agent.js`, lines 284–286
- **Root Cause**:
  ```javascript
  const history = shared ? shared.messages : values.session ? await loadSession(cwd, values.session) : [];
  ```
  This call to `loadSession` is not guarded by a `try/catch` block. If the target session file contains invalid JSON, exceeds 1MB (`stat.size > 1000000`), or has a CWD mismatch, `loadSession` throws an unhandled exception, terminating the CLI process before the prompt or execution can start.
- **Reproduction**:
  `echo "bad json" > .flow/test.json && node cli/flow.js --session test --prompt "hi"` -> Crashes with `SyntaxError`.
- **Impact**: Corrupted or large session files brick the CLI until manually deleted by the user.

---

### BUG-09 (MEDIUM): Double Read of Session on Startup
- **Severity**: Medium / Performance
- **Affected File**: `cli/flow.js`, lines 342 and 348
- **Root Cause**: Lines 342 and 348 both invoke `await loadSession(cwd, values.session)`. The file is statted, read, and JSON parsed twice on every session boot.
- **Impact**: Unnecessary I/O latency and duplicate file parsing.

---

### BUG-10 (MEDIUM): Missing `-v` / `--version` CLI Flags
- **Severity**: Medium (CLI convention failure)
- **Affected Files**: `cli/flow.js`, lines 223–230; `sword.mjs`, line 282
- **Root Cause**: Neither `flow.js` `parseArgs` options nor `sword.mjs` defines `-v` or `--version`.
- **Reproduction**: `node cli/flow.js -v` -> `Error: Unknown option '-v'`.
- **Impact**: Standard CLI invocation expected by users and package managers fails with exit code 1.

---

### BUG-11 (MEDIUM): `sword.mjs` Boots Full Daemon Stack on `--help`, `-h`, `--version`, `-v`
- **Severity**: Medium (Resource waste / High latency)
- **Affected File**: `sword.mjs`, lines 282–328, 553–587
- **Root Cause**: `sword.mjs` only intercepts specific subcommands (`mcp`, `routine`, `up`, `down`, `status`, etc.). Any unrecognized flags fall through to line 553, where Ollama, swordcli API, sword-server, and Vite web UI are booted before spawning `flow.js` with the flags.
- **Reproduction**: Run `node sword.mjs --help`. Notice service startup log lines before help text appears.
- **Impact**: 2–5 second latency and daemon startup for simple help or version queries.

---

### BUG-12 (MEDIUM): `sword help` Crashes with Positional Argument Error
- **Severity**: Medium (CLI convention failure)
- **Affected Files**: `sword.mjs`, line 553; `cli/flow.js`, line 223
- **Root Cause**: Running `sword help` passes `'help'` as a positional argument to `flow.js`. `flow.js` uses `parseArgs` with default `allowPositionals: false`, throwing:
  `Error: Unexpected argument 'help'. This command does not take positional arguments`.
- **Impact**: Standard UNIX command `sword help` crashes with exit code 1.

---

### BUG-13 (HIGH): Missing MCP Tool Dispatch Binding in `createTools()` (`run.mcp`)
- **Severity**: High (Tool failure)
- **Affected Files**: `cli/tools.js`, lines 663–721; `cli/agent.js`, lines 144–157
- **Root Cause**:
  In `cli/agent.js`:
  ```javascript
  const mcpDispatch = typeof execute?.mcp === 'function' ? execute.mcp : null;
  if (isMcpToolName(entry.name)) {
    if (!mcpDispatch) return { error: `Unknown tool: ${entry.name} (no MCP servers configured)` };
    return await mcpDispatch(entry.name, entry.args);
  }
  ```
  However, `createTools` in `cli/tools.js` returns `run` with `run.batch` and `run.checkpoint`, but never sets `run.mcp`. When the agent loop attempts to execute an MCP tool, `!mcpDispatch` evaluates to true, failing the call with `Unknown tool: ... (no MCP servers configured)`.
- **Impact**: MCP tool invocations in agent turns always fail even when MCP servers are fully configured and loaded.

---

### BUG-14 (HIGH): TUI Entrypoint Crashes with `ReferenceError: createRequire is not defined`
- **Severity**: High (Process crash)
- **Affected Files**: `cli/langgraph-agent.js`, line 18; `cli/tui.js`, line 401
- **Root Cause**:
  In `cli/langgraph-agent.js:18`:
  `const _require = createRequire(import.meta.url);`
  The file lacks `import { createRequire } from 'node:module';`.
  Furthermore, `cli/tui.js:401` directly calls `require('fs')` and `require('path')` inside an ES module.
- **Reproduction**: Run `node cli/tui.js`.
- **Impact**: Immediate startup crash of the alternative TUI interface.

---

### BUG-15 (MEDIUM): `mcp remove` Reports Success on Non-Existent Server
- **Severity**: Medium (Incorrect exit code & deceptive status)
- **Affected File**: `cli/mcpManage.js`, lines 157, 192–193
- **Root Cause**:
  ```javascript
  function removeServer(data, name) {
    ...
    const removed = delete c.map[name];
    return removed;
  }
  ```
  In JavaScript, `delete obj['nonexistent']` always evaluates to `true`. When configuration data uses an object map (the standard shape), `removeServer` always returns `true` even when `name` is not in `c.map`. `cmdRemove` prints `Removed MCP server "nonexistent"` and exits with code 0 instead of returning error code 1.
- **Reproduction**: Run `node cli/flow.js mcp remove definitely_not_there`. Exits 0 and prints removed message.
- **Impact**: Scripted management cannot detect missing server removals.

---

### BUG-16 (LOW/MEDIUM): Atomic Session Temp File Collision with `flag: 'wx'`
- **Severity**: Low / Race condition
- **Affected File**: `cli/agent.js`, line 295
- **Root Cause**:
  ```javascript
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify({ cwd, messages }), { mode: 0o600, flag: 'wx' });
  ```
  The exclusive write flag `'wx'` fails with `EEXIST` if the file already exists. If a prior process with the same PID was killed abruptly or if consecutive rapid writes occur, session saves fail with `EEXIST`.
- **Impact**: Unhandled exception during session save causing loss of unsaved messages.

---

### BUG-17 (LOW): Indefinite `ctrlCArmed` Latency Without Disarm Timer
- **Severity**: Low / Usability
- **Affected File**: `cli/flow.js`, lines 388, 1081
- **Root Cause**: `ctrlCArmed = true` is set when Ctrl+C is pressed at the prompt or to cancel a turn. There is no `setTimeout` to disarm it after 2–3 seconds. It only resets to `false` when a user enters a line of text. If a user cancels a line with Ctrl+C and hours later presses Ctrl+C again to clear a prompt, the session exits instantly.
- **Impact**: Accidental session termination.

---

### BUG-18 (LOW): Misleading Precedence Error for Empty `--prompt ""`
- **Severity**: Low / Error messaging
- **Affected File**: `cli/flow.js`, lines 232, 242
- **Root Cause**:
  `if (values.json && !values.prompt) throw new Error('--json requires --prompt');`
  Because `""` is falsy, passing `--prompt ""` triggers `--json requires --prompt` instead of `Prompt must not be empty`.
- **Impact**: Misleading error message for automation scripts passing empty arguments.

---

### BUG-19 (LOW): Redundant Duplicate Entries in Command Lists
- **Severity**: Low / Cleanliness
- **Affected Files**:
  - `cli/ui.js`, lines 192–204 (`KNOWN_COMMANDS`)
  - `cli/flow.js`, lines 396–401 (`slashCommands`)
- **Root Cause**: Arrays contain duplicate identical strings (`'undo'`, `'provider'`, `'help'`, `'clear'`, `'status'`, `'exit'`, `'quit'`, `'rag add'`, `'rag search'`).
- **Impact**: Redundant loop iterations and duplicate entries in completions.

---

### BUG-20 (LOW): Resumed Sessions Lose `archivedCount` Tracking
- **Severity**: Low / State loss
- **Affected File**: `cli/flow.js`, line 356
- **Root Cause**: `let archivedCount = 0;` is hardcoded at boot. Resuming an existing session that already has archived history fails to restore the counter from previous runs.
- **Impact**: `/status` omits archived history knowledge library counts.

---

## 5. Recommendations for Remediation

### Immediate Priority (Milestone 2 - Degraded-Provider Fix)
1. **Fix `cli/ui.js:186` and `character-flow/cli/ui.js:122`**:
   Replace `parts.unshift(escaped);` with `parts.push(escaped);`.
   Ensure fence block parsing does not mangle trailing code indices.
   Add regression test in `test/ui.test.js` verifying exact sequential order for strings with trailing text following inline code spans.

### High Priority (Milestone 3 - Slash Commands & Provider Fixes)
2. **Fix `/provider remove`**:
   In `cli/flow.js:867`, change `removeProvider(parts[1])` to `removeProvider(parts[2])`.
   In `cli/providers.js`, allow removal by either ID or name (`p.id === id || p.name === id`).
   Display provider IDs or names clearly in `/provider list`.
3. **Remove Dead Code**:
   Delete duplicate `/provider` block in `cli/flow.js:924–959`.
4. **Implement Missing REPL Slash Commands in `cli/flow.js:handleLine`**:
   - `/session`: Output active session ID, cwd, token count, and history length.
   - `/history`: Output recent conversation messages with role markers.
   - `/brain`: Output active persona brain details.
   - `/model <name>`: Switch active model or display current model if no argument.
   - `/character <name>`: Switch active character persona.
   - `/team list`, `/team add <char>`, `/team remove <char>`: Manage team member roster.
   - `/routine`: Forward subcommands to `runRoutineCommand(parts)`.

### High Priority (Milestone 4 - Tab Completion, Sessions & CLI Flags)
5. **Fix Tab-Completion**:
   - In `cli/flow.js:431`, replace undeclared `listModels` with dynamic models from backend or config.
   - Populate `chars` with `TEAM_CHARACTERS` for `/character <name>` autocompletion.
   - Add filesystem path autocompletion when typing `./`, `/`, `../`, or following file commands.
   - Deduplicate `slashCommands` and `KNOWN_COMMANDS`.
6. **Harden Session Loading & Saving**:
   - Wrap `await loadSession(cwd, values.session)` in a `try/catch` at boot; log warning and initialize clean session on corruption, oversized file, or CWD mismatch.
   - Remove duplicate `loadSession` call on line 348.
   - Use unique temporary filename (`${file}.${process.pid}.${Date.now()}.tmp`) or remove `'wx'` flag in `saveSession`.
   - Restore `archivedCount` by scanning history for `[archived-history]` stubs.
7. **Add `-v` / `--version` & Early Help Interception**:
   - In `cli/flow.js`, add `version: { type: 'boolean', short: 'v' }` to `parseArgs`.
   - In `sword.mjs`, intercept `--help`, `-h`, `help`, `--version`, `-v` at the very beginning to print output and exit without starting daemon processes.

### High Priority (Milestone 5 - Tool Routing & TUI Compatibility)
8. **Bind `execute.mcp` in `createTools()`**:
   In `cli/tools.js`, attach `run.mcp = (name, args) => dispatchMcpCall(...)` on the returned `run` function so `runTurn` can dispatch remote MCP tools.
9. **Fix TUI ESM Compatibility**:
   In `cli/langgraph-agent.js`, remove unused `createRequire` line.
   In `cli/tui.js`, replace `require('fs')` with ESM `existsSync` and `join`.
10. **Fix `mcp remove` Deletion Check**:
    In `cli/mcpManage.js:157`, verify property existence (`name in c.map`) before deleting to return accurate boolean status.
