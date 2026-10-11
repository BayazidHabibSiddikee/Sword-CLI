# Comprehensive Survey Report: SwordCLI REPL & Session Handling

**Survey Date:** 2026-10-05  
**Surveyor:** explorer_survey_2 (Teamwork Explorer)  
**Target Codebase:** `/home/sword/Documents/Characters` (SwordCLI / character-flow CLI agent project)  
**Integrity Mode:** Development / Read-Only Investigation  

---

## 1. Executive Summary

SwordCLI (`bin/sword` -> `sword.mjs` -> `cli/flow.js`) is an agentic coding assistant featuring an interactive Read-Eval-Print Loop (REPL), tool execution with approval gates, context budget projection, message history archiving, and session persistence.

This deep forensic investigation explored four core surfaces:
1. **Interactive Slash Commands:** Implementation gaps, life-cycle, argument parsing flaws, and command discovery contradictions.
2. **Degraded-Provider Text Glitch:** Root cause tracing of the garbled output ("then re-run sword") observed during provider failures.
3. **Tab-Completion Logic:** Readline integration, missing imports throwing silent `ReferenceError`s, empty completion stubs, and complete absence of file path completion.
4. **Session Handling & Persistence:** Storage format, validation constraints, double-read on boot, startup crash vectors on corrupted/large files, write-exclusive race conditions, and session resume metadata loss.

### Critical Defect Summary Table

| Category | Issue | File & Line | Severity | Impact |
| :--- | :--- | :--- | :--- | :--- |
| **UI Formatting** | `parts.unshift(escaped)` reverses text order in `markdownLite` | `cli/ui.js:186` | **Critical** | Corrupts all markdown with inline backticks; causes degraded notice to start with `" then re-run sword"`. |
| **REPL Commands** | Missing implementations for advertised commands (`/session`, `/history`, `/brain`, `/model`, `/character`, `/team subcommands`) | `cli/flow.js:788-1013`, `cli/flow.js:961-985` | **High** | Typing advertised commands outputs: `"Unknown command. Did you mean /<cmd>? Use /help."` |
| **REPL Commands** | Duplicate `/provider` handler (dead code) and argument parsing bug in `/provider remove` | `cli/flow.js:849-874`, `cli/flow.js:924-959` | **High** | `/provider remove <id>` passes `'remove'` instead of ID, failing to delete target; duplicate dead code block. |
| **Tab Completion** | Undeclared `listModels` causes `ReferenceError` inside `completer` | `cli/flow.js:431` | **High** | Model autocompletion silently throws and never populates completions. |
| **Tab Completion** | `chars = []` hardcoded empty array | `cli/flow.js:414-417` | **Medium** | Character switching tab completion is completely dead. |
| **Tab Completion** | Missing File Path Completion | `cli/flow.js:443-447` | **Medium** | No path autocompletion when typing paths (e.g., `./`, `src/`, `/rag add <path>`). |
| **Session Handling** | Unhandled exception on corrupt/large (>1MB) session crashes CLI on boot | `cli/flow.js:342`, `cli/agent.js:284-286` | **High** | If a session file is corrupted, moved, or >1MB, the CLI process crashes immediately on startup. |
| **Session Handling** | Atomic save race condition with `flag: 'wx'` | `cli/agent.js:295` | **Medium** | Lingering PID `.tmp` file causes subsequent saves to throw `EEXIST`. |
| **Session Handling** | Lost `archivedCount` on session resume | `cli/flow.js:356` | **Medium** | Resuming a session with archived history resets `archivedCount` to 0, losing knowledge library stats. |
| **TUI Subsystem** | `createRequire is not defined` crashes `langgraph-agent.js` and `cli/tui.js` | `cli/langgraph-agent.js:18`, `cli/tui.js:8` | **High** | Running `node cli/tui.js` immediately crashes on startup with `ReferenceError`. |
| **Signal Handling** | `ctrlCArmed` latched indefinitely without expiration timer | `cli/flow.js:388`, `cli/flow.js:1081` | **Low** | Pressing Ctrl+C once, waiting minutes, and pressing Ctrl+C again exits the session abruptly. |

---

## 2. Interactive Slash Commands Investigation

