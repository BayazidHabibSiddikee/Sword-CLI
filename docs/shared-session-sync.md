# Shared Sessions: TUI + Web Synchronization

## Product contract

SwordCLI's terminal and browser UI are two interfaces to one user-owned session. The browser is not a second agent runtime. When a session is attached to a running TUI, the TUI process remains the execution owner; an authenticated dashboard can inspect history, submit work, and observe or control progress remotely.

Remote control is an intended product capability. The design must support a user signing in to the Sword dashboard and securely pairing one or more TUI devices. Each paired TUI device receives its own revocable device token. Remote access must not depend on exposing an unauthenticated local API or asking users to share their account password with a TUI device.

## Current state found in the repository

- `cli/shared.js` uses the authenticated `/api/sword/sessions` API for shared CLI session persistence.
- `swordcli/server/src/routes/sword.ts` owns a separate `sword_sessions`-style service, revision checks, and a text-only `/chat` endpoint.
- `swordcli/server/src/routes/agent.ts` owns a different `agent_sessions` store and runs the tool-capable server agent through SSE.
- `swordcli/client/src/pages/AgentPage.tsx` currently uses `/api/agent`, so the browser and `--shared` TUI do not share one session store or one execution owner.

Simply refreshing the browser or adding a WebSocket to the current endpoints will not solve this: the two interfaces currently address different session models and different execution paths.

## Target architecture

```text
TUI process (execution owner) <---- authenticated device channel ----> Sword service
       |                                                                  |
       | executes queued user messages                                    | canonical session store
       | writes assistant + tool events                                   | message/event log
       |                                                                  |
       +---------------------- outbound secure connection ----------------+
                                                                          |
                                                               authenticated dashboard
                                                                          |
                                                        remote browser: read, queue, control
```

### Session ownership

1. A session has one execution owner at a time.
2. In this first local mode, the attached TUI process is the owner.
3. The browser may read history, enqueue user messages, and observe events; it must not independently start another model run for an owned session.
4. If the owner is offline, the browser shows that the session is offline. Queued messages remain pending until the owner reconnects or the user cancels them.
5. A session lease/heartbeat expires after a bounded timeout. Reclaiming an expired lease must be explicit and atomic.
6. Remote dashboard actions are authorized against the signed-in account and the user's paired-device/session permissions; possession of a device token alone must not grant dashboard account access.

### Persistence and event model

Use one canonical session/message store for both interfaces. Preserve message roles, tool-call metadata, timestamps, and stable IDs. Add an append-only event stream with monotonically increasing per-session sequence numbers.

Minimum events:
- `message.queued`
- `message.started`
- `assistant.delta`
- `tool.started`
- `tool.completed`
- `message.completed`
- `message.failed`
- `session.owner`
- `session.heartbeat`

Every browser submission includes a client-generated idempotency key. Repeated submissions after a reconnect must return the original queued message rather than enqueueing duplicates.

### Live delivery

Prefer Server-Sent Events for browser event delivery because the browser primarily observes server-to-client events. Use authenticated writes for queueing messages and owner heartbeats. The TUI may use short polling/long polling for pending work initially; this avoids introducing a second persistent socket implementation into the terminal loop. Event sequence cursors allow either client to resume after disconnects without missing history.

For remote TUI devices, prefer an outbound, authenticated, TLS-protected connection to the Sword service/relay so users do not need to open inbound ports on their machines or expose the companion API directly to the public internet. The transport must support reconnect and event-cursor resumption. Keep the local loopback API available for same-machine use, but treat remote device traffic as a separate authenticated trust boundary.

### Security boundaries

- Dashboard users authenticate through the Sword account login; enforce account authorization on every remote session/device operation.
- Pair each TUI installation explicitly. Issue a unique, revocable per-device token with least-privilege scopes; store only a secure hash of the token server-side.
- Provide device naming, last-seen status, token rotation, and immediate revocation. Support short-lived one-time pairing codes and never put long-lived tokens in URLs or logs.
- Do not reuse dashboard passwords as device credentials. A device token must not grant access to unrelated account or dashboard functions.
- Use TLS for all remote traffic and an outbound device connection by default. Do not require users to expose an inbound port or bind the local companion API to a public interface.
- Keep the local companion API bound to loopback by default and preserve its local authentication.
- Validate account, paired-device, session ownership, and workdir permissions before accepting commands or returning session data.
- Never let a browser request choose arbitrary local filesystem paths or bypass the TUI's existing tool approval gates. Remote tool execution must follow the same approval policy as local TUI execution.
- Keep sessions private by default; make remote sharing/control an explicit account- and device-authorized action.
- Audit device pairing, remote session access, command submission, permission changes, token rotation, and revocation. Avoid logging token values or sensitive prompt contents.

## Migration plan

### Phase 1 — Canonical session contract
- Define the shared session/message/event types.
- Decide the canonical persistence model and migration strategy.
- Add ownership lease, event sequence, pending-message queue, and idempotency storage.
- Add database migrations and unit tests before changing either UI.

### Phase 2 — TUI becomes the execution owner
- Add a background event consumer to the TUI's shared-session lifecycle.
- While the interactive prompt is idle, consume queued browser messages and run them through the existing CLI turn/tool pipeline.
- Persist user, assistant, tool-call, and tool-result messages through the canonical store.
- Publish streaming deltas and tool lifecycle events.
- Preserve existing local sessions and CLI behavior; add device identity separately from session identity.

### Phase 3 — Web UI becomes a session client
- Replace the current `/api/agent` chat/session source for shared sessions with the canonical shared-session API.
- Show owner status, queued/running/completed states, and live assistant/tool events.
- Support reconnect/resume using event sequence cursors.
- Keep the browser from running a second agent for TUI-owned sessions.

### Phase 4 — Verification
- TUI message appears in web history without refresh.
- Web message is queued and executed by the background TUI.
- Tool calls/results and final responses appear in both interfaces in order.
- Disconnect/reconnect does not duplicate or lose messages.
- Two browser tabs cannot create concurrent executions.
- Owner crash releases its lease and leaves a recoverable session.
- Unpaired devices cannot read or control sessions.
- Revoking a device immediately blocks its next authenticated request/connection.
- Dashboard users cannot access sessions or devices outside their account permissions.
- Remote traffic is encrypted, and the TUI device initiates the connection without requiring an exposed inbound port.
- No local API route becomes reachable from the LAN by default.

## Non-goals for this phase

- Publicly exposing the local companion API or requiring inbound port forwarding.
- Sharing dashboard credentials with TUI devices.
- Multiple agents executing one session concurrently.
- A second independent browser-side agent runtime.
- Replacing the existing CLI tool execution and approval system.
