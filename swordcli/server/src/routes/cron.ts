import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { sendError, sendOk } from '../lib/envelope.js';
import {
  abortCronRun,
  isValidTimeZone,
  isCronRunActive,
  localDateTimeToUtc,
  nextOccurrence,
} from '../services/cron-scheduler.js';

export const cronRouter = Router();

interface CronJobRow {
  id: string;
  title: string;
  prompt: string;
  workdir: string;
  schedule_type: 'once' | 'recurring';
  cron_expression: string | null;
  run_at: string | null;
  timezone: string;
  next_run_at: string;
  status: string;
  model: string | null;
  created_at: string;
  updated_at: string;
  last_run_at: string | null;
}

const onceSchedule = z.object({
  scheduleType: z.literal('once'),
  runAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/),
});
const recurringSchedule = z.object({
  scheduleType: z.literal('recurring'),
  cronExpression: z.string().trim().min(9).max(100),
});

const createJobSchema = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(10_000),
  workdir: z.string().trim().min(1).max(2000),
  timezone: z.string().trim().min(1).max(100),
  model: z.string().trim().max(200).nullable().optional(),
  schedule: z.discriminatedUnion('scheduleType', [onceSchedule, recurringSchedule]),
});

function getJob(id: string): CronJobRow | undefined {
  return getDb().prepare('SELECT * FROM cron_jobs WHERE id = ?').get(id) as CronJobRow | undefined;
}

function validateWorkdir(input: string): string | null {
  const resolved = path.resolve(input);
  try {
    if (!fs.statSync(resolved).isDirectory()) return null;
  } catch {
    return null;
  }
  return resolved;
}

function validateCronExpression(expression: string, timezone: string): string | null {
  try {
    if (expression.split(/\s+/).length !== 5) return 'Use a five-field cron expression (minute hour day month weekday)';
    nextOccurrence({
      schedule_type: 'recurring',
      cron_expression: expression,
      run_at: null,
      timezone,
    });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function latestRuns(jobId: string, limit: number, offset = 0): unknown[] {
  return getDb().prepare(`
    SELECT id, job_id, agent_session_id, status, output, error,
      started_at, finished_at, duration_ms, created_at
    FROM cron_runs
    WHERE job_id = ?
    ORDER BY started_at DESC
    LIMIT ? OFFSET ?
  `).all(jobId, limit, offset);
}

cronRouter.get('/jobs', (_req: Request, res: Response) => {
  const jobs = getDb().prepare(`
    SELECT j.*,
      (SELECT COUNT(*) FROM cron_runs r WHERE r.job_id = j.id) AS run_count
    FROM cron_jobs j
    ORDER BY j.created_at DESC
  `).all();
  sendOk(res, { jobs });
});

cronRouter.post('/jobs', (req: Request, res: Response) => {
  const parsed = createJobSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.issues.map((issue) => issue.message).join(', '), { retryable: false });
    return;
  }
  const data = parsed.data;
  if (!isValidTimeZone(data.timezone)) {
    sendError(res, 400, `Unknown IANA timezone: ${data.timezone}`, { retryable: false });
    return;
  }
  const workdir = validateWorkdir(data.workdir);
  if (!workdir) {
    sendError(res, 400, 'workdir must be an existing directory', { retryable: false });
    return;
  }

  const id = crypto.randomUUID();
  const isOnce = data.schedule.scheduleType === 'once';
  let runAt: string | null = null;
  if (data.schedule.scheduleType === 'once') {
    try {
      runAt = localDateTimeToUtc(data.schedule.runAt, data.timezone);
    } catch (error) {
      sendError(res, 400, error instanceof Error ? error.message : String(error), { retryable: false });
      return;
    }
  }
  const cronExpression = data.schedule.scheduleType === 'recurring' ? data.schedule.cronExpression : null;
  if (cronExpression) {
    const error = validateCronExpression(cronExpression, data.timezone);
    if (error) {
      sendError(res, 400, error, { retryable: false });
      return;
    }
  }
  let nextRunAt: string;
  try {
    nextRunAt = isOnce
      ? runAt!
      : nextOccurrence({
          schedule_type: 'recurring',
          cron_expression: cronExpression,
          run_at: null,
          timezone: data.timezone,
        })!;
  } catch (error) {
    sendError(res, 400, error instanceof Error ? error.message : String(error), { retryable: false });
    return;
  }

  try {
    getDb().prepare(`
      INSERT INTO cron_jobs
        (id, title, prompt, workdir, schedule_type, cron_expression, run_at,
         timezone, next_run_at, status, model)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)
    `).run(
      id,
      data.title,
      data.prompt,
      workdir,
      data.schedule.scheduleType,
      cronExpression,
      runAt,
      data.timezone,
      nextRunAt,
      data.model ?? null,
    );
    res.status(201).json({ success: true, data: getJob(id) });
  } catch (error) {
    sendError(res, 500, error instanceof Error ? error.message : String(error), { retryable: true });
  }
});

