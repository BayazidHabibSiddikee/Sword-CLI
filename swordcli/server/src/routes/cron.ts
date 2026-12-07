import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { sendOk, sendError } from '../lib/envelope.js';
import { runAgentTurn } from '../agent/loop.js';
import type { AgentSessionRow } from '../agent/types.js';
import { lockAgentSession, unlockAgentSession } from '../agent/session-lock.js';

interface ScheduledJob {
  id: string;
  title: string;
  prompt: string;
  cron_expr: string;
  timezone: string;
  workdir: string;
  session_id: string;
  enabled: number;
  last_run_key: string | null;
  created_at: string;
  updated_at: string;
}

const activeJobs = new Set<string>();
let scheduler: NodeJS.Timeout | null = null;

function fieldSet(source: string, min: number, max: number, sunday = false): Set<number> {
  const values = new Set<number>();
  for (const part of source.split(',')) {
    if (!part) throw new Error('Cron list contains an empty item');
    const segments = part.split('/');
    if (segments.length > 2) throw new Error('Invalid cron step syntax');
    const [rangePart, stepPart] = segments;
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step < 1) throw new Error('Cron steps must be positive integers');
    let start: number, end: number;
    if (rangePart === '*') { start = min; end = max; }
    else if (rangePart.includes('-')) {
      const pair = rangePart.split('-').map(Number);
      if (pair.length !== 2) throw new Error('Invalid cron range');
      [start, end] = pair;
    } else {
      start = Number(rangePart); end = stepPart === undefined ? start : max;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
      throw new Error(`Cron field must be between ${min} and ${max}`);
    }
    for (let value = start; value <= end; value += step) values.add(sunday && value === 7 ? 0 : value);
  }
  return values;
}

function parseCron(expression: string) {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error('Use a five-field cron expression: minute hour day month weekday');
  return {
    minute: fieldSet(fields[0], 0, 59),
    hour: fieldSet(fields[1], 0, 23),
    day: fieldSet(fields[2], 1, 31),
    month: fieldSet(fields[3], 1, 12),
    weekday: fieldSet(fields[4], 0, 7, true),
    dayWildcard: fields[2] === '*',
    weekdayWildcard: fields[4] === '*',
  };
}

function localMinute(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const y = get('year'), mo = get('month').padStart(2, '0'), d = get('day').padStart(2, '0');
  return {
    key: `${y}-${mo}-${d}T${get('hour').padStart(2, '0')}:${get('minute').padStart(2, '0')}`,
    minute: Number(get('minute')), hour: Number(get('hour')), day: Number(get('day')),
    month: Number(get('month')), weekday: weekdays[get('weekday')] ?? -1,
  };
}

export function matchesCron(expression: string, now: Date, timezone: string): boolean {
  const cron = parseCron(expression);
  const local = localMinute(now, timezone);
  const dayMatch = cron.day.has(local.day);
  const weekdayMatch = cron.weekday.has(local.weekday);
  const calendarMatch = cron.dayWildcard ? weekdayMatch : cron.weekdayWildcard ? dayMatch : dayMatch || weekdayMatch;
  return cron.minute.has(local.minute) && cron.hour.has(local.hour) && cron.month.has(local.month) && calendarMatch;
}

function safeTimezone(value: string): string {
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date()); return value; }
  catch { throw new Error('Timezone must be a valid IANA timezone, e.g. Asia/Dhaka'); }
}

function startRun(job: ScheduledJob): boolean {
  if (activeJobs.has(job.id) || !lockAgentSession(job.session_id)) return false;
  activeJobs.add(job.id);
  const db = getDb();
  db.prepare("UPDATE agent_sessions SET revision = revision + 1, updated_at = datetime('now') WHERE id = ?").run(job.session_id);
  const runId = Number(db.prepare(
    "INSERT INTO scheduled_job_runs (job_id, status) VALUES (?, 'running')"
  ).run(job.id).lastInsertRowid);
  void (async () => {
    let output = '';
    let error: string | null = null;
    try {
      const session = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(job.session_id) as AgentSessionRow | undefined;
      if (!session) throw new Error('Scheduled agent session no longer exists');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15 * 60 * 1000);
      timeout.unref();
      try {
        const summary = await runAgentTurn({
          session,
          userMessage: job.prompt,
          signal: controller.signal,
          includeMcp: false,
          toolsEnabled: false,
          onEvent: event => {
            if (event.type === 'token') output = (output + event.delta).slice(-100000);
            if (event.type === 'error') error = event.error;
          },
        });
        if (!summary && !error) error = 'Scheduled agent turn did not complete';
      } finally { clearTimeout(timeout); }
    } catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
    finally {
      db.prepare(`UPDATE scheduled_job_runs SET status = ?, output = ?, error = ?,
        finished_at = datetime('now') WHERE id = ?`)
        .run(error ? 'failed' : 'completed', output, error, runId);
      activeJobs.delete(job.id);
      unlockAgentSession(job.session_id);
    }
  })();
  return true;
}

