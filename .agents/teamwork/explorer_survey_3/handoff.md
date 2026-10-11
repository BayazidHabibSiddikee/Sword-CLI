# Handoff Report: Provider Fallback, Error Handling, Tool Routing & Test Suite

**Agent**: explorer_survey_3  
**Role**: Teamwork Explorer (Read-Only Survey)  
**Parent Orchestrator Conversation ID**: `6cb63416-385c-4742-9765-9c8af2704093`  
**Working Directory**: `/home/sword/Documents/Characters/.agents/teamwork/explorer_survey_3`  
**Survey Report**: `/home/sword/Documents/Characters/.agents/teamwork/explorer_survey_3/survey.md`  

---

## 1. Observation

1. **The Glitch Text in Provider Fallback Construction**:
   - File: `/home/sword/Documents/Characters/cli/providerFallback.js`, lines 149–152:
     ```javascript
     const reason = errors.map(e => `- ${e.provider}: ${e.error}`).join('\n') || 'unknown';
     // No LLM is available. Be honest: without a working provider nothing can call tools,
     // read files or run commands. The old message falsely implied local tools still worked.
     return `[SwordCLI: No provider available]\n\nYour prompt: "${prompt}"\n\nNo LLM provider is reachable — all providers failed:\n${reason}\n\nWithout a working provider the agent CANNOT read files, write code, or run commands.\nRun \`sword doctor\` for an automated diagnosis and fix steps, or configure a provider:\n  • OPENAI_BASE_URL + OPENAI_API_KEY (any OpenAI-compatible endpoint)\n  • SWORDCLI_BASE_URL + SWORDCLI_TOKEN  (remote Sword backend)\n  • Start the local stack: \`./sword.mjs up\`  then re-run sword`;
     ```
   - Verbatim observation: The string ends with `Start the local stack: \`./sword.mjs up\`  then re-run sword`. The tail after the last inline code span is `"  then re-run sword"`.

2. **Rendering in Interactive Mode in `flow.js`**:
   - File: `/home/sword/Documents/Characters/cli/flow.js`, lines 773–778:
     ```javascript
     console.error(`\n${fallbackNotice()}`);
     const res = await attemptFallback(prompt);
     if (values.json) { console.log(JSON.stringify({ response: res, degraded: true, toolsUsed: false, sessionSaved: saved, retryAttempts: lost.retryAttempts, capability_lost: lost })); }
     else if (interactive) { console.log(markdownLite(res, true)); console.error(saved ? '\nActions completed before the failure are in the saved recovery session.' : ''); }
     else console.log(safe(res));
     ```
   - Verbatim observation: `markdownLite(res, true)` processes `res` before printing.

3. **Inverted Array Insertion in `markdownLite`**:
   - File: `/home/sword/Documents/Characters/cli/ui.js`, lines 183–187:
     ```javascript
         i++;
       }
       parts.unshift(escaped);
       return parts.join('');
     }
     ```
   - Verbatim test command run:
     ```bash
     node -e "import('./cli/ui.js').then(m => {
       const text = 'Run \`sword doctor\` for fix, or: \`./sword.mjs up\`  then re-run sword';
       console.log('OUTPUT:', JSON.stringify(m.markdownLite(text, true)));
     })"
     ```
   - Verbatim output:
     `OUTPUT: "  then re-run swordRun \`sword doctor\` for fix, or: \`./sword.mjs up\`"`
   - Verbatim test with `attemptFallback`:
     ```bash
     node -e "
     import('./cli/providerFallback.js').then(async pf => {
       import('./cli/ui.js').then(async ui => {
         const fallbackText = await pf.attemptFallback('test prompt', { g4fTimeoutMs: 1 });
         console.log('MARKDOWN_LITE:\n' + ui.markdownLite(fallbackText, true));
       });
     });"
     ```
   - Verbatim output starts with:
     ```text
       then re-run sword[SwordCLI: No provider available]

     Your prompt: "test prompt"
     ```