cronRouter.get('/jobs/:id', (req: Request, res: Response) => {
  const job = getJob(req.params.id as string);
  if (!job) {
    sendError(res, 404, 'Cron job not found');
    return;
  }
  const limit = z.coerce.number().int().min(1).max(100).safeParse(req.query.limit ?? 20);
  const offset = z.coerce.number().int().min(0).max(100_000).safeParse(req.query.offset ?? 0);
  if (!limit.success || !offset.success) {
    sendError(res, 400, 'limit must be 1–100 and offset must be non-negative', { retryable: false });
    return;
  }
  const runCount = (getDb().prepare('SELECT COUNT(*) AS count FROM cron_runs WHERE job_id = ?').get(job.id) as { count: number }).count;
  sendOk(res, { job, runs: latestRuns(job.id, limit.data, offset.data), runCount });
});

cronRouter.post('/jobs/:id/pause', (req: Request, res: Response) => {
  const job = getJob(req.params.id as string);
  if (!job) {
    sendError(res, 404, 'Cron job not found');
    return;
  }
  const result = getDb().prepare(`
    UPDATE cron_jobs SET status = 'paused', updated_at = datetime('now')
    WHERE id = ? AND status IN ('scheduled', 'running')
  `).run(job.id);
  if (!result.changes) {
    sendError(res, 409, `Cannot pause job in ${job.status} state`, { retryable: false });
    return;
  }
  sendOk(res, { job: getJob(job.id) });
});

cronRouter.post('/jobs/:id/resume', (req: Request, res: Response) => {
  const job = getJob(req.params.id as string);
  if (!job) {
    sendError(res, 404, 'Cron job not found');
    return;
  }
  if (job.status !== 'paused') {
    sendError(res, 409, `Cannot resume job in ${job.status} state`, { retryable: false });
    return;
  }
  if (isCronRunActive(job.id)) {
    sendError(res, 409, 'Wait for the current run to finish before resuming this job', { retryable: false });
    return;
  }
  if (
    job.schedule_type === 'once' &&
    getDb().prepare("SELECT 1 FROM cron_runs WHERE job_id = ? AND status = 'succeeded' LIMIT 1").get(job.id)
  ) {
    sendError(res, 409, 'This one-time job has already completed', { retryable: false });
    return;
  }
  let nextRunAt: string | null;
  try {
    nextRunAt = nextOccurrence(job, new Date());
  } catch (error) {
    sendError(res, 400, error instanceof Error ? error.message : String(error), { retryable: false });
    return;
  }
  if (!nextRunAt) {
    sendError(res, 409, 'This one-time job has no remaining run', { retryable: false });
    return;
  }
  getDb().prepare(`
    UPDATE cron_jobs SET status = 'scheduled', next_run_at = ?, updated_at = datetime('now')
    WHERE id = ? AND status = 'paused'
  `).run(nextRunAt, job.id);
  sendOk(res, { job: getJob(job.id) });
});

cronRouter.post('/jobs/:id/cancel', (req: Request, res: Response) => {
  const job = getJob(req.params.id as string);
  if (!job) {
    sendError(res, 404, 'Cron job not found');
    return;
  }
  const result = getDb().prepare(`
    UPDATE cron_jobs SET status = 'cancelled', updated_at = datetime('now')
    WHERE id = ? AND status IN ('scheduled', 'running', 'paused')
  `).run(job.id);
  if (!result.changes) {
    sendError(res, 409, `Cannot cancel job in ${job.status} state`, { retryable: false });
    return;
  }
  abortCronRun(job.id);
  sendOk(res, { job: getJob(job.id) });
});

cronRouter.get('/jobs/:id/runs', (req: Request, res: Response) => {
  const job = getJob(req.params.id as string);
  if (!job) {
    sendError(res, 404, 'Cron job not found');
    return;
  }
  const limit = z.coerce.number().int().min(1).max(100).safeParse(req.query.limit ?? 20);
  const offset = z.coerce.number().int().min(0).max(100_000).safeParse(req.query.offset ?? 0);
  if (!limit.success || !offset.success) {
    sendError(res, 400, 'limit must be 1–100 and offset must be non-negative', { retryable: false });
    return;
  }
  const runCount = (getDb().prepare('SELECT COUNT(*) AS count FROM cron_runs WHERE job_id = ?').get(job.id) as { count: number }).count;
  sendOk(res, { runs: latestRuns(job.id, limit.data, offset.data), runCount });
});
