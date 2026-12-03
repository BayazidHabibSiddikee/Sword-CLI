// REST: providers, models, sessions, agent chat (SSE), CLI shared-mode compat.
import { Router } from 'express';
import path from 'node:path';
import { getDb } from '../db.js';
import { listProviders, addProvider, deleteProvider, listModels } from '../providers.js';
import { createSession, getSession, listSessions, deleteSession, runTurn, replaceMessages } from '../agent/loop.js';
import { toolDefs } from '../agent/tools.js';

export const api = Router();

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, error: { message, ...extra } });

// ---- providers ----
api.get('/providers', (req, res) => ok(res, { providers: listProviders().map(p => ({ ...p, api_key: p.api_key ? '***' : '' })) }));
api.post('/providers', (req, res) => {
  try { ok(res, { provider: { ...addProvider(req.body || {}), api_key: '***' } }, 201); }
  catch (e) { fail(res, 400, e.message); }
});
api.delete('/providers/:id', (req, res) => { deleteProvider(req.params.id); ok(res, { deleted: req.params.id }); });

// ---- models ----
api.get('/models', async (req, res) => { try { ok(res, { models: await listModels() }); } catch (e) { fail(res, 500, e.message); } });

// ---- tools ----
api.get('/tools', (req, res) => ok(res, { tools: toolDefs.map(t => ({ name: t.function.name, description: t.function.description })) }));

// ---- sessions ----
api.get('/sessions', (req, res) => ok(res, { sessions: listSessions() }));
api.post('/sessions', (req, res) => {
  try {
    const { title, workdir, model } = req.body || {};
    if (!workdir || typeof workdir !== 'string' || !path.isAbsolute(workdir)) return fail(res, 400, 'workdir must be an absolute path');
    ok(res, { session: createSession({ title, workdir, model }) }, 201);
  } catch (e) { fail(res, 400, e.message); }
});
api.get('/sessions/:id', (req, res) => {
  try { ok(res, { session: getSession(req.params.id) }); } catch (e) { fail(res, e.status || 500, e.message); }
});
api.delete('/sessions/:id', (req, res) => { deleteSession(req.params.id); ok(res, { deleted: req.params.id }); });

// ---- chat (SSE) ----
api.post('/sessions/:id/chat', async (req, res) => {
  const content = req.body?.content;
  if (typeof content !== 'string' || !content.trim() || content.length > 32000) return fail(res, 400, 'content must be 1..32000 chars');
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const emit = (ev) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`); };
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  const timer = setTimeout(() => abort.abort(), 300000); timer.unref?.();
  try {
    await runTurn({ sessionId: req.params.id, userMessage: content, model: req.body?.model, signal: abort.signal, onEvent: emit });
  } catch (e) { emit({ type: 'error', error: e.status === 404 ? 'session not found' : String(e?.message ?? e) }); }
  finally { clearTimeout(timer); res.end(); }
});

// ---- CLI shared-mode compatibility (character-flow cli/shared.js) ----
// The CLI's shared client wraps everything in { success, data } and expects:
//   PUT /sessions/:id/messages { messages, revision } -> { session }
//   GET /sessions/:id/context?q=...                    -> { context }
api.put('/sessions/:id/messages', (req, res) => {
  try {
    const { messages, revision } = req.body || {};
    if (!Array.isArray(messages)) return fail(res, 400, 'messages[] required');
    const current = getSession(req.params.id);
    if (Number.isSafeInteger(revision) && revision !== current.revision) {
      return fail(res, 409, `revision mismatch (have ${current.revision}, got ${revision}); reload the session`);
    }
    replaceMessages(req.params.id, messages);
    ok(res, { session: getSession(req.params.id) });
  } catch (e) { fail(res, e.status || 500, e.message); }
});

api.get('/sessions/:id/context', (req, res) => {
  try {
    const q = String(req.query.q || '').slice(0, 200);
    const rows = getDb().prepare(
      "SELECT content FROM messages WHERE session_id = ? AND role IN ('user','assistant') AND content LIKE ? ORDER BY id DESC LIMIT 20"
    ).all(req.params.id, `%${q}%`);
    ok(res, { context: rows.map(r => r.content).reverse().join('\n').slice(0, 14000) });
  } catch (e) { fail(res, e.status || 500, e.message); }
});

const PERSONAS = [
  { id: 'izuku', name: 'Izuku', role: 'Full-Stack & Systems Architect', specialty: 'TypeScript, Node.js, architecture, debugging' },
  { id: 'mahina', name: 'Mahina', role: 'UI/UX & Frontend Engineer', specialty: 'React, CSS systems, accessibility, design' },
  { id: 'muhan', name: 'Muhan', role: 'Backend & Database Specialist', specialty: 'SQLite, Postgres, APIs, performance' },
  { id: 'plastos', name: 'Plastos', role: 'CAD & Mechanical Designer', specialty: 'FreeCAD, 3D printing, tolerances, enclosures' },
  { id: 'monk', name: 'Monk Maecenas', role: 'Security & Pentest Auditor', specialty: 'AppSec, threat modeling, code auditing' },
  { id: 'prince', name: 'Prince Rishad', role: 'DevOps & Infrastructure', specialty: 'Docker, CI/CD, Linux, deployment' },
  { id: 'turing', name: 'Turing Voss', role: 'Algorithms & Math Solver', specialty: 'Differential equations, optimization, C++' },
  { id: 'sable', name: 'Sable Chen', role: 'Embedded & Firmware Engineer', specialty: 'STM32, ESP32, RTOS, hardware bring-up' },
  { id: 'ada', name: 'Ada Vance', role: 'Applied ML & RAG Engineer', specialty: 'Embeddings, FTS5, LangGraph, evals' },
  { id: 'kael', name: 'Kael Vector', role: 'Robotics & Control Systems', specialty: 'PID tuning, kinematics, ROS 2, mechatronics' },
];

// ---- personas & status ----
api.get('/personas', (req, res) => ok(res, { personas: PERSONAS }));
api.get('/status', (req, res) => {
  try {
    const providers = listProviders().length;
    const sessions = listSessions().length;
    ok(res, {
      status: 'ok',
      version: '1.0.0',
      uptimeSeconds: Math.floor(process.uptime()),
      counts: { providers, sessions, tools: toolDefs.length, personas: PERSONAS.length },
    });
  } catch (e) { fail(res, 500, e.message); }
});

// ---- missions (Phase 2/5) ----
// Reads .sword/missions/ from the connected session's workdir.
// Returns index metadata only — not full mission JSON.
api.get('/missions', async (req, res) => {
  try {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const missionsDir = path.join(process.cwd(), '.sword', 'missions');
    let index = {};
    try {
      const indexFile = path.join(missionsDir, 'index.json');
      index = JSON.parse(await fs.readFile(indexFile, 'utf8'));
    } catch { /* no missions yet */ }
    const missions = Object.entries(index).map(([id, meta]) => ({ id, ...meta }))
      .sort((a, b) => b.updatedAt?.localeCompare(a.updatedAt ?? '') ?? 0);
    ok(res, { missions });
  } catch (e) { fail(res, 500, e.message); }
});