### 2.1 The Two Interfaces: `flow.js` vs `tui.js`
The repository contains two interactive entry points:
- **`cli/flow.js` (Primary):** The active, production SwordCLI REPL launched by `sword` and `sword.mjs`. Handles tools, approvals, streaming, budget degradation, git checkpoints, and session diffing.
- **`cli/tui.js` (Legacy/Deprecated):** A secondary TUI labeled "Unified Character Flow TUI (Opencode-style replacement)". It is currently broken at import time due to a missing `createRequire` import in `cli/langgraph-agent.js`.

### 2.2 Comprehensive Command Audit (`flow.js:handleLine`)

Each command executed at the prompt is parsed by `handleLine(line)` (lines 788–1013 of `cli/flow.js`):

```
User Input
    │
    ├── /help ──────────────> Prints HELP constant + status/team hints
    ├── /status ────────────> Computes budget %, git diff, usage, skills, MCP, team consensus
    ├── /team ──────────────> Toggles boolean teamMode (ON/OFF)
    ├── /clear ─────────────> Clears history in-place; saves [] if session active
    ├── /provider(s) ───────> Lists or configures custom providers (has argument bug & dead code)
    ├── /models ────────────> Prints current provider model (does NOT list models)
    ├── /rag <sub...> ──────> Prints placeholder message ("use normal prompt")
    ├── /web ───────────────> Spawns local browser to SWORD_WEB_PORT
    ├── /download, /scrape ─> Runs fetchWebRendered from webFetch.js
    ├── /undo ──────────────> Calls checkpoint rollback for last turn
    ├── / ──────────────────> Prints full menu of "Available commands"
    └── /<unknown> ─────────> Calls closestCommand(line); prints "Did you mean /<match>?"
```

#### Detailed Breakdown of Implementations and Flaws:

1. **`/help` (Line 789):**
   - **Implementation:** `if (line === '/help') { console.error(HELP + ...); return; }`
   - **Flaws:** Strict exact match only. `/help <cmd>`, `/h`, or `help` are rejected.

2. **`/status` (Lines 790–836):**
   - **Implementation:**
     - Computes token projection via `projectRequest({ messages: history, tools: toolDefs })`.
     - Computes workspace git changes via `await sessionDiff({ cwd, snapshot: null, history, archivedCount })`.
     - Formats status line via `statusLine(...)` showing mode, model, cwd, session ID, revision, history count, and approval status.
     - Displays token spend, cost in USD, and `.flow/usage.jsonl` log path via `usage.session()`.
     - Displays MCP status, verified project skills, and team consensus summary.
   - **Flaws:** Synchronously formats output before printing to prevent readline input swallowing, but `sessionDiff` is not guarded by a `try/catch` block (unlike MCP and skills blocks below it).

3. **`/team` (Lines 837–840):**
   - **Implementation:** `if (line === '/team') { teamMode = !teamMode; ... }`
   - **Flaws:** Only toggles `teamMode`. Does NOT handle `/team list`, `/team add <char>`, or `/team remove <char>` even though:
     - `/` help text documents `/team list`, `/team add <char>`, `/team remove <char>`.
     - `KNOWN_COMMANDS` in `ui.js` includes `team list`, `team add`, `team remove`.
     - Tab completion suggests `/team list`, `/team add`, `/team remove`.
     - When the user runs `/team list`, `handleLine` falls through to line 1006 and reports:  
       `"Unknown command. Did you mean /team list? Use /help."`

4. **`/clear` (Lines 842–847):**
   - **Implementation:** Truncates `history.length = 0` in-place. If `shared`, calls `client.saveMessages(shared.id, [], shared.revision)`. If `values.session`, calls `saveSession(cwd, values.session, history)`.
   - **Behavior:** Clean and correct in-place mutation.