4. **Flawed Existing Unit Test**:
   - File: `/home/sword/Documents/Characters/test/ui.test.js`, lines 66–75:
     ```javascript
     test('markdownLite interactive mode highlights inline code and non-interactive uses safe', () => {
       const text = 'Use `cmd` to run';
       const interactive = markdownLite(text, true);
       assert.ok(interactive.includes('cmd'), 'content must be preserved');
       assert.ok(!interactive.includes('```'), 'uses single backticks, not fenced code');
     ```
   - Verbatim observation: `interactive` was `" to runUse \`cmd\`"`. Because `" to runUse \`cmd\`".includes('cmd')` is true, the test passed despite the string being inverted.

5. **Existing Test Suite Execution**:
   - Command: `npm test` (`node --experimental-test-module-mocks --test test/*.test.js`)
   - Verbatim output:
     ```text
     ℹ tests 330
     ℹ suites 0
     ℹ pass 330
     ℹ fail 0
     ℹ cancelled 0
     ℹ skipped 0
     ℹ todo 0
     ℹ duration_ms 25023.119891
     ```

6. **Unhandled Slash Commands in Interactive REPL**:
   - File: `/home/sword/Documents/Characters/cli/flow.js`, lines 961–985 lists `/session`, `/history`, `/brain`, `/model <name>`, `/character <name>`, `/routine`.
   - File: `/home/sword/Documents/Characters/cli/flow.js`, lines 396–401 (`buildCompletions()`) includes these in tab-completion.
   - File: `/home/sword/Documents/Characters/cli/flow.js`, lines 788–1013 (`handleLine`): has no handlers for `/session`, `/history`, `/brain`, `/model`, `/character`, `/routine`.
   - When entered, line 1007 triggers: `Unknown command. Did you mean /${suggest}? Use /help.`

7. **Missing MCP Dispatch Attachment**:
   - File: `/home/sword/Documents/Characters/cli/agent.js`, lines 144–157:
     `const mcpDispatch = typeof execute?.mcp === 'function' ? execute.mcp : null;`
     Returns `{ error: 'Unknown tool: ... (no MCP servers configured)' }` if `!mcpDispatch`.
   - File: `/home/sword/Documents/Characters/cli/tools.js`, lines 684–721: `createTools` defines `run.batch` and `run.checkpoint`, but never defines `run.mcp`.

---

## 2. Logic Chain

1. **From Observation 1, 2, and 3**:
   - Provider fallback error string ends with ``• Start the local stack: `./sword.mjs up`  then re-run sword``.
   - `flow.js` passes this string to `markdownLite(res, true)` in interactive mode.
   - In `markdownLite()`, as inline backtick spans are parsed, preceding segments and formatted code are appended to `parts` with `parts.push(...)`.
   - When all backtick spans are processed, the remaining text (`"  then re-run sword"`) is held in `escaped`.
   - At line 186 of `cli/ui.js`, `parts.unshift(escaped)` inserts this trailing text at index 0 of `parts`.
   - `parts.join('')` concatenates the array, placing `"  then re-run sword"` at the head of the entire message.
   - Therefore, `parts.unshift(escaped)` is the exact single-line root cause of the degraded-provider text glitch.

2. **From Observation 4**:
   - `test/ui.test.js` only checked whether `'cmd'` was included in `interactive`.
   - Because `' to runUse `cmd`'.includes('cmd')` evaluates to true, the test never caught the array inversion.

3. **From Observation 5**:
   - The test runner is Node.js's built-in `node:test` runner with `--experimental-test-module-mocks`.
   - All 330 tests currently pass, providing a baseline test harness that runs in ~25 seconds.

4. **From Observation 6**:
   - `cli/flow.js` displays commands in `/` help and autocompletes them in tab-completion (`buildCompletions()`), but `handleLine()` contains no switch/if branches for `/model`, `/session`, `/history`, `/brain`, `/character`, or `/routine`.
   - When a user enters `/model gpt-4`, the fallback matcher in line 1007 ironically responds: `Unknown command. Did you mean /model? Use /help.` because `model` is present in `KNOWN_COMMANDS`.

5. **From Observation 7**:
   - `agent.js` delegates MCP calls to `execute.mcp`.
   - `tools.js` omitted assigning `run.mcp`, breaking MCP tool execution when invoked from `runTurn`.

---

## 3. Caveats

- **Scope Boundary**: This investigation was strictly read-only. No source files or test files were modified during this pass.
- **Repository Duplication**: The repository contains both root `cli/` and a nested directory `character-flow/cli/` (an older snapshot). The active npm scripts and Git commits operate on root `cli/` and `test/`. Both contain the `markdownLite` glitch, but root `cli/` is the live entrypoint.
- **Backend Running State**: The survey ran without starting the background servers (`sword.mjs up` / `swordcli/server` on `:3001` or `sword-server` on `:3101`), which allowed validating the exact offline fallback flow under natural failure conditions.

---

## 4. Conclusion

1. **Root Cause**:
   - The "then re-run sword" text glitch is caused by `parts.unshift(escaped);` at line 186 of `/home/sword/Documents/Characters/cli/ui.js` (and line 122 of `/home/sword/Documents/Characters/character-flow/cli/ui.js`). Replacing `unshift` with `push` immediately resolves the glitch and restores correct text ordering across all interactive CLI output.
2. **Provider Fallback & Error Architecture**:
   - Fallback is cleanly separated into startup detection (`swordEnv._swordG4fFallback`), per-turn retry and circuit breaking (`withRetry` in `providerRetry.js`), structured capability loss events (`degradedTurn` in `capability.js`), and anonymous text generation (`attemptFallback` in `providerFallback.js`).
3. **Tool Routing & Error Handling**:
   - The architecture partitions tools into parallel reads, batched edits, and sequential mutations, with robust loop stop ladders (soft loop >= 2, hard loop >= 3, step failures >= 3). However, `run.mcp` must be bound to `execute` in `createTools` so MCP calls can route through `runTurn`.
4. **Test Suite & Tooling**:
   - The test suite uses the native Node.js test runner (`node:test`) across 50 test files with 330 passing tests. Existing CLI tests use ephemeral `node:http.createServer` instances and `child_process.spawn`.
5. **Interactive REPL Fixes Needed**:
   - Wire missing slash commands (`/model`, `/session`, `/history`, `/routine`) into `handleLine` or clean up help and tab completions, and remove duplicate `/provider` handler in `flow.js`.

---

## 5. Verification Method

To independently verify these findings:

1. **Verify `npm test` Baseline**:
   ```bash
   cd /home/sword/Documents/Characters
   npm test
   ```
   *Expected*: All 330 tests pass.

2. **Reproduce the Text Glitch**:
   ```bash
   cd /home/sword/Documents/Characters
   node -e "
   import('./cli/ui.js').then(m => {
     console.log('INVERTED:', JSON.stringify(m.markdownLite('Start \`./sword.mjs up\`  then re-run sword', true)));
   });"
   ```
   *Observation*: Outputs `"  then re-run swordStart \`./sword.mjs up\`"`, proving that `unshift` inverts the string tail to the head.

3. **Verify the Proposed Fix**:
   ```bash
   node -e "
   const parts = ['Start ', '\`./sword.mjs up\`'];
   const tail = '  then re-run sword';
   parts.push(tail);
   console.log('CORRECTED:', JSON.stringify(parts.join('')));
   "
   ```
   *Observation*: Outputs `"Start \`./sword.mjs up\`  then re-run sword"`.

4. **Verify Missing `/model` in `flow.js`**:
   Inspect `/home/sword/Documents/Characters/cli/flow.js` lines 788–1013 to confirm `handleLine` has no check for `line.startsWith('/model')`.
