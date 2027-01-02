import { randomUUID } from 'node:crypto';
import { Cron } from 'croner';
import { getDb } from '../db/index.js';
import { runAgentTurn } from '../agent/loop.js';
import { builtinTools, toolRequiresApproval } from '../agent/registry.js';
import type { AgentSessionRow } from '../agent/types.js';

// Unattended tasks may use project files and the configured knowledge stores.
// A new interactive read tool must not automatically expand that scope.
const SCHEDULED_TOOL_NAMES = new Set([
  'read_file', 'list_dir', 'search_file', 'rag_search', 'rag_build_context', 'recall_memories',
]);
const READ_ONLY_TOOLS = builtinTools()
  .filter((tool) => SCHEDULED_TOOL_NAMES.has(tool.name) && !toolRequiresApproval(tool))
  .map((tool) => tool.name);
const MAX_RUN_OUTPUT = 20_000;
const POLL_INTERVAL_MS = 5_000;
const BATCH_SIZE = 10;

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
  status: 'scheduled' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  model: string | null;
}

interface ClaimedJob {
  job: CronJobRow;
  runId: string;
  startedAt: string;
}

const activeRuns = new Map<string, AbortController>();
let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;

export function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function localDateTimeToUtc(localDateTime: string, timezone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localDateTime);
  if (!match) throw new Error('runAt must use local date-time format YYYY-MM-DDTHH:mm[:ss]');
  const [, year, month, day, hour, minute, second = '0'] = match;
  const desired = [year, month, day, hour, minute, second].map(Number);
  const targetDate = new Date(0);
  targetDate.setUTCFullYear(desired[0], desired[1] - 1, desired[2]);
  targetDate.setUTCHours(desired[3], desired[4], desired[5], 0);
  if (
    targetDate.getUTCFullYear() !== desired[0] ||
    targetDate.getUTCMonth() !== desired[1] - 1 ||
    targetDate.getUTCDate() !== desired[2] ||
    desired[3] > 23 ||
    desired[4] > 59 ||
    desired[5] > 59
  ) {
    throw new Error('runAt contains an invalid calendar date or time');
  }
  const targetMillis = targetDate.getTime();
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const representedAt = (instant: number): number => {
    const parts = formatter.formatToParts(new Date(instant));
    const values = new Map(parts.map((part) => [part.type, part.value]));
    return Date.UTC(
      Number(values.get('year')),
      Number(values.get('month')) - 1,
      Number(values.get('day')),
      Number(values.get('hour')),
      Number(values.get('minute')),
      Number(values.get('second')),
    );
  };

  let candidate = targetMillis;
  for (let attempt = 0; attempt < 4; attempt++) {
    const adjustment = targetMillis - representedAt(candidate);
    if (adjustment === 0) break;
    candidate += adjustment;
  }
  const candidates = new Set([candidate]);
  for (let offset = -10_800_000; offset <= 10_800_000; offset += 1_800_000) {
    candidates.add(candidate + offset);
  }
  const matches = [...candidates]
    .filter((instant) => representedAt(instant) === targetMillis)
    .sort((a, b) => a - b);
  if (!matches.length) {
    throw new Error('runAt does not exist in this timezone because of a daylight-saving transition');
  }
  return new Date(matches[0]).toISOString();
}

export function nextCronOccurrence(expression: string, timezone: string, after = new Date()): string {
  const cron = new Cron(expression, { timezone, paused: true });
  try {
    const next = cron.nextRun(after);
    if (!next) throw new Error('Cron schedule has no future occurrence');
    return next.toISOString();
  } finally {
    cron.stop();
  }
}

export function nextOccurrence(job: Pick<CronJobRow, 'schedule_type' | 'cron_expression' | 'timezone' | 'run_at'>, after = new Date()): string | null {
  if (job.schedule_type === 'once') return job.run_at;
  if (!job.cron_expression) throw new Error('Recurring job is missing its cron expression');
  return nextCronOccurrence(job.cron_expression, job.timezone, after);
}

function claimDueJob(jobId: string, now: string): ClaimedJob | null {
  const db = getDb();
  const claim = db.transaction((): ClaimedJob | null => {
    const job = db.prepare(`
      SELECT * FROM cron_jobs
      WHERE id = ? AND status = 'scheduled' AND next_run_at <= ?
    `).get(jobId, now) as CronJobRow | undefined;
    if (!job) return null;
    const updated = db.prepare(`
      UPDATE cron_jobs SET status = 'running', updated_at = ?
      WHERE id = ? AND status = 'scheduled' AND next_run_at <= ?
    `).run(now, job.id, now);
    if (!updated.changes) return null;
    const runId = randomUUID();
    db.prepare(`
      INSERT INTO cron_runs (id, job_id, status, started_at)
      VALUES (?, ?, 'running', ?)
    `).run(runId, job.id, now);
    return { job: { ...job, status: 'running' }, runId, startedAt: now };
  });
  return claim.immediate();
}

function createRunSession(job: CronJobRow, runId: string): AgentSessionRow {
  const db = getDb();
  if (READ_ONLY_TOOLS.length === 0) {
    throw new Error('No safe read-only agent tools are available for scheduled tasks');
  }
  const id = randomUUID();
  const systemPrompt = [
    'You are running as an unattended scheduled task.',
    'This run is read-only. Do not claim to have changed files, sent messages, accessed remote targets, or performed actions.',
    'Use only the read-only tools available in this session. Report findings and suggested next steps.',
  ].join('\n');
  db.prepare(`
    INSERT INTO agent_sessions
      (id, title, workdir, mode, model, system_prompt, max_turns, tool_allow, tool_deny, shell_timeout_ms, character, voice)
    VALUES (?, ?, ?, 'coding', ?, ?, 5, ?, '[]', 30000, NULL, '')
  `).run(
    id,
    `Cron: ${job.title}`,
    job.workdir,
    job.model,
    systemPrompt,
    JSON.stringify(READ_ONLY_TOOLS),
  );
  db.prepare('UPDATE cron_runs SET agent_session_id = ? WHERE id = ?').run(id, runId);
  return db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(id) as AgentSessionRow;
}

