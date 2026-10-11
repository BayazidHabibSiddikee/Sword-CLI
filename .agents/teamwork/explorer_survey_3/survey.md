# Comprehensive Survey Report: Provider Fallback, Error Handling, Tool Routing & Test Suite

**Surveyor**: explorer_survey_3  
**Date**: 2026-10-05  
**Target Codebase**: `/home/sword/Documents/Characters` (SwordCLI / character-flow)  
**Integrity Mode**: Read-Only Survey  

---

## Executive Summary

This survey provides a comprehensive investigation of four key subsystems of SwordCLI:
1. **The Degraded-Provider Text Glitch**: Identified the exact root cause, code location, and mechanism behind the garbled message ("then re-run sword") appearing at the start of degraded turn outputs.
2. **Provider Degradation & Fallback Architecture**: Traced provider detection at startup, per-turn resilience with retry/circuit-breaking, and the two-stage anonymous fallback chain (`g4f` -> direct free endpoints -> diagnostic offline notice).
3. **Tool Routing & Execution Error Handling**: Analyzed the execution pipeline from `runTurn` in `cli/agent.js` to `createTools` in `cli/tools.js` and `cli/executor.js`, covering parallel read segments, batched edits, sequential mutations, loop detection stop ladders, and MCP tool dispatch.
4. **Test Suite Structure & Test Execution Harnesses**: Cataloged the 330 passing tests across 50 files using the built-in Node.js test runner (`node:test`), examining mock strategies, process spawning harnesses, and CLI subcommand test patterns.
5. **Interactive REPL Quirks & Defect Inventory**: Documented unhandled slash commands advertised in `/` help and tab completion (`/session`, `/history`, `/brain`, `/model`, `/character`, `/routine`), duplicate code blocks, and missing method bindings.

---

## 1. The Degraded-Provider Text Glitch ("then re-run sword")

### 1.1 Symptom
When a primary provider request fails and all fallback providers fail (or when running offline), SwordCLI's interactive terminal output begins with the garbled string:
```text
  then re-run sword[SwordCLI: No provider available]

Your prompt: "..."
...
• Start the local stack: `./sword.mjs up`
```
Notice that `"  then re-run sword"` is missing from the end of `./sword.mjs up` and appears inverted at the very top of the output.

### 1.2 The Root Cause: Inverted Array Insertion in `markdownLite()`
- **Location**: `/home/sword/Documents/Characters/cli/ui.js`, lines 154–190 (specifically line 186).
- **Secondary Duplicate Location**: `/home/sword/Documents/Characters/character-flow/cli/ui.js`, line 122.

#### Code Analysis (`cli/ui.js` lines 154–190):
```javascript
export function markdownLite(text, interactive) {
  if (!text) return '';
  if (interactive) {
    let escaped = String(text);
    const parts = [];
    let i = 0;
    while (i < escaped.length) {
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
    parts.unshift(escaped); // <--- CRITICAL BUG: unshift instead of push!
    return parts.join('');
  }
  return safe(text);
}
```