5. **`/provider` and `/providers` (Lines 849–874 and Lines 924–959):**
   - **Implementation:**
     - `sub === 'list' || sub === 'ls' || !sub`: Prints local, g4f, remote, and custom providers.
     - `sub === 'add'`: Reads `parts[2]` (name), `parts[3]` (baseUrl), `parts[4]` (apiKey), `parts[5]` (model).
   - **Critical Bug 1 (Argument Parsing in `remove`):**
     Line 867:
     ```javascript
     } else if (sub === 'remove' && parts[1]) {
       removeProvider(parts[1]);
       console.error(`Provider removed`);
     }
     ```
     `parts[0]` is `'/provider'`. `parts[1]` is `'remove'` (which is `sub`). `parts[2]` is the target ID!
     Passing `parts[1]` passes the literal string `'remove'` to `removeProvider(id)`! The target provider is NEVER removed.
   - **Critical Bug 2 (Duplicate Dead Code Block):**
     Lines 924–959 duplicate the entire `line.startsWith('/providers') || line.startsWith('/provider')` block with slightly different (and buggy) index assumptions (`parts[1]` as name, `parts[2]` as baseUrl). Because line 873 always returns, lines 924–959 are 100% unreachable dead code.
   - **Usability Gap:**
     In `/provider list`, providers are printed as:
     `custom  ${p.name} -> ${p.baseUrl} (model: ${p.model || 'default'})`
     The internal `p.id` (`${name}-${Date.now()}`) is never shown! The user is told to run `/provider remove <id>`, but has no way to know what the ID is. Furthermore, `removeProvider` in `cli/providers.js:38` only filters `p.id !== id` without checking `p.name !== id`.

6. **`/models` (Lines 875–878):**
   - **Implementation:** Prints only the current active model and how to configure it.
   - **Flaw:** Does not query the backend catalog (`/v1/models`), even though `sword.mjs models` and `cli/model.js:modelsUrl` exist.

7. **`/model <name>` (Unimplemented in `flow.js`):**
   - Listed in `/` help text (`/model <name> Set model`) and in `KNOWN_COMMANDS`.
   - Autocompleted by tab completion.
   - Completely missing from `handleLine`. Running `/model gpt-4` yields `"Unknown command. Did you mean /model? Use /help."`.

8. **`/character <name>` (Unimplemented in `flow.js`):**
   - Listed in `/` help text (`/character <name> Switch character`) and in `KNOWN_COMMANDS`.
   - Autocompleted by tab completion.
   - Completely missing from `handleLine`. Running `/character izuku` yields `"Unknown command. Did you mean /character? Use /help."`.

9. **`/session`, `/history`, `/brain` (Unimplemented in `flow.js`):**
   - All three are listed in `/` help text and in `KNOWN_COMMANDS`.
   - Completely missing from `handleLine`.
   - Running any of them triggers the `"Did you mean /<cmd>?"` paradox.

10. **`/web` (Lines 888–911 vs `/web <url>` in Line 974):**
    - `/` menu advertises `/web <url> Fetch web page`.
    - `handleLine` checks `if (line === '/web')` (exact match only), which opens the local web UI (`http://localhost:3002`) in the desktop browser via `open` / `xdg-open` / `cmd`.
    - If the user enters `/web https://example.com`, `line === '/web'` is false, falling through to unknown command. (Web fetching is implemented under `/download <url>` and `/scrape <url>`).

11. **`/undo` (Lines 987–1004):**
    - **Implementation:** Inspects `lastExecute?.checkpoint`. If pending, checks changed files via `checkpoints.changedSince(cwd, ctrl.snapshot)` and calls `ctrl.undo()`.
    - Resets `history.length = 0` to prevent LLM hallucinations about reverted code.
    - Robust and works as designed.

---

## 3. Degraded-Provider Fallback Text Glitch Root Cause Analysis

### 3.1 Observed Glitch
During provider failure or when running degraded turns without API keys, the CLI was observed producing garbled output starting with:
```
  then re-run sword[SwordCLI: No provider available]
```

### 3.2 Code Forensics: `cli/ui.js` & `cli/providerFallback.js`

