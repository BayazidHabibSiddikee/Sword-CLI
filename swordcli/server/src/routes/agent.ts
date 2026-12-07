/**
 * Agentic API — persistent sessions, tool-calling chat (SSE), tool catalog,
 * and MCP server config. Follows the sendOk/sendError envelope for
 * non-streaming routes (docs/agent-harness.md); chat is raw SSE so clients
 * can stream tokens + tool events live.
 *
 * The dashboard and the CLI talk to these endpoints unauthenticated on the
 * local host, matching every other /api/* route in this app.
 */
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { sendOk, sendError } from '../lib/envelope.js';
import { runAgentTurn } from '../agent/loop.js';
import { characterRoster } from '../agent/characters.js';
import { speak } from '../agent/voice.js';
import { catalogForSession } from '../agent/registry.js';
import { loadMcpConfig, saveMcpConfig, closeAllMcpClients, mcpConfigPath, type McpConfig } from '../agent/mcp-client.js';
import type { AgentSessionRow } from '../agent/types.js';
import { isAgentSessionBusy, lockAgentSession, unlockAgentSession } from '../agent/session-lock.js';

export const agentRouter = Router();

// ---- Session config validation -------------------------------------------

const stringOrNull = z.string().nullable().optional();
const sessionCreateSchema = z.object({
  title: z.string().optional(),
  workdir: z.string().min(1),
  model: stringOrNull,
  systemPrompt: stringOrNull,
  maxTurns: z.number().int().min(1).max(50).optional(),
  toolAllow: z.array(z.string()).nullable().optional(),
  toolDeny: z.array(z.string()).optional(),
  shellTimeoutMs: z.number().int().positive().nullable().optional(),
  character: stringOrNull,
  voice: z.string().optional(),
});

const sessionPatchSchema = z.object({
  title: z.string().optional(),
  workdir: z.string().min(1).optional(),
  model: stringOrNull,
  systemPrompt: stringOrNull,
  maxTurns: z.number().int().min(1).max(50).optional(),
  toolAllow: z.array(z.string()).nullable().optional(),
  toolDeny: z.array(z.string()).optional(),
  shellTimeoutMs: z.number().int().positive().nullable().optional(),
  character: stringOrNull,
  voice: z.string().optional(),
});

function resolveWorkdir(input: string): string {
  const resolved = path.resolve(input.trim());
  try {
    fs.mkdirSync(resolved, { recursive: true });
  } catch {
    // best effort; the tool layer will report real failures
  }
  return resolved;
}

function getSessionRow(id: string): AgentSessionRow | undefined {
  const row = getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(id);
  return row ? (row as AgentSessionRow) : undefined;
}

function publicSession(row: AgentSessionRow): Record<string, unknown> {
  return { ...row };
}

// ---- Sessions CRUD --------------------------------------------------------

