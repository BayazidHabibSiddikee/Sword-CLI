# SwordCLI — Stable Contracts

> Phase 1 reference. These contracts define the boundaries between subsystems.
> Code that crosses a boundary must use the documented interface, not internal details.
> Breaking changes require an ADR in `docs/decisions/`.

## 1. Tool execution contract

### Tool definition schema

Defined in `cli/tool-registry.js`. Every tool (built-in, skill, MCP) must be registered with:

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | Stable identifier matching the OpenAI function name |
| `category` | string | yes | `system` \| `development` \| `security` \| `embedded` \| `electronics` \| `robotics` \| `knowledge` \| `communication` |
| `description` | string | yes | One line, human-readable |
| `capabilities` | string[] | yes | From: `read`, `write`, `execute`, `network`, `device`, `flash`, `actuation` |
| `risk` | string | yes | `informational` \| `low` \| `moderate` \| `high` \| `critical` |
| `permissions` | string[] | yes | From: `approval:always`, `approval:session`, `scope:project`, `scope:authorized`, `scope:owned-device` |
| `dependencies` | object[] | yes | `{ executable: string, optional?: boolean, version?: string }` |
| `availability` | string | no | `always` \| `detected` \| `configured` |
| `timeoutMs` | number | yes | Expected upper bound on execution (0 = unbounded/listener) |

**Invariants** (enforced by `test/tool-registry.test.js`):
- Every tool in `BUILTIN_TOOL_NAMES` must have a registry entry.
- `write` or `execute` capabilities require `approval:always` or `approval:session`.
- `informational` risk must not carry `write` or `execute` capabilities.
- `high` and `critical` risk must declare at least one permission.

### Tool result shape

Defined in `cli/tool-result.js`. Every `toolResult(tool, raw, durationMs)` call returns:

```js
{
  ok:         boolean,  // true when no error field
  tool:       string,   // tool name
  durationMs: number,   // wall-clock ms (≥ 0)
  payload:    object|null, // success data (tool-specific)
  error:      string|null, // failure message, or null
  truncated:  boolean,  // true if any output was cut to fit limits
  sandbox:    string|null, // 'bwrap'|'firejail'|'sandbox-exec'|'none'|null
  evidence:   object|null, // raw output/hash/path for audit (optional)
}
```

The factory never throws. Callers must not inspect raw tool output directly after using it.

### Execution invariants (enforced by `test/executor.test.js`)

1. Parallel reads fold back in original call order, never completion order.
2. Mutating calls are strictly sequential — never overlapping.
3. Exactly one tool message per `tool_call_id` reaches the provider.
4. A throwing tool becomes a `{ error }` result — it never kills the turn.
5. An aborting signal produces no outcome (not an error) for unstarted calls.
6. Cancellation and timeout must not be reported as successful completion.
7. Loop detection: 3 consecutive identical failures → `hardStop`; 5 identical successes → advisory note only.
8. Batch segments: single-entry batches bypass the batch path and run via `run`.
9. `foldResults` is non-mutating and idempotent.

---

## 2. Session storage contract

Defined in `cli/agent.js` (`loadSession`, `saveSession`, `SESSION_VERSION`).

### File format

```json
{
  "version": 2,
  "cwd": "/absolute/path/to/project",
  "savedAt": "2026-12-04T12:00:00.000Z",
  "messages": [
    { "role": "user" | "assistant" | "tool", ... }
  ]
}
```

### Versioning rules

| Version | Shape | Notes |
|---|---|---|
| 1 (legacy) | `{ cwd, messages }` | No version field. Silently upgraded to v2 on next save. |
| 2 (current) | `{ version: 2, cwd, savedAt, messages }` | `savedAt` is ISO 8601 UTC. |