1. In `cli/providerFallback.js:152`, when all LLM providers fail, `attemptFallback` returns:
   ```javascript
   return `[SwordCLI: No provider available]\n\nYour prompt: "${prompt}"\n\nNo LLM provider is reachable — all providers failed:\n${reason}\n\nWithout a working provider the agent CANNOT read files, write code, or run commands.\nRun \`sword doctor\` for an automated diagnosis and fix steps, or configure a provider:\n  • OPENAI_BASE_URL + OPENAI_API_KEY (any OpenAI-compatible endpoint)\n  • SWORDCLI_BASE_URL + SWORDCLI_TOKEN  (remote Sword backend)\n  • Start the local stack: \`./sword.mjs up\`  then re-run sword`;
   ```

2. In `cli/flow.js:777`, in interactive mode, this message is passed to `markdownLite`:
   ```javascript
   console.log(markdownLite(res, true));
   ```

3. Look at `markdownLite` in `cli/ui.js:154–188`:
   ```javascript
   export function markdownLite(text, interactive) {
     if (!text) return '';
     if (interactive) {
       let escaped = String(text);
       const parts = [];
       let i = 0;
       while (i < escaped.length) {
         if (escaped.slice(i, i + 3) === '```') { ... }
         if (escaped[i] === '`') {
           const close = escaped.indexOf('`', i + 1);
           if (close !== -1) {
             const before = escaped.slice(0, i);
             const inside = escaped.slice(i + 1, close);
             const after = escaped.slice(close + 1);
             parts.push(before);
             parts.push(`${chalk.dim('`')}${chalk.cyan(inside)}${chalk.dim('`')}`);
             i = 0;
             escaped = after;
             continue;
           }
         }
         i++;
       }
       parts.unshift(escaped); // <--- FATAL FLAW!
       return parts.join('');
     }
     return safe(text);
   }
   ```

### 3.3 The Mechanism of Corruption
Trace the execution step-by-step:
1. `parts.push(before)` appends the text before the backtick.
2. `parts.push(formattedCode)` appends the styled code.
3. `escaped` is reassigned to `after` (everything after the closing backtick).
4. When the loop encounters the final backtick expression (`` `./sword.mjs up` ``), `after` is `"  then re-run sword"`.
5. There are no further backticks in `"  then re-run sword"`. The while loop terminates.
6. Line 186 executes:
   ```javascript
   parts.unshift(escaped);
   ```
   **`unshift` inserts `"  then re-run sword"` at the FRONT (index 0) of the array!**
7. `parts.join('')` returns the trailing string prepended to the entire output!

### 3.4 Empirical Proof
Testing directly with node:
```bash
node -e "import('./cli/ui.js').then(m => console.log(JSON.stringify(m.markdownLite('Start \`cmd1\` middle \`cmd2\` end then re-run sword', true))))"
```
**Output:**
```json
" end then re-run swordStart `cmd1` middle `cmd2`"
```
The text is unequivocally scrambled.

### 3.5 Triple Backtick Fence Parsing Bug
In lines 161–170 of `cli/ui.js`:
```javascript
if (escaped.slice(i, i + 3) === '```') {
  const rest = escaped.slice(i + 3);
  const nl = rest.indexOf('\n');
  const block = nl === -1 ? '' : rest.slice(0, nl + 1);
  if (block) {
    parts.push('\n' + block);
    i += 6 + block.length;
    continue;
  }
}
```
Here, `escaped` is never sliced when a fenced code block begins, but `i` is incremented. If any inline backticks appear later, `before` will re-slice from `escaped.slice(0, i)`, duplicating previously processed content.
Empirical verification:
```bash
node -e "import('./cli/ui.js').then(m => console.log(JSON.stringify(m.markdownLite('Here is code:\n\`\`\`js\nconst x = 1;\n\`\`\`\nDone', true))))"
```
**Output:**
```
"Here is code:\n```js\nconst x = 1;\n```\nDone\njs\n\n\n"
```
The fence header `js` was duplicated at the end.

---

## 4. Tab-Completion Architecture & Edge Cases

### 4.1 Tab-Completion Implementation (`flow.js:makeInterface`)
Tab completion is registered via Node.js `readline.createInterface({ completer })` on lines 440–447:

```javascript
const iface = createInterface({
  input: process.stdin,
  output: process.stderr,
  completer: (line) => {
    const hits = buildCompletions().filter(c => c.startsWith(line));
    return [hits.length ? hits : [], line];
  }
});
```

### 4.2 Forensic Audit of `buildCompletions()` (Lines 393–438)

```javascript
const buildCompletions = () => {
  const completions = new Set();
  // Slash commands
  const slashCommands = [
    'help', 'clear', 'status', 'team', 'models', 'provider',
    'rag', 'web', 'download', 'scrape', 'undo', 'session',
    'history', 'brain', 'model', 'character', 'exit', 'quit',
    'undo', 'routine', 'provider', 'tasks'
  ];
  for (const cmd of slashCommands) completions.add(`/${cmd}`);
  
  // Routine subcommands
  const routineSubs = ['add', 'list', 'remove', 'schedule', 'run', 'help'];
  for (const sub of routineSubs) completions.add(`/routine ${sub}`);
  
  // Team subcommands
  const teamSubs = ['list', 'add', 'remove'];
  for (const sub of teamSubs) completions.add(`/team ${sub}`);
  
  // Character switching: no loadCharacters() API is available yet.
  const chars = [];
  for (const char of chars) {
    completions.add(`/character ${char.name}`);
  }
  
  // Routine names
  try {
    const routines = loadRoutines({ cwd });
    for (const r of routines.routines) {
      completions.add(`/routine run ${r.name}`);
      completions.add(`/routine schedule ${r.name}`);
      completions.add(`/routine remove ${r.name}`);
    }
  } catch { }
  
  // Model names
  try {
    const models = listModels?.() ?? [];
    for (const m of models) {
      completions.add(`/model ${m}`);
    }
  } catch { }
  
  return Array.from(completions).sort();
};
```

### 4.3 Defects Identified

1. **Undeclared `listModels` ReferenceError:**
   In line 431: `const models = listModels?.() ?? [];`.
   `listModels` is NEVER imported in `cli/flow.js`.
   In ECMAScript module strict mode, evaluating an undeclared identifier `listModels` throws:
   `ReferenceError: listModels is not defined`.
   Because of `try { ... } catch {}`, this error is caught silently on every tab press. Model autocompletion NEVER functions.
2. **Hardcoded Empty `chars` Array:**
   In lines 414–417, `chars` is an empty array `[]` (left as a stub in commit `a2ad45e`).
   Character names (`TEAM_CHARACTERS` from line 128 or `KNOWN_PERSONAS`) are never added. `/character <name>` completion is dead.
3. **Array Duplication:**
   In `slashCommands` (lines 396–401), `'undo'` and `'provider'` appear twice.
4. **Suggesting Commands Unsupported by `handleLine`:**
   Completes `/routine add`, `/routine list`, `/routine run <name>`, `/team list`, `/team add`, etc., but `handleLine` has no handler for `/routine` or `/team subcommands`.
5. **No File Path Tab Completion:**
   `completer` only filters `buildCompletions()`. If a user types `./`, `src/`, `/rag add `, or any file reference, `hits` is empty. No filesystem completion exists.
6. **Case Sensitivity & Whitespace Fragility:**
   `c.startsWith(line)` requires exact case and exact character alignment. Leading spaces (`  /status`) or uppercase (`/STATUS`) yield zero hits.

---

## 5. Session Handling, Persistence & Durability

### 5.1 Storage Architecture

SwordCLI supports three session models:

| Session Type | Storage Mechanism | Path / Destination | Concurrency Control |
| :--- | :--- | :--- | :--- |
| **Local Named Session** (`--session <name>`) | JSON file on disk | `<cwd>/.flow/<name>.json` (mode 0600) | Atomic rename; no file locking |
| **Shared Backend Session** (`--shared`) | REST API proxy | `http://127.0.0.1:3001/api/sword/sessions/:id` | Optimistic locking via integer `revision` (HTTP 409) |
| **Ephemeral Session** (default) | Process memory | In-memory `history` array | None (lost on process exit) |

