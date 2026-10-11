# Milestone M5 Handoff Report: Tool Routing MCP & TUI Compatibility

## 1. Observation
- **MCP Tool Routing**: In `cli/agent.js:144-151`, `const mcpDispatch = typeof execute?.mcp === 'function' ? execute.mcp : null;` checked for an `.mcp` property on `execute`. However, `createTools()` in `cli/tools.js` did not define `run.mcp`, resulting in any model calls to namespaced MCP tools (`isMcpToolName`) failing with `Unknown tool: <tool> (no MCP servers configured)`.
- **MCP Remove Deletion Semantics**: In `cli/mcpManage.js:157`, `removeServer(data, name)` executed `const removed = delete c.map[name];`. In JavaScript, the `delete` operator evaluates to `true` when deleting non-existent properties on objects. Consequently, `sword mcp remove nonexistent` reported `Removed MCP server "nonexistent"` and exited with code 0 instead of reporting not found and returning exit code 1.
- **TUI & LangGraph Agent ESM Compatibility**:
  - `cli/langgraph-agent.js:18` called `const _require = createRequire(import.meta.url);` without importing `createRequire` from `'node:module'`, crashing with `ReferenceError: createRequire is not defined` whenever imported.
  - `cli/tui.js:401` called `require('fs').existsSync(require('path').join(...))` inside an ES module without importing `fs` or `path`, which would fail on `/session`.
  - `cli/skills/bridge.js:12` referenced `join(...)` while importing `import path from 'path';` without importing `join`.
- **Git Commit & Push**:
  - Commit Hash: `8ebd486`
  - Commit Message: `fix(tools): fix MCP tool routing, mcp remove validation, and TUI ESM compatibility`
  - Push Target: `origin/main` (`4703649..8ebd486 main -> main`)
- **Automated Test Results**:
  - Baseline: 356 tests passing.
  - Current: 365 tests passing, 0 failures, 0 skipped (`npm test` duration: ~6.7s).

## 2. Logic Chain
1. **MCP Dispatch Binding**:
   - In `cli/tools.js`, `createTools()` now binds `run.mcp = async (name, args) => ...` which delegates to `dispatchMcpCall(name, args, { servers: mcpServers, permit: mcpPermit, ... })` when `mcpServers` are provided, or returns `{ error: 'No MCP servers are configured...' }` when missing.
   - In `cli/agent.js`, `mcpDispatch` now resolves `typeof execute?.mcp === 'function' ? execute.mcp : (typeof execute === 'function' ? execute : null)`, properly routing model tool calls to `execute.mcp`.
2. **MCP Remove Server Validation**:
   - In `cli/mcpManage.js`, `removeServer` now explicitly checks `!c.map || !Object.prototype.hasOwnProperty.call(c.map, name)` when the shape is `'map'`, returning `false` if the server is not configured.
   - `cmdRemove` receives `false`, logs `"${name}" not found in ${target}` to stderr, and returns exit code 1.
3. **ESM Import Integrity**:
   - In `cli/langgraph-agent.js`, added `import { createRequire } from 'node:module';` and `const require = createRequire(import.meta.url); const _require = require;` (and updated corresponding files under `character-flow/`).
   - In `cli/tui.js`, added `import { existsSync } from 'node:fs';` and `import { join } from 'node:path';`, replacing inline `require('fs')` and `require('path')` calls on `/session` (and updated corresponding files under `character-flow/`).
   - In `cli/skills/bridge.js`, updated import to `import path, { join } from 'path';`.
4. **Automated Verification**:
   - Added `test/mcp-routing.test.js` covering `createTools` attachment of `run.mcp`, MCP error payload propagation without servers, and `runTurn` execution of remote MCP tools.
   - Added `test/tui-compatibility.test.js` validating clean ESM imports, absence of CommonJS `require` calls in `cli/tui.js`, `node --check` syntax validation, and live TUI subprocess startup and `/session` handling.
   - Enhanced `test/mcp-manage.test.js` to assert `removeServer(mapData, 'ghost') === false` and `runMcpCommand(['mcp', 'remove', 'nonexistent'])` exits with 1.

## 3. Caveats
- Remote MCP server execution requires `@modelcontextprotocol/sdk` to be installed if live server stdio transports are spawned; without the SDK, the dispatcher returns clean, model-visible error payloads as designed rather than crashing the process.
- `character-flow/tui.js` is an explicitly deprecated legacy stub that exits with code 1; its imports were nevertheless cleaned of CommonJS `require` calls to ensure uniform codebase hygiene.

## 4. Conclusion
All milestone requirements for Milestone M5 are complete. MCP tool routing is fully integrated and tested, `sword mcp remove` accurately validates existence and returns exit code 1 on non-existent servers, and TUI and LangGraph Agent modules are fully ESM-compliant and boot cleanly. All 365 tests pass with 0 failures, and all changes have been committed and pushed to remote `main`.

## 5. Verification Method
- **Syntax Check**:
  ```bash
  node --check cli/tui.js
  node --check cli/langgraph-agent.js
  node --check cli/tools.js
  node --check cli/mcpManage.js
  ```
- **New Regression Tests**:
  ```bash
  node --test test/mcp-routing.test.js
  node --test test/tui-compatibility.test.js
  node --test test/mcp-manage.test.js
  ```
- **Full Test Suite**:
  ```bash
  npm test
  ```
  Expected output: `tests 365, pass 365, fail 0`
- **Subprocess Interactive Check**:
  ```bash
  echo -e "/session\n/exit" | node cli/tui.js
  node cli/flow.js mcp remove definitely_not_there  # exits 1
  ```