function schedulerTick(): void {
  const now = new Date();
  const jobs = getDb().prepare('SELECT * FROM scheduled_jobs WHERE enabled = 1').all() as ScheduledJob[];
  for (const job of jobs) {
    try {
      if (!matchesCron(job.cron_expr, now, job.timezone)) continue;
      const key = localMinute(now, job.timezone).key;
      const result = getDb().prepare(`UPDATE scheduled_jobs SET last_run_key = ?, updated_at = datetime('now')
        WHERE id = ? AND enabled = 1 AND (last_run_key IS NULL OR last_run_key != ?)`)
        .run(key, job.id, key);
      if (result.changes === 1) startRun({ ...job, last_run_key: key });
    } catch (error) {
      console.error(`[cron] Skipping invalid schedule ${job.id}: ${(error as Error).message}`);
    }
  }
}

export function startCronScheduler(): void {
  if (scheduler) return;
  getDb().prepare(`UPDATE scheduled_job_runs SET status = 'interrupted',
    error = COALESCE(error, 'Scheduler restarted before this run completed'),
    finished_at = datetime('now') WHERE status = 'running'`).run();
  scheduler = setInterval(schedulerTick, 15000);
  scheduler.unref();
  schedulerTick();
}
export function stopCronScheduler(): void {
  if (scheduler) clearInterval(scheduler);
  scheduler = null;
}

export const cronRouter = Router();

const createSchema = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(12000),
  cron: z.string().trim().min(1).max(120),
  timezone: z.string().trim().min(1).max(100).default('Asia/Dhaka'),
  workdir: z.string().trim().min(1).max(4096),
});

cronRouter.get('/', (_req: Request, res: Response) => {
  const jobs = getDb().prepare(`SELECT j.*,
    (SELECT COUNT(*) FROM scheduled_job_runs r WHERE r.job_id = j.id) AS run_count,
    (SELECT status FROM scheduled_job_runs r WHERE r.job_id = j.id ORDER BY id DESC LIMIT 1) AS last_status
    FROM scheduled_jobs j ORDER BY j.created_at DESC`).all();
  sendOk(res, { jobs });
});

cronRouter.post('/', (req: Request, res: Response) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) { sendError(res, 400, parsed.error.errors.map(e => e.message).join(', ')); return; }
  const data = parsed.data;
  try {
    parseCron(data.cron);
    const timezone = safeTimezone(data.timezone);
    if (!path.isAbsolute(data.workdir) || data.workdir.includes('\0')) throw new Error('Working directory must be an absolute path');
    const workdir = path.resolve(data.workdir);
    fs.mkdirSync(workdir, { recursive: true });
    const db = getDb();
    const id = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    db.transaction(() => {
      db.prepare(`INSERT INTO agent_sessions
        (id, title, workdir, model, system_prompt, max_turns, tool_allow, tool_deny, shell_timeout_ms, character, voice)
        VALUES (?, ?, ?, NULL, NULL, 8, NULL, '[]', NULL, NULL, '')`)
        .run(sessionId, `Scheduled: ${data.title}`, workdir);
      db.prepare(`INSERT INTO scheduled_jobs
        (id, title, prompt, cron_expr, timezone, workdir, session_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(id, data.title, data.prompt, data.cron, timezone, workdir, sessionId);
    }).immediate();
    const job = db.prepare('SELECT * FROM scheduled_jobs WHERE id = ?').get(id);
    sendOk(res, { job }, 201);
  } catch (error) { sendError(res, 400, (error as Error).message); }
});

cronRouter.patch('/:id', (req: Request, res: Response) => {
  const id = req.params.id as string;
  const enabled = req.body?.enabled;
  if (typeof enabled !== 'boolean') { sendError(res, 400, 'enabled must be a boolean'); return; }
  const result = getDb().prepare("UPDATE scheduled_jobs SET enabled = ?, updated_at = datetime('now') WHERE id = ?")
    .run(enabled ? 1 : 0, id);
  if (!result.changes) { sendError(res, 404, 'Scheduled job not found'); return; }
  sendOk(res, { job: getDb().prepare('SELECT * FROM scheduled_jobs WHERE id = ?').get(id) });
});

cronRouter.post('/:id/run', (req: Request, res: Response) => {
  const job = getDb().prepare('SELECT * FROM scheduled_jobs WHERE id = ?').get(req.params.id as string) as ScheduledJob | undefined;
  if (!job) { sendError(res, 404, 'Scheduled job not found'); return; }
  if (activeJobs.has(job.id)) { sendError(res, 409, 'This job is already running'); return; }
  if (!startRun(job)) { sendError(res, 409, 'The agent session is already running'); return; }
  sendOk(res, { started: true });
});

cronRouter.get('/:id/runs', (req: Request, res: Response) => {
  const id = req.params.id as string;
  const exists = getDb().prepare('SELECT id FROM scheduled_jobs WHERE id = ?').get(id);
  if (!exists) { sendError(res, 404, 'Scheduled job not found'); return; }
  const runs = getDb().prepare('SELECT * FROM scheduled_job_runs WHERE job_id = ? ORDER BY id DESC LIMIT 50').all(id);
  sendOk(res, { runs });
});

cronRouter.delete('/:id', (req: Request, res: Response) => {
  const id = req.params.id as string;
  if (activeJobs.has(id)) { sendError(res, 409, 'Cannot delete a running job'); return; }
  const result = getDb().prepare('DELETE FROM scheduled_jobs WHERE id = ?').run(id);
  if (!result.changes) { sendError(res, 404, 'Scheduled job not found'); return; }
  sendOk(res, { deleted: id });
});