### 5.2 Storage Format (`.flow/<name>.json`)

```json
{
  "cwd": "/home/sword/Documents/Characters",
  "messages": [
    { "role": "user", "content": "build the project" },
    { "role": "assistant", "content": "I will inspect package.json" },
    { "role": "tool", "tool_call_id": "call_123", "content": "{...}" }
  ]
}
```

### 5.3 Validation Invariants (`cli/agent.js:loadSession`)
In `cli/agent.js:272–289`:
- Name pattern: must match `/^[a-zA-Z0-9_-]{1,64}$/`.
- Symlink protections: `.flow` directory and `${name}.json` must NOT be symbolic links.
- File size cap: `stat.size > 1000000` (1MB limit) throws `Error('Unsafe session file')`.
- Working directory lock: `data.cwd !== cwd` throws `Error('Invalid session')`.
- Role validation: every message must have `['user', 'assistant', 'tool'].includes(m.role)`.

### 5.4 Defects & Edge Cases

1. **Startup Crash on Corrupt Session / CWD Mismatch (No Try/Catch):**
   In `cli/flow.js:342`:
   ```javascript
   const history = shared ? shared.messages : values.session ? await loadSession(cwd, values.session) : [];
   ```
   This top-level call in `main()` is NOT wrapped in a `try/catch` block.
   If:
   - The session file contains invalid JSON (corrupted by editor or crash),
   - The file exceeds 1,000,000 bytes,
   - The project was moved or opened from a symlinked path (`data.cwd !== cwd`),
   `loadSession` throws, and SwordCLI aborts with an unhandled exception before the REPL can start.