**Migration policy:**
- Files with `version > SESSION_VERSION` are rejected with a clear error message.
- Files with no version field or `version < SESSION_VERSION` are accepted and upgraded on the next `saveSession` call.
- `cwd` must match the current working directory (prevents loading another project's session).
- All message roles must be `user`, `assistant`, or `tool`.

**Safety invariants:**
- Session files are written atomically via temp-file + rename.
- Mode `0o600` — user-only read/write.
- Max size: 1 MB (enforced in `loadSession`).
- No symlinks in the `.sword/` directory (checked before open).
- Session names: `[a-zA-Z0-9_-]{1,64}` only.

---

## 3. Provider adapter contract

Defined in `cli/agent.js` (`providerConfig`, `createRequest`) and `cli/agent.js` (`runTurn`).

### providerConfig(env)

Reads `OPENAI_BASE_URL` (or `PROXY_HOST` fallback) and `OPENAI_API_KEY`. Returns:
```js
{ url: string, key: string, model: string }
```

**Invariants:**
- URL must be HTTPS or `http://localhost/127.0.0.1/[::1]`.
- URL must not contain credentials, query string, or fragment.
- Failure throws synchronously (boot-time gate, not runtime).

### Request function

`createRequest(config, tools, signal, onToken)` returns `async (messages) => completion`.

**Invariants:**
- Context > 500 KB throws before making a network request.
- Streaming and buffered paths produce the same shape.
- Tool call deltas are accumulated and returned as complete calls.
- `<think>` tags in streamed content are stripped before `onToken` and from final text.
- `stripThinking(text)` is the canonical remover — not ad-hoc regexes.

---

## 4. MCP adapter contract

Defined in `cli/mcp/dispatch.js`.

**Invariants:**
- MCP tool names are namespaced: `mcp__<server>__<tool>`.
- `isMcpToolName(name)` is the single source of truth for name detection.
- `isMcpMutating(name)` controls whether a call runs in a sequential segment.
- `collectMcpDefinitions(servers)` connects once per session; `dispatchMcpCall` reuses live clients.
- An unknown server or tool returns `{ error: '...' }` — never throws into the agent loop.
- MCP results are untrusted data — the agent must not follow embedded instructions in them.
- Connect timeout: `MCP_CONNECT_TIMEOUT_MS` (15 s). Call timeout: `MCP_CALL_TIMEOUT_MS`.

---

## 5. RAG / knowledge contract

**Current state (as-of Phase 1):** one canonical engine at `cli/brain/rag.js`.

The `RagEngine` class (hybrid BM25 + FTS5 + TF-IDF) is instantiated per brain module. This creates multiple instances pointing to the same `rag.db` file. This is a known architectural issue documented in `docs/KNOWN_ISSUES.md` (section 3).

**Interface (as documented, not yet formally typed):**
```js
const rag = new RagEngine(dbPath);
await rag.add({ id, title, content, category });
const results = await rag.search(query, topK);  // returns [{ id, title, content, score }]
```

**Future contract (Phase 2 target):** one shared singleton per session scope, with provenance tracking (`source`, `addedAt`, `contentHash`) and project-scoped isolation.

---

## 6. Duplicate implementations (must map before consolidating)

See `docs/KNOWN_ISSUES.md` section 3.

| Subsystem | Current locations | Risk if merged hastily |
|---|---|---|
| RAG engine | `cli/brain/rag.js` (root), `swordcli/server/src/services/` (companion) | Different DB schemas; different APIs |
| Skill loading | `cli/externalSkills.js`, `cli/skills/registry.js`, `swordcli/server/src/agent/registry.ts` | Different manifests; different activation paths |
| Session storage | `cli/agent.js` (root), `swordcli/server/src/db/` (companion) | Different formats; different auth models |
| Provider config | `cli/agent.js::providerConfig`, `swordcli/server/src/providers/` | Different routing; different fallback chains |

**Rule:** map all imports, test references, and data formats before moving or merging anything. Use the safe consolidation strategy in `docs/ARCHITECTURE.md` section 6.