agentRouter.post('/sessions', (req: Request, res: Response) => {
  const parsed = sessionCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.errors.map((e) => e.message).join(', '), { retryable: false });
    return;
  }
  const data = parsed.data;
  const id = crypto.randomUUID();
  const workdir = resolveWorkdir(data.workdir);

  const insert = getDb().prepare(`
    INSERT INTO agent_sessions
      (id, title, workdir, model, system_prompt, max_turns, tool_allow, tool_deny, shell_timeout_ms, character, voice)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  try {
    insert.run(
      id,
      data.title ?? null,
      workdir,
      data.model ?? null,
      data.systemPrompt ?? null,
      data.maxTurns ?? 10,
      data.toolAllow ? JSON.stringify(data.toolAllow) : null,
      JSON.stringify(data.toolDeny ?? []),
      data.shellTimeoutMs ?? null,
      data.character ?? null,
      data.voice ?? '',
    );
  } catch (err) {
    sendError(res, 500, (err as Error).message, { retryable: true, hint: 'Database write failed' });
    return;
  }
  res.status(201).json({ success: true, data: publicSession(getSessionRow(id)!) });
});

agentRouter.get('/sessions', (_req: Request, res: Response) => {
  const db = getDb();
  const sessions = db.prepare('SELECT * FROM agent_sessions ORDER BY updated_at DESC').all() as AgentSessionRow[];
  const messageCounts = db.prepare('SELECT session_id, COUNT(*) AS n FROM agent_messages GROUP BY session_id').all() as { session_id: string; n: number }[];
  const countMap = new Map(messageCounts.map((r) => [r.session_id, r.n]));
  const list = sessions.map((s) => ({ ...publicSession(s), messageCount: countMap.get(s.id) ?? 0 }));
  sendOk(res, { sessions: list, total: list.length });
});

agentRouter.get('/sessions/:id', (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) {
    sendError(res, 404, 'Agent session not found');
    return;
  }
  const db = getDb();
  const recent = db.prepare('SELECT * FROM agent_messages WHERE session_id = ? ORDER BY seq DESC LIMIT ?').all(
    session.id,
    50,
  ) as import('../agent/types.js').AgentMessageRow[];
  sendOk(res, { ...publicSession(session), recentMessages: recent.reverse() });
});

// Full transcript bridge used by the TUI. Both interfaces share agent_messages;
// optimistic revisions prevent a stale terminal from overwriting a web turn.
agentRouter.get('/sessions/:id/history', (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) { sendError(res, 404, 'Agent session not found'); return; }
  if (isAgentSessionBusy(session.id)) { sendError(res, 409, 'Agent session is currently running'); return; }
  const messages = getDb().prepare(
    'SELECT * FROM agent_messages WHERE session_id = ? ORDER BY seq ASC'
  ).all(session.id);
  sendOk(res, { session: publicSession(session), messages });
});

const historyMessageSchema = z.object({
  role: z.enum(['system', 'developer', 'user', 'assistant', 'tool']),
  content: z.union([z.string(), z.null()]).optional(),
  tool_calls: z.array(z.unknown()).optional(),
  tool_call_id: z.string().optional(),
  name: z.string().optional(),
}).passthrough();

agentRouter.put('/sessions/:id/history', (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) { sendError(res, 404, 'Agent session not found'); return; }
  if (isAgentSessionBusy(session.id)) { sendError(res, 409, 'Agent session is currently running'); return; }
  const parsed = z.object({
    revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
    messages: z.array(historyMessageSchema).max(2000),
  }).safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.errors.map((e) => e.message).join(', '), { retryable: false });
    return;
  }
  const { revision, messages } = parsed.data;
  if (Buffer.byteLength(JSON.stringify(messages), 'utf8') > 1024 * 1024) {
    sendError(res, 413, 'Session history exceeds 1MB', { retryable: false });
    return;
  }
  const db = getDb();
  const replace = db.transaction(() => {
    const current = getSessionRow(session.id);
    if (!current || current.revision !== revision) return false;
    db.prepare('DELETE FROM agent_messages WHERE session_id = ?').run(session.id);
    const insert = db.prepare(`
      INSERT INTO agent_messages (session_id, seq, role, content, tool_calls, tool_call_id, name)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    messages.forEach((message, index) => {
      const role = message.role === 'developer' ? 'system' : message.role;
      insert.run(
        session.id, index + 1, role, typeof message.content === 'string' ? message.content : '',
        message.tool_calls?.length ? JSON.stringify(message.tool_calls) : null,
        message.tool_call_id ?? null, message.name ?? null,
      );
    });
    db.prepare("UPDATE agent_sessions SET revision = revision + 1, updated_at = datetime('now') WHERE id = ?").run(session.id);
    return true;
  }).immediate();
  if (!replace) { sendError(res, 409, 'Session revision conflict; reload the latest history before saving'); return; }
  const updated = getSessionRow(session.id)!;
  const saved = db.prepare('SELECT * FROM agent_messages WHERE session_id = ? ORDER BY seq ASC').all(session.id);
  sendOk(res, { session: publicSession(updated), messages: saved });
});

