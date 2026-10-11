# Handoff Report: Specification Mining & CLI Surface Survey

## 1. Observation

1. **Degraded-Provider Text Glitch in `cli/ui.js`**:
   - In `cli/ui.js`, lines 185–187:
     ```javascript
     185:     i++;
     186:   }
     187:   parts.unshift(escaped);
     188:   return parts.join('');
     ```
   - Running `node -e 'import("./cli/ui.js").then(({ markdownLite }) => console.log(markdownLite("Run \`sword doctor\` for help or \`./sword.mjs up\` then re-run sword", true)))'` produced verbatim:
     ```
      then re-run swordRun `sword doctor` for help or `./sword.mjs up`
     ```
   - Running `node -e 'import("./cli/ui.js").then(({ markdownLite }) => console.log(JSON.stringify(markdownLite("Use \`cmd\` to run", true))))'` produced verbatim:
     ```
     " to runUse `cmd`"
     ```

2. **Broken `/provider remove` Parameter Indexing in `cli/flow.js`**:
   - In `cli/flow.js`, lines 867–870:
     ```javascript
     867: } else if (sub === 'remove' && parts[1]) {
     868:   removeProvider(parts[1]);
     869:   console.error(`Provider removed`);
     ```
   - When a user inputs `/provider remove custom-1`, `parts` is `['/provider', 'remove', 'custom-1']`. `parts[1]` is `'remove'`. It calls `removeProvider('remove')` instead of `removeProvider(parts[2])`.
   - In `cli/providers.js`, line 37:
     ```javascript
     export function removeProvider(id) {
       const list = loadProviders().filter(p => p.id !== id);
       saveProviders(list);
       return list;
     }
     ```
     IDs are generated in `addProvider` as `${name}-${Date.now()}`. Thus, filtering for `p.id !== 'remove'` never removes the user's provider.

3. **Duplicate Dead Code in `cli/flow.js`**:
   - `if (line.startsWith('/providers') || line.startsWith('/provider'))` appears at lines 849–874 and is duplicated verbatim at lines 924–959. The second block is completely unreachable.

4. **Missing Handlers for Advertised Interactive Commands**:
   - In `cli/flow.js`, lines 961–985 list commands displayed when the user enters `/`:
     ```
       /team list      Show team members
       /team add <char>    Add character to team
       /team remove <char> Remove character from team
       /session        Session info
       /history        Conversation history
       /brain          Current character info
       /model <name>     Set model
       /character <name> Switch character
     ```
   - In `cli/flow.js`, lines 391–438 (`buildCompletions`):
     Tab completion generates completions for `/session`, `/history`, `/brain`, `/routine <subcommands>`, `/team <subcommands>`, and `/tasks`.
   - In `cli/flow.js`, lines 837–841:
     ```javascript
     if (line === '/team') {
       teamMode = !teamMode;
       console.error(chalk.cyan(`[System] Team mode is now ${teamMode ? 'ON' : 'OFF'}`));
       return;
     }
     ```
   - None of `/team list`, `/team add`, `/team remove`, `/session`, `/history`, `/brain`, `/model <name>`, `/character <name>`, or `/routine` are implemented in `handleLine`.
   - Testing `closestCommand` via node confirmed:
     - `/team list` produces: `Unknown command. Did you mean /team list? Use /help.`
     - `/session` produces: `Unknown command. Did you mean /session? Use /help.`
     - `/history` produces: `Unknown command. Did you mean /history? Use /help.`
     - `/brain` produces: `Unknown command. Did you mean /brain? Use /help.`
     - `/character` produces: `Unknown command. Did you mean /character? Use /help.`

5. **Missing `-v` and `--version` Flags**:
   - Running `node cli/flow.js -v` exited with code 1 and verbatim: `Error: Unknown option '-v'`.
   - Running `node cli/flow.js --version` exited with code 1 and verbatim: `Error: Unknown option '--version'`.
   - In `cli/flow.js` line 223, `parseArgs({ options: { ... } })` does not define `version` or `v`.

6. **Stack Service Startup on Help Flags in `sword.mjs`**:
   - In `sword.mjs`, lines 282–329 inspect `process.argv[2]`:
     `mcp`, `routine`, `up`, `down`, `status`, `logs`, `backend`, `api`, `web`, `doctor`, `agent-sessions`, `agent-tools`, `agent-models`, `agent-new`, `models`, `agent`.
   - Neither `--help`, `-h`, nor `help` is intercepted.
   - Running `./sword.mjs --help` executed line 553, printing:
     `[sword] ollama (skipped) · swordcli :3001 (already-running) · sword-server :3101 (ok) · web :3002 (already-running)`
     before invoking `cli/flow.js --help`.
   - Running `./sword.mjs help` printed the stack start message and then crashed with code 1:
     `Error: Unexpected argument 'help'. This command does not take positional arguments`.

7. **Validation Precedence on Empty Prompt**:
   - Running `node cli/flow.js --prompt "" --json` exited with code 1: `Error: --json requires --prompt`.
   - In `cli/flow.js` line 232: `if (values.json && !values.prompt) throw new Error('--json requires --prompt');`. Because `""` is falsy, it triggers the missing prompt check before line 242 (`if (values.prompt !== undefined && !values.prompt.trim()) throw new Error('Prompt must not be empty');`).

8. **Test Suite Status**:
   - Running `npm test` executed 330 tests across 50 test files. All 330 tests passed (`ℹ pass 330, ℹ fail 0`).

---

## 2. Logic Chain