#### Step-by-Step Execution Trace:
1. When `attemptFallback(prompt)` fails, it returns the error string from `cli/providerFallback.js` (lines 150–152):
   ```javascript
   return `[SwordCLI: No provider available]\n\nYour prompt: "${prompt}"\n\nNo LLM provider is reachable — all providers failed:\n${reason}\n\nWithout a working provider the agent CANNOT read files, write code, or run commands.\nRun \`sword doctor\` for an automated diagnosis and fix steps, or configure a provider:\n  • OPENAI_BASE_URL + OPENAI_API_KEY (any OpenAI-compatible endpoint)\n  • SWORDCLI_BASE_URL + SWORDCLI_TOKEN  (remote Sword backend)\n  • Start the local stack: \`./sword.mjs up\`  then re-run sword`;
   ```
2. In `cli/flow.js` line 777, in interactive mode:
   `console.log(markdownLite(res, true));`
3. `markdownLite` parses the string token by token:
   - For the first backtick span (`` `sword doctor` ``):
     `before` = text up to `` `sword doctor` ``, `inside` = `"sword doctor"`.
     `parts.push(before)` and `parts.push(formattedInside)`.
     `escaped` becomes `after` (everything after `"sword doctor`"`).
   - For the second backtick span (`` `./sword.mjs up` ``):
     `before` = text between the spans, `inside` = `"./sword.mjs up"`.
     `parts.push(before)` and `parts.push(formattedInside)`.
     `escaped` becomes `after`, which is: `"  then re-run sword"`.
   - The loop continues. There are no further backticks in `"  then re-run sword"`.
   - The loop terminates.
4. **The Glitch Occurs**:
   Line 186 executes: `parts.unshift(escaped);`
   `unshift()` prepends `"  then re-run sword"` to index 0 of `parts`!
   When `parts.join('')` is called, `"  then re-run sword"` is at the very front of the entire string instead of at the end!
5. **General Impact**:
   This bug affects **all** interactive text rendered by `markdownLite` whenever a string has inline backticks followed by trailing text:
   - Example: `markdownLite('You can run `npm test` to run the tests.', true)`
   - Produces: `" to run the tests.You can run `npm test`"`
6. **Why Existing Tests Missed It**:
   In `test/ui.test.js` lines 66–75:
   ```javascript
   test('markdownLite interactive mode highlights inline code and non-interactive uses safe', () => {
     const text = 'Use `cmd` to run';
     const interactive = markdownLite(text, true);
     assert.ok(interactive.includes('cmd'), 'content must be preserved');
     assert.ok(!interactive.includes('```'), 'uses single backticks, not fenced code');
   ```
   `interactive` was `" to runUse `cmd`"`, which still contained `"cmd"`. Because the test only asserted `.includes('cmd')` and did not verify string prefix, suffix, or exact equality, the bug slipped through undetected.

---

## 2. Provider Fallback & Error Handling Architecture

### 2.1 Provider Degradation Lifecycle

```
[Startup: configureSwordBackend]
   │
   ├─► Found Backend (:3001 or :3101) ──► useG4f = false (Primary Provider)
   └─► Failed / No Backend ────────────► useG4f = true (Startup Fallback, notice logged)

[Interactive / One-Shot Turn]
   │
   ▼
[runTurn(budgeted(resilient(request)))]
   │
   ├─► Success ──► Usage logged, checkpoint committed, output rendered
   │
   └─► Failure (HTTP 5xx, 429, timeout, network error, circuit open)
         │
         ├─► User Abort (Ctrl+C / AbortError)? ──► Re-throw, skip fallback
         │
         └─► Provider Error:
               │
               ├─► Save recovery session (.flow/recovery_<ts>.json)
               ├─► Log structured event: `[sword] {"event":"capability_lost", ...}`
               ├─► Log stderr notice: `\n[Degraded] Primary provider failed...`
               │
               ▼
         [attemptFallback(prompt)] in cli/providerFallback.js
               │
               ├─► 1. Try g4f client (timeout: 45s)
               │      └─► Success ──► Return text
               │
               ├─► 2. Try direct SWORD_FREE_FALLBACK_URL endpoints (timeout: 30s)
               │      └─► Success ──► Return text
               │
               └─► 3. All failed:
                      └─► Construct diagnostic string:
                          `[SwordCLI: No provider available]...`
```

### 2.2 Key Files and Functions
- **`cli/flow.js`**:
  - Lines 267–278: Startup fallback detection (`swordEnv._swordG4fFallback`).
  - Lines 461–481: `resilient(rawRequest)` wrapping with `withRetry` and `providerHealth`.
  - Lines 744–782: Catch block in `turn()`. Distinguishes `cancelled` from provider errors, emits structured `degradedTurn()` capability-lost event, logs `fallbackNotice()`, and calls `attemptFallback()`.
- **`cli/providerFallback.js`**:
  - `fallbackNotice()` (lines 40–46): User-facing warning stating the reply is CHAT-ONLY (no tools ran, no files read or changed).
  - `createG4fRequest()` (lines 87–103): Strips `tool_calls` and converts messages to assistant format for anonymous fallback.
  - `attemptFallback(prompt, opts)` (lines 105–153): Tries `g4f`, then `SWORD_FREE_FALLBACK_URL`, then returns the comprehensive no-provider diagnostic string.
- **`cli/providerRetry.js`**:
  - Implements exponential backoff + jitter for transient errors (429, 5xx, network drops).
  - Implements circuit breaker (`providerHealth`): tracks consecutive failures, opens breaker to fail fast when provider is completely down.
- **`cli/capability.js`**:
  - `DEGRADED_NOTICE`: Contract string byte-identical to `fallbackNotice()`.
  - `degradedTurn()`: Emits structured event `{ event: 'capability_lost', capability: 'tools', degraded: true, toolsUsed: false }`.

---

## 3. Tool Routing & Execution Error Handling

### 3.1 Execution Pipeline in `cli/agent.js` and `cli/executor.js`

1. **Step Loop & Call Partitioning**:
   - `runTurn({ messages, request, execute, maxSteps = 20, ... })`
   - For each step, if LLM returns `tool_calls`, `partitionCalls()` divides them into segments:
     - `readonly`: `list_files`, `read_file`, `search_files`, `fetch_web`, `web_search`, `read_pdf`, `task`, etc.
     - `batch`: consecutive mutating calls of the same type (`write_file` or `edit_file`).
     - `mutate`: mutating tools (`run_command`, `apply_patch`, `save_to_rag`).
2. **Parallel vs. Sequential Execution**:
   - `runReadonly()` runs read calls in parallel using `Promise.all` up to `maxParallel` concurrency (default 4, maximum 16).
   - `runMutation()` runs mutations strictly sequentially to prevent filesystem race conditions.
   - `run.batch()` in `cli/tools.js` handles multiple write/edit operations under a single user approval prompt and a single git snapshot checkpoint.
3. **Safety Gates & Approvals (`cli/tools.js`)**:
   - `grants` tracks approved tools (`tools` Set) and denied tools (`deniedTools` Set).
   - Approval prompt: `approve(proposal)` requests user confirmation.
   - Denied actions: If user denies, an explicit Error is returned: `"Action denied by user. NOT a tool or system failure — clarify with the user before retrying."`
   - Path traversal prevention: `checked(path)` enforces paths stay within project root and blocks symlinks and sensitive files (`.pem`, `.key`, `.db`, `node_modules`).
4. **Loop Detection & Recovery Ladder (`cli/executor.js`)**:
   - Tracks consecutive identical tool calls using `callKey(name, args)`.
   - Soft loop (consecutive identical failures >= 2): Injects recovery instruction without halting.
   - Hard loop (consecutive identical failures >= 3): Halts the turn, returns synthesized stop text to prevent infinite loops.
   - Repeat success (>= 5 identical successes): Injects guidance to avoid spinning.
   - `MISTAKE_LIMIT = 3`: After 3 consecutive failing steps, prompts model to adopt a different strategy.
5. **MCP Tool Routing**:
   - MCP tools are prefixed with `mcp__<server>__<tool>`.
   - `dispatchMcpCall` in `cli/mcp/dispatch.js` connects to MCP servers over stdio or SSE.
   - **Architectural Discrepancy Found**:
     - `cli/agent.js` line 144 checks: `const mcpDispatch = typeof execute?.mcp === 'function' ? execute.mcp : null;`
     - If `isMcpToolName(entry.name)` is true and `!mcpDispatch`, `agent.js` line 151 immediately returns `{ error: 'Unknown tool: ... (no MCP servers configured)' }`.
     - However, `createTools` in `cli/tools.js` returns `run` with `run.batch` and `run.checkpoint`, but NEVER defines `run.mcp`.
     - Direct calls to `run('mcp__...', args)` work because `tools.js` lines 670–675 dispatches them, but through `runTurn` in `agent.js`, the check on `execute.mcp` fails!

---

## 4. Test Suite Structure & CLI Test Harnesses

### 4.1 Test Runner & Environment
- **Framework**: Node.js built-in test runner (`node:test`) with `node:assert/strict`.
- **Command**: `npm test` executes:
  `node --experimental-test-module-mocks --test test/*.test.js`
- **Coverage Command**: `npm run test:coverage`:
  `node --experimental-test-module-mocks --test --experimental-test-coverage --test-coverage-include='cli/*.js' test/*.test.js`
- **Node Engine Requirement**: `>=22` (specified in `package.json`).
- **Current Status**: All 330 tests pass (duration: ~25.0s, 0 failures, 0 skipped).

### 4.2 Test Suite Organization (50 Test Files)

| Category | Test Files | Total Tests | Focus |
|---|---|:---:|---|
| **Core Agent & Loop** | `agent.test.js`, `executor.test.js`, `loop-detection.test.js`, `safety-gates.test.js`, `checkpoint.test.js`, `checkpoint-e2e.test.js`, `history-archive.test.js`, `budget.test.js`, `flow-budget.test.js` | 104 | Turn lifecycle, parallel execution, loop breaking, session checkpointing, context budgets |
| **CLI & Interface** | `flow-cli.test.js`, `cli.test.js`, `cli-mode.test.js`, `root-launcher.test.js`, `shared-cli.test.js`, `shared.test.js`, `ui.test.js`, `tui-persistence.test.js` | 42 | Argument parsing, flag exclusivity, JSON output, ANSI styling, UI banners, launcher wrapper |
| **Provider & Fallback** | `provider-fallback.test.js`, `provider-retry.test.js`, `capability.test.js`, `backend-config.test.js`, `model.test.js` | 37 | Fallback chains, timeouts, circuit breaker, exponential backoff, capability loss events |
| **Filesystem & Tools** | `cli-tools.test.js`, `cli-tools-extra.test.js`, `batch-edit.test.js`, `apply-patch.test.js`, `tools-atomic-write.test.js`, `sandbox.test.js`, `search-upgrade.test.js`, `session-diff.test.js`, `task-tool.test.js`, `team-aggregate.test.js`, `test-command.test.js`, `usage.test.js` | 74 | File IO, atomic writes, unified patch application, bubblewrap/firejail sandboxing, ripgrep fallback, usage accounting |
| **MCP Subsystem** | `mcp-manage.test.js`, `mcp-config.test.js`, `mcp-catalog.test.js`, `mcp-dispatch.test.js`, `mcp-tools-routing.test.js` | 30 | `mcp` CLI subcommand, config de-duplication, catalog namespacing, lazy SDK loading |
| **Web & Ecosystem** | `cli-web-fetch.test.js`, `web-search.test.js`, `cli-rag-pdf.test.js`, `routines.test.js`, `external-skills.test.js`, `skills-store.test.js`, `skill-injection.test.js` | 47 | DuckDuckGo web search, scraping, RAG PDF extraction, cron routines, external skills lockfile |
| **Integration & Invariants** | `phase1-invariants.test.js`, `phase3-integration.test.js`, `prompts-extras.test.js`, `marketing-video-render.test.js` | 10 | Cross-phase stability invariants, marketing-video mode |

### 4.3 Existing CLI Test Harnesses & Patterns
1. **Mock HTTP Server Harness**:
   - Used in `flow-cli.test.js`, `cli.test.js`, `cli-mode.test.js`, `root-launcher.test.js`.
   - Pattern:
     ```javascript
     const server = createServer(async (req, res) => {
       let body = '';
       for await (const chunk of req) body += chunk;
       res.setHeader('Content-Type', 'application/json');
       res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '...' } }] }));
     });
     server.listen(0, '127.0.0.1');
     await once(server, 'listening');
     t.after(() => server.close());
     ```
   - Passes `OPENAI_BASE_URL: \`http://127.0.0.1:${server.address().port}/v1\`` to the spawned CLI.
2. **Subprocess Execution Harness**:
   - Uses `child_process.spawn(process.execPath, [CLI, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env })`.
   - Collects stdout, stderr, and exit code.
   - Verifies flag validation, help text, JSON emission, and error handling.
3. **Subcommand Function Harness**:
   - `test/mcp-manage.test.js` and `test/routines.test.js` directly import `runMcpCommand(argv)` and `runRoutineCommand(argv)`.
   - Allows testing command-line subcommands without full process spawn overhead.

---

## 5. Additional Defect Inventory & High-Priority Bugs

During this survey, several other concrete issues were uncovered across the CLI and command dispatch layer:

### 5.1 Unhandled Slash Commands Advertised to Users
- **Location**: `cli/flow.js` lines 961–985 (the `/` command list) and lines 396–401 (`buildCompletions`):
  - Users are advertised: `/session`, `/history`, `/brain`, `/model <name>`, `/character <name>`, `/routine`, `/tasks`.
  - In `handleLine(line)` (lines 788–1013):
    - None of `/session`, `/history`, `/brain`, `/model`, `/character`, `/routine`, or `/tasks` are handled!
    - When a user enters `/model gpt-4`, execution falls through to line 1006:
      `Unknown command. Did you mean /model? Use /help.`
    - Because `model` is in `KNOWN_COMMANDS` in `cli/ui.js`, the CLI ironically suggests the exact command the user just typed!
  - In `cli/tui.js` (lines 233–310), `/model`, `/character`, `/tasks`, `/stats`, `/session` ARE implemented. But `cli/flow.js` (the main `sword` binary) is missing these implementations in `handleLine`.

### 5.2 Duplicate `/provider` Handler in `cli/flow.js`
- **Location**: `cli/flow.js`:
  - Lines 849–874 contain the first `/provider` handler block.
  - Lines 924–959 contain an almost identical, duplicate `/provider` handler block.
  - The second block is dead code because the first block always executes and returns.

### 5.3 Missing `execute.mcp` Binding on `createTools()`
- **Location**: `cli/agent.js` lines 144–157 vs `cli/tools.js` lines 670–721.
  - `agent.js` checks `execute.mcp(entry.name, entry.args)`.
  - `createTools` returns `run` with `run.batch` and `run.checkpoint`, but forgets to attach `run.mcp`.
  - Consequently, MCP tool calls in `runTurn` fail with `{ error: 'Unknown tool: ... (no MCP servers configured)' }`.

---

## 6. Recommendations for Remediation & Regression Testing

1. **Fix `markdownLite` in `cli/ui.js` and `character-flow/cli/ui.js`**:
   - Change `parts.unshift(escaped);` at line 186 of `cli/ui.js` to `parts.push(escaped);`.
   - Fix fence block slicing if needed so code blocks don't mangle text indices.
   - Add regression tests to `test/ui.test.js`:
     - Test text with backticks at start, middle, and end: `Run \`cmd\` then exit` -> verify `'then exit'` remains at the end.
     - Test exact provider fallback string: verify it does NOT start with `'then re-run sword'`.
2. **Implement or Clean Up Unhandled Slash Commands in `cli/flow.js`**:
   - Implement `/model <name>`, `/session`, `/history` in `handleLine` or remove them from completions and `/` listing.
   - Remove duplicate `/provider` block in `cli/flow.js`.
3. **Bind `execute.mcp` in `cli/tools.js`**:
   - Set `run.mcp = (name, args) => dispatchMcpCall(...)` on the returned `run` function.
4. **Automated Verification**:
   - Run `npm test` after each fix to ensure all 330 tests pass.
   - Add dedicated test cases for each defect in `test/ui.test.js`, `test/flow-cli.test.js`, and `test/mcp-tools-routing.test.js`.