agentRouter.patch('/sessions/:id', (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) {
    sendError(res, 404, 'Agent session not found');
    return;
  }
  if (isAgentSessionBusy(session.id)) {
    sendError(res, 409, 'Agent session is currently running');
    return;
  }
  const parsed = sessionPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.errors.map((e) => e.message).join(', '), { retryable: false });
    return;
  }
  const data = parsed.data;
  const db = getDb();
  const updates: string[] = [];
  const values: (string | number | null)[] = [];

  if (data.title !== undefined) { updates.push('title = ?'); values.push(data.title); }
  if (data.workdir !== undefined) { updates.push('workdir = ?'); values.push(resolveWorkdir(data.workdir)); }
  if (data.model !== undefined) { updates.push('model = ?'); values.push(data.model); }
  if (data.systemPrompt !== undefined) { updates.push('system_prompt = ?'); values.push(data.systemPrompt); }
  if (data.maxTurns !== undefined) { updates.push('max_turns = ?'); values.push(data.maxTurns); }
  if (data.toolAllow !== undefined) { updates.push('tool_allow = ?'); values.push(data.toolAllow ? JSON.stringify(data.toolAllow) : null); }
  if (data.toolDeny !== undefined) { updates.push('tool_deny = ?'); values.push(JSON.stringify(data.toolDeny)); }
  if (data.shellTimeoutMs !== undefined) { updates.push('shell_timeout_ms = ?'); values.push(data.shellTimeoutMs); }
  if (data.character !== undefined) { updates.push('character = ?'); values.push(data.character); }
  if (data.voice !== undefined) { updates.push('voice = ?'); values.push(data.voice); }

  if (updates.length > 0) {
    updates.push('revision = revision + 1');
    updates.push("updated_at = datetime('now')");
    db.prepare(`UPDATE agent_sessions SET ${updates.join(', ')} WHERE id = ?`).run(...values, session.id);
  }
  sendOk(res, publicSession(getSessionRow(session.id)!));
});

agentRouter.delete('/sessions/:id', (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) {
    sendError(res, 404, 'Agent session not found');
    return;
  }
  if (isAgentSessionBusy(session.id)) {
    sendError(res, 409, 'Cannot delete a running agent session');
    return;
  }
  const db = getDb();
  db.prepare('DELETE FROM agent_messages WHERE session_id = ?').run(session.id);
  db.prepare('DELETE FROM agent_sessions WHERE id = ?').run(session.id);
  sendOk(res, { deleted: session.id });
});

// ---- Chat (SSE) -----------------------------------------------------------

agentRouter.post('/sessions/:id/messages', async (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) {
    sendError(res, 404, 'Agent session not found');
    return;
  }
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content) {
    sendError(res, 400, '"content" (non-empty string) is required');
    return;
  }

  if (!lockAgentSession(session.id)) {
    sendError(res, 409, 'This agent session is already running in another interface');
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const emit = (ev: Record<string, unknown>): void => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };
  // Increment before execution so an open TUI snapshot cannot overwrite a
  // message that the web interface has just started processing.
  getDb().prepare("UPDATE agent_sessions SET revision = revision + 1, updated_at = datetime('now') WHERE id = ?").run(session.id);
  const abort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abort.abort();
  });

  try {
    await runAgentTurn({
      session: getSessionRow(session.id)!,
      userMessage: content,
      signal: abort.signal,
      includeMcp: false,
      toolsEnabled: false,
      onEvent: emit,
    });
  } catch (error) {
    emit({ type: 'error', error: (error as Error).message || 'Agent turn failed' });
  } finally {
    unlockAgentSession(session.id);
    if (!res.writableEnded) res.end();
  }
});