2. **Double Read on Startup:**
   Lines 342 and 348 both call `await loadSession(cwd, values.session)`. The file is read and JSON-parsed twice on boot.
3. **Atomic Save Race Condition with `flag: 'wx'`:**
   In `cli/agent.js:294–296`:
   ```javascript
   const temp = `${file}.${process.pid}.tmp`;
   await writeFile(temp, JSON.stringify({ cwd, messages }), { mode: 0o600, flag: 'wx' });
   await rename(temp, file);
   ```
   `flag: 'wx'` fails with `EEXIST` if `temp` already exists. If a prior process with the same PID crashed, or if rapid consecutive async saves occur, `writeFile` throws `EEXIST` and crashes the session save.
4. **Session Resume Loses `archivedCount`:**
   In `cli/flow.js:356`: `let archivedCount = 0;`.
   When a long session is resumed from disk, it may contain an `[archived-history]` stub message from a prior run. However, `archivedCount` is always initialized to 0. `/status` reports 0 archived turns, and subsequent archiving passes pass `archivedBefore = 0`, undercounting archived history in the stub.
5. **No Ephemeral Auto-Save:**
   When `--session` is omitted, no history is written to disk. If the user accidentally exits, the entire conversation is lost. (Only failed turns with completed tools write emergency `recovery_<timestamp>` sessions).
6. **Concurrent Access:**
   If two CLI instances run with `--session test` in the same cwd, they will clobber each other's changes via blind `rename(temp, file)` with no lockfile or version checking.

---

## 6. REPL UI / TUI Rendering & Signal Lifecycle

### 6.1 Readline Lifecycle & Prompt Rendering
- Prompt is printed via `ask(rl)` using `iface.question('\nsword> ')`.
- When stdin is closed or piping EOF, `flow.js:1053–1062` detects `!stdinUsable()` and polls every 250ms with a warning, preventing 100% CPU busy-looping.
- Assistant output streams to `process.stderr` in interactive mode so stdout remains clean for piping.

### 6.2 Signal Handling (Ctrl+C and Ctrl+D)

1. **Ctrl+D (EOF/EOT):**
   - Node >=22 rejects the pending readline question with `"Aborted with Ctrl+D"`.
   - `flow.js:1073` detects this via regex `/Ctrl\+D/i` and closes cleanly: `Session closed by Ctrl+D.`, exiting with code 0.
2. **Ctrl+C (SIGINT):**
   - **During active LLM / Tool turn:** `active.abort()` cancels the in-flight HTTP request or child process. The turn reports `Cancelled.` and the REPL prompt immediately re-appears. `ctrlCArmed = true`.
   - **At the prompt with text typed:** Sends `Ctrl+U` to readline to clear the line. Prints `(To exit, press Ctrl+C again or Ctrl+D)`. `ctrlCArmed = true`.
   - **At an empty prompt:** Prints `(To exit, press Ctrl+C again or Ctrl+D)`. `ctrlCArmed = true`.
   - **When armed (`ctrlCArmed === true`):** Prints `Session closed by Ctrl+C.` and exits cleanly.