function appendOutput(current: string, text: string): string {
  const joined = current + text;
  return joined.length > MAX_RUN_OUTPUT ? joined.slice(joined.length - MAX_RUN_OUTPUT) : joined;
}

async function executeClaim(claim: ClaimedJob): Promise<void> {
  const { job, runId, startedAt } = claim;
  const controller = new AbortController();
  activeRuns.set(job.id, controller);
  let output = '';
  let error: string | null = null;
  let status: 'succeeded' | 'failed' | 'cancelled' = 'failed';
  const started = Date.parse(startedAt);

  try {
    const session = createRunSession(job, runId);
    const summary = await runAgentTurn({
      session,
      userMessage: job.prompt,
      signal: controller.signal,
      includeMcp: false,
      approveTool: async () => false,
      onEvent: (event) => {
        if (event.type === 'token') output = appendOutput(output, event.delta);
        else if (event.type === 'tool_call') {
          output = appendOutput(output, `\n[tool request: ${event.name}]\n`);
        } else if (event.type === 'tool_result') {
          output = appendOutput(output, `\n[tool result: ${event.preview}]\n`);
        } else if (event.type === 'error') {
          error = event.error;
        }
      },
    });
    if (controller.signal.aborted) {
      status = 'cancelled';
    } else if (summary && !error) {
      status = 'succeeded';
    } else {
      status = 'failed';
      error ??= 'Agent run ended without a completed result';
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
    status = controller.signal.aborted ? 'cancelled' : 'failed';
  } finally {
    activeRuns.delete(job.id);
    const finishedAt = new Date().toISOString();
    const durationMs = Math.max(0, Date.parse(finishedAt) - started);
    const db = getDb();
    db.transaction(() => {
      db.prepare(`
        UPDATE cron_runs SET status = ?, output = ?, error = ?, finished_at = ?, duration_ms = ?
        WHERE id = ?
      `).run(status, output, error, finishedAt, durationMs, runId);

      const current = db.prepare('SELECT status FROM cron_jobs WHERE id = ?').get(job.id) as { status: string } | undefined;
      if (!current) return;
      if (current.status === 'cancelled' || current.status === 'paused') {
        db.prepare('UPDATE cron_jobs SET last_run_at = ?, updated_at = ? WHERE id = ?')
          .run(finishedAt, finishedAt, job.id);
        return;
      }

      if (job.schedule_type === 'once') {
        db.prepare('UPDATE cron_jobs SET status = ?, last_run_at = ?, updated_at = ? WHERE id = ?')
          .run(status === 'succeeded' ? 'completed' : status, finishedAt, finishedAt, job.id);
        return;
      }

      let nextRunAt: string;
      try {
        nextRunAt = nextOccurrence(job, new Date(finishedAt)) ?? finishedAt;
      } catch (caught) {
        nextRunAt = finishedAt;
        db.prepare('UPDATE cron_jobs SET status = ?, last_run_at = ?, updated_at = ? WHERE id = ?')
          .run('failed', finishedAt, finishedAt, job.id);
        db.prepare('UPDATE cron_runs SET error = ? WHERE id = ?')
          .run(caught instanceof Error ? caught.message : String(caught), runId);
        return;
      }
      db.prepare(`
        UPDATE cron_jobs SET status = 'scheduled', next_run_at = ?, last_run_at = ?, updated_at = ?
        WHERE id = ?
      `).run(nextRunAt, finishedAt, finishedAt, job.id);
    }).immediate();
  }
}

export async function runCronSchedulerTick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const now = new Date().toISOString();
    const due = getDb().prepare(`
      SELECT id FROM cron_jobs
      WHERE status = 'scheduled' AND next_run_at <= ?
      ORDER BY next_run_at ASC
      LIMIT ?
    `).all(now, BATCH_SIZE) as { id: string }[];
    for (const row of due) {
      const claim = claimDueJob(row.id, now);
      if (claim) void executeClaim(claim).catch((error) => {
        console.error(`[cron] job ${row.id} failed unexpectedly:`, error);
      });
    }
  } finally {
    ticking = false;
  }
}

export function startCronScheduler(): void {
  if (timer) return;
  const db = getDb();
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`
      UPDATE cron_runs SET status = 'interrupted', error = 'Server restarted during this run',
        finished_at = ?, duration_ms = MAX(0, (julianday(?) - julianday(started_at)) * 86400000)
      WHERE status = 'running'
    `).run(now, now);
    db.prepare(`
      UPDATE cron_jobs SET status = 'scheduled', next_run_at = ?, updated_at = ?
      WHERE status = 'running'
    `).run(now, now);
  }).immediate();
  timer = setInterval(() => { void runCronSchedulerTick().catch((error) => console.error('[cron] scheduler tick failed:', error)); }, POLL_INTERVAL_MS);
  timer.unref();
  void runCronSchedulerTick().catch((error) => console.error('[cron] initial scheduler tick failed:', error));
}

export function stopCronScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
  for (const controller of activeRuns.values()) controller.abort();
}

export function abortCronRun(jobId: string): boolean {
  const controller = activeRuns.get(jobId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function isCronRunActive(jobId: string): boolean {
  return activeRuns.has(jobId);
}