// ---- Local security-tool inventory -----------------------------------------
agentRouter.get('/security-tools', (_req: Request, res: Response) => {
  const inventory = [
    { name: 'nmap', binary: 'nmap', purpose: 'Network discovery and port scanning', authorization: 'active' },
    { name: 'nikto', binary: 'nikto', purpose: 'Web server configuration assessment', authorization: 'active' },
    { name: 'ffuf', binary: 'ffuf', purpose: 'Web content discovery', authorization: 'active' },
    { name: 'sslscan', binary: 'sslscan', purpose: 'TLS configuration analysis', authorization: 'passive' },
    { name: 'semgrep', binary: 'semgrep', purpose: 'Static application security testing', authorization: 'local' },
    { name: 'gitleaks', binary: 'gitleaks', purpose: 'Secret scanning in repositories', authorization: 'local' },
    { name: 'trivy', binary: 'trivy', purpose: 'Dependency and container vulnerability scanning', authorization: 'local' },
    { name: 'wireshark', binary: 'tshark', purpose: 'Packet capture and protocol analysis', authorization: 'local-network' },
    { name: 'yara', binary: 'yara', purpose: 'File and malware pattern matching', authorization: 'local' },
    { name: 'checksec', binary: 'checksec', purpose: 'Binary hardening inspection', authorization: 'local' },
    { name: 'radare2', binary: 'r2', purpose: 'Reverse engineering and binary analysis', authorization: 'local' },
  ].map(tool => {
    const found = spawnSync('which', [tool.binary], { encoding: 'utf8', timeout: 1500 });
    const executable = found.status === 0 ? found.stdout.trim().split('\n')[0] : null;
    return { ...tool, installed: Boolean(executable), executable };
  });
  sendOk(res, { tools: inventory, checkedAt: new Date().toISOString() });
});

// ---- Tool catalog -----------------------------------------------------------

agentRouter.get('/tools', (req: Request, res: Response) => {
  // Without a session id, use an empty allow/deny config.
  const sessionId = req.query.sessionId;
  const session = typeof sessionId === 'string' && sessionId ? getSessionRow(sessionId) : undefined;
  const config = session
    ? { tool_allow: session.tool_allow, tool_deny: session.tool_deny }
    : { tool_allow: null, tool_deny: '[]' };
  const tools = catalogForSession(config)
    .map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      source: t.source,
    }));
  sendOk(res, { tools });
});

// ---- Character roster -----------------------------------------------------

agentRouter.get('/characters', (_req: Request, res: Response) => {
  sendOk(res, { characters: characterRoster() });
});

agentRouter.post('/voice', async (req: Request, res: Response) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim()) {
    sendError(res, 400, '"text" is required');
    return;
  }
  const voice = typeof req.body?.voice === 'string' ? req.body.voice : 'en-gb';
  const say = req.body?.say !== false;
  const result = await speak(text.slice(0, 400), voice, { say });
  sendOk(res, { ...result });
});

// ---- MCP config -----------------------------------------------------------

const mcpServerSchema = z.object({
  name: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  env: z.record(z.string()).optional(),
  cwd: z.string().optional(),
});

const mcpConfigSchema = z.object({
  servers: z.array(mcpServerSchema).default([]),
});

agentRouter.get('/mcp', (_req: Request, res: Response) => {
  sendOk(res, { config: loadMcpConfig() });
});

agentRouter.put('/mcp', (req: Request, res: Response) => {
  const parsed = mcpConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.errors.map((e) => e.message).join(', '), { retryable: false });
    return;
  }
  saveMcpConfig(parsed.data as McpConfig);
  sendOk(res, parsed.data);
});

agentRouter.post('/mcp/reload', (_req: Request, res: Response) => {
  closeAllMcpClients();
  const config = loadMcpConfig();
  sendOk(res, { reloaded: config.servers.length, path: mcpConfigPath() });
});

// ---- Session-scoped catalog convenience -------------------------------------

agentRouter.get('/sessions/:id/tools', (req: Request, res: Response) => {
  const session = getSessionRow(req.params.id as string);
  if (!session) {
    sendError(res, 404, 'Agent session not found');
    return;
  }
  const tools = catalogForSession(session).map((t) => ({
    name: t.name,
    description: t.description,
    source: t.source,
  }));
  sendOk(res, { tools });
});