3. **Signal Arming Latency Defect:**
   `ctrlCArmed` is reset to `false` ONLY at line 1081:
   ```javascript
   ctrlCArmed = false;
   const line = String(asked.value).trim();
   ```
   There is NO timer (e.g. 2-second window) to disarm `ctrlCArmed`. If a user presses Ctrl+C once, steps away, and hours later presses Ctrl+C at the prompt, the session exits instantly.

### 6.3 Tool Approval Interruption
During tool execution, when prompted:
`Allow? [y] once  [a] always allow this tool  [A] allow all writes/commands  [N] deny`
Pressing Ctrl+C aborts `active.signal`. Readline throws an `AbortError`, which is caught by line 568: `catch { return false; }`. The tool proposal is safely denied without crashing the process.

### 6.4 The Broken `cli/tui.js` Script
Running `node cli/tui.js` immediately crashes:
```
file:///home/sword/Documents/Characters/cli/langgraph-agent.js:18
const _require = createRequire(import.meta.url);
                 ^
ReferenceError: createRequire is not defined
```
Line 18 of `cli/langgraph-agent.js` lacks `import { createRequire } from 'node:module';`.
Furthermore, line 401 of `cli/tui.js` directly calls `require('fs')` and `require('path')` inside an ES module, which would throw a second `ReferenceError`.

---

## 7. Actionable Remediation Blueprint

To fix every bug identified above during subsequent implementation passes, the following changes should be applied:

### Fix 1: Correct `markdownLite` in `cli/ui.js`
- **Change `parts.unshift(escaped)` to `parts.push(escaped)`.**
- Correct the fence parsing logic to slice `escaped` when encountering ``` fences.

### Fix 2: Implement Missing Slash Commands in `cli/flow.js`
- Implement `/session`: Display session name, path, message count, and persistence status.
- Implement `/history`: Print recent conversation turns with formatted roles.
- Implement `/brain`: Print active character persona info and role.
- Implement `/model <name>`: Switch active model dynamically in `provider.model`.
- Implement `/character <name>`: Switch active character persona dynamically.
- Implement `/team list`, `/team add <char>`, `/team remove <char>` in `handleLine`.
- Implement `/routine` delegating to `runRoutineCommand` inside the REPL.

### Fix 3: Fix `/provider` Argument Parsing & Deduplicate in `cli/flow.js`
- Remove the duplicate dead-code block at lines 924–959.
- In line 867, change `removeProvider(parts[1])` to `removeProvider(parts[2])`.
- Update `cli/providers.js:removeProvider` to allow removal by either ID or name (`p.id === id || p.name === id`).
- In `/provider list`, display the provider ID or name clearly so the user knows what to pass to `remove`.

### Fix 4: Fix Tab-Completion in `cli/flow.js`
- Import `listModels` or extract models dynamically from `config` / `PREFERRED_MODELS`.
- Populate `chars` with `TEAM_CHARACTERS` (`['izuku', 'kael', ...]`) so `/character <name>` autocompletes.
- Add file path autocompletion: when input contains path characters (`./`, `/`, `../`, or follows `/rag add `), query `readdir` for matching filenames.
- Deduplicate `slashCommands` list.
- Trim leading whitespace and handle case-insensitivity in `completer`.

### Fix 5: Harden Session Handling in `cli/flow.js` & `cli/agent.js`
- Wrap `await loadSession(cwd, values.session)` on startup in a `try/catch`. On error (corrupt JSON, oversized file, cwd mismatch), log a clear warning and gracefully fall back to an empty/new session rather than crashing.
- Remove the redundant second `loadSession` call on lines 345–350.
- In `saveSession`, replace `flag: 'wx'` or generate a unique random temp filename (`${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`) to prevent `EEXIST` collisions.
- Restore `archivedCount` by scanning `history` for `[archived-history]` on startup.

### Fix 6: Signal Handling & TUI Cleanup
- Add a 2500ms timeout to reset `ctrlCArmed = false` so accidental exits do not occur after long idle periods.
- In `cli/langgraph-agent.js`, remove the unused `const _require = createRequire(...)` line.
- In `cli/tui.js:401`, replace `require('fs')` with ESM `existsSync` and `join`.

---
*Report compiled by explorer_survey_2.*