1. From Observation 1, `markdownLite(text, true)` iterates through the input string extracting backtick segments. Segments before and inside inline code are pushed into `parts` (`parts.push(before)`, `parts.push(code)`). When the loop completes, whatever remains in `escaped` is placed into `parts` via `parts.unshift(escaped)`. In JavaScript, `Array.prototype.unshift()` inserts elements at the *beginning* (index 0) of the array, not the end.
   - Consequently, when `providerFallback.js:152` returns prose with code spans followed by ` then re-run sword`, that trailing string is unshifted to index 0, causing the output to start with ` then re-run swordRun \`sword doctor\`...`.
   - Therefore, changing `parts.unshift(escaped)` to `parts.push(escaped)` is the exact fix required to resolve the garbled fallback text.

2. From Observation 2, `parts` is generated via `line.split(/\s+/)`. For the command `/provider remove my-id`, `parts[0]` is `'/provider'`, `parts[1]` is `'remove'`, and `parts[2]` is `'my-id'`.
   - The code erroneously passes `parts[1]` to `removeProvider(parts[1])`.
   - Because `removeProvider` filters against `p.id !== id`, it looks for a provider whose ID equals `'remove'`, leaving the real provider untouched.
   - Changing `parts[1]` to `parts[2]` fixes this bug.

3. From Observation 3, the entire second block at lines 924–959 is identical in trigger (`line.startsWith('/providers') || line.startsWith('/provider')`) and can never execute because lines 849–874 always return. It is dead code and should be excised.

4. From Observation 4, `cli/ui.js` defines `KNOWN_COMMANDS` including `'session'`, `'history'`, `'brain'`, `'character'`, `'team list'`, etc., and `closestCommand()` uses this list.
   - In `flow.js`, when a command is entered that is not handled in `handleLine`, it calls `closestCommand(line)`.
   - Because these commands exist in `KNOWN_COMMANDS` but have no handler in `handleLine`, the CLI outputs `Unknown command. Did you mean /<cmd>? Use /help.`, directly echoing the user's input back as a suggestion.
   - To fix this, either handlers must be implemented in `handleLine` (matching parity with `tui.js`), or obsolete command listings must be cleanly removed from `HELP`, `/`, tab completion, and `KNOWN_COMMANDS`.

5. From Observation 5, standard CLI tools support `-v` and `--version`. Node's `parseArgs` in strict mode throws `ERR_PARSE_ARGS_UNKNOWN_OPTION` for any undeclared flag. Adding `version: { type: 'boolean', short: 'v' }` to `parseArgs` options in `flow.js` and intercepting it in `sword.mjs` will provide proper version reporting.

6. From Observation 6, `sword.mjs` handles stack lifecycle. Help requests (`--help`, `-h`, `help`) and version requests (`--version`, `-v`) do not require the backend database, Ollama, proxy server, or Vite server to be running. Intercepting these arguments prior to line 553 avoids launching unwanted background processes.

---

## 3. Caveats

- Background services (`sword-server` on port 3101 and `swordcli API` on port 3001) were active during portions of the survey to verify live model discovery, proxy routes, and provider fallback behavior.
- Only read-only operations were performed; no files outside `.agents/teamwork/spec_miner_survey_1/` were altered.
- Legacy `cli/tui.js` contains handlers for `/tasks`, `/stats`, and character switching (`/character`), but `tui.js` is marked deprecated in favor of `cli/flow.js`.

---

## 4. Conclusion

1. **Root Cause of Text Glitch Identified**: The garbled text glitch (`"then re-run sword"`) is 100% attributed to `parts.unshift(escaped)` on line 186 of `cli/ui.js` in `markdownLite()`.
2. **Key Bugs Cataloged**:
   - `cli/ui.js`: Line 186 `unshift` bug in `markdownLite`.
   - `cli/flow.js`: Broken `/provider remove` argument indexing (`parts[1]` instead of `parts[2]`).
   - `cli/flow.js`: Duplicate dead-code `/provider` block (lines 924–959).
   - `cli/flow.js`: Missing handlers for `/team list`, `/team add`, `/team remove`, `/session`, `/history`, `/brain`, `/model <name>`, `/character <name>`, and `/routine`.
   - `cli/flow.js`: Missing `-v` / `--version` flags.
   - `cli/flow.js`: `--prompt ""` empty string precedence error with `--json`.
   - `sword.mjs`: Spinning up full background stack on `sword --help` / `sword -h` and crashing on `sword help`.
3. **Artifacts Delivered**:
   - Survey Report: `/home/sword/Documents/Characters/.agents/teamwork/spec_miner_survey_1/survey.md`
   - Handoff Report: `/home/sword/Documents/Characters/.agents/teamwork/spec_miner_survey_1/handoff.md`

---

## 5. Verification Method

1. **Verify `markdownLite` glitch reproduction**:
   ```bash
   node -e 'import("./cli/ui.js").then(({ markdownLite }) => console.log(markdownLite("Run \`sword doctor\` for help or \`./sword.mjs up\` then re-run sword", true)))'
   ```
   *Expected Current Output*: Starts with `" then re-run swordRun \`sword doctor\`..."`.

2. **Verify missing `-v` / `--version`**:
   ```bash
   node cli/flow.js -v
   node cli/flow.js --version
   ```
   *Expected Current Output*: Exits with 1, `Error: Unknown option '-v'`.

3. **Verify `sword help` crash**:
   ```bash
   ./sword.mjs help
   ```
   *Expected Current Output*: Exits with 1, `Error: Unexpected argument 'help'`.

4. **Verify `/provider remove` parameter bug**:
   Inspect line 867 in `cli/flow.js`. Compare with `removeProvider` definition in `cli/providers.js`.

5. **Verify full test suite**:
   ```bash
   npm test
   ```
   *Expected Current Output*: 330 tests pass.
