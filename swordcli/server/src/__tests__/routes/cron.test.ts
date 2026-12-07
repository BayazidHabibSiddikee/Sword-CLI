import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { runAgentTurn } from '../../agent/loop.js';
import { localDateTimeToUtc, runCronSchedulerTick } from '../../services/cron-scheduler.js';

vi.mock('../../agent/loop.js', () => ({ runAgentTurn: vi.fn() }));

let server: Server;
let base: string;
const runTurnMock = vi.mocked(runAgentTurn);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  base = `http://127.0.0.1:${address.port}/api/cron`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  getDb().close();
});

beforeEach(() => {
  runTurnMock.mockReset();
  getDb().exec('DELETE FROM cron_runs; DELETE FROM cron_jobs;');
});

async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { response, json: await response.json() as Record<string, any> };
}

async function createOnce(runAt = '2000-01-01T00:00') {
  return api('POST', '/jobs', {
    title: 'Scheduled summary',
    prompt: 'Summarize the project.',
    workdir: process.cwd(),
    timezone: 'UTC',
    schedule: { scheduleType: 'once', runAt },
  });
}

describe('Cron scheduling', () => {
  it('converts a local date-time using its IANA timezone and handles DST edges', () => {
    expect(localDateTimeToUtc('2026-03-01T09:00', 'America/New_York')).toBe('2026-03-01T14:00:00.000Z');
    expect(localDateTimeToUtc('2024-11-03T01:30', 'America/New_York')).toBe('2024-11-03T05:30:00.000Z');
    expect(() => localDateTimeToUtc('2024-03-10T02:30', 'America/New_York')).toThrow(/daylight-saving/);
    expect(() => localDateTimeToUtc('2024-02-30T09:00', 'UTC')).toThrow();
  });

  it('rejects invalid timezone, cron expressions, and nonexistent local schedule times', async () => {
    const invalidTimezone = await api('POST', '/jobs', {
      title: 'bad timezone',
      prompt: 'summary',
      workdir: process.cwd(),
      timezone: 'Mars/Olympus',
      schedule: { scheduleType: 'once', runAt: '2026-01-01T09:00' },
    });
    expect(invalidTimezone.response.status).toBe(400);

    const invalidCron = await api('POST', '/jobs', {
      title: 'bad cron',
      prompt: 'summary',
      workdir: process.cwd(),
      timezone: 'UTC',
      schedule: { scheduleType: 'recurring', cronExpression: 'not a cron' },
    });
    expect(invalidCron.response.status).toBe(400);

    const nonexistentLocalTime = await api('POST', '/jobs', {
      title: 'DST gap',
      prompt: 'summary',
      workdir: process.cwd(),
      timezone: 'America/New_York',
      schedule: { scheduleType: 'once', runAt: '2024-03-10T02:30' },
    });
    expect(nonexistentLocalTime.response.status).toBe(400);
  });

  it('runs due tasks read-only and records session-linked output', async () => {
    runTurnMock.mockImplementationOnce(async (options) => {
      expect(options.includeMcp).toBe(false);
      expect(JSON.parse(options.session.tool_allow ?? '[]')).toEqual([
        'read_file',
        'list_dir',
        'search_file',
        'rag_search',
        'rag_build_context',
        'recall_memories',
      ]);
      expect(await options.approveTool?.({ id: 'write-1', name: 'write_file', arguments: {} })).toBe(false);
      options.onEvent({ type: 'token', delta: 'Project summary' });
      options.onEvent({ type: 'done', text: 'Project summary', turns: 1 });
      return { text: 'Project summary', turns: 1, toolCalls: 0 };
    });

    const created = await createOnce();
    expect(created.response.status).toBe(201);
    const jobId = created.json.data.id as string;
    await runCronSchedulerTick();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const run = getDb().prepare('SELECT * FROM cron_runs WHERE job_id = ?').get(jobId) as {
      status: string; output: string; agent_session_id: string | null;
    };
    expect(run).toMatchObject({ status: 'succeeded', output: 'Project summary' });
    expect(run.agent_session_id).toBeTruthy();
    expect((getDb().prepare('SELECT status FROM cron_jobs WHERE id = ?').get(jobId) as { status: string }).status).toBe('completed');
  });

  it('supports pause, resume, and cancel state transitions', async () => {
    const created = await api('POST', '/jobs', {
      title: 'Weekday report',
      prompt: 'Summarize current state.',
      workdir: process.cwd(),
      timezone: 'UTC',
      schedule: { scheduleType: 'recurring', cronExpression: '0 9 * * 1-5' },
    });
    const id = created.json.data.id as string;
    expect((await api('POST', `/jobs/${id}/pause`)).json.data.job.status).toBe('paused');
    expect((await api('POST', `/jobs/${id}/resume`)).json.data.job.status).toBe('scheduled');
    expect((await api('POST', `/jobs/${id}/cancel`)).json.data.job.status).toBe('cancelled');
    expect((await api('POST', `/jobs/${id}/resume`)).response.status).toBe(409);
  });

  it('does not resume a paused job until its active run has stopped', async () => {
    let markStarted!: () => void;
    let releaseRun!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const blockedRun = new Promise<void>((resolve) => { releaseRun = resolve; });
    runTurnMock.mockImplementationOnce(async () => {
      markStarted();
      await blockedRun;
      return { text: 'cancelled run', turns: 1, toolCalls: 0 };
    });

    const created = await createOnce();
    const id = created.json.data.id as string;
    try {
      await runCronSchedulerTick();
      await started;
      expect((await api('POST', `/jobs/${id}/pause`)).json.data.job.status).toBe('paused');
      expect((await api('POST', `/jobs/${id}/resume`)).response.status).toBe(409);
      expect((await api('POST', `/jobs/${id}/cancel`)).json.data.job.status).toBe('cancelled');
    } finally {
      releaseRun();
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const run = getDb().prepare('SELECT status FROM cron_runs WHERE job_id = ?').get(id) as { status: string };
    expect(run.status).toBe('cancelled');
  });

  it('does not replay a one-time job that finished while paused', async () => {
    let markStarted!: () => void;
    let releaseRun!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const blockedRun = new Promise<void>((resolve) => { releaseRun = resolve; });
    runTurnMock.mockImplementationOnce(async () => {
      markStarted();
      await blockedRun;
      return { text: 'completed run', turns: 1, toolCalls: 0 };
    });

    const created = await createOnce();
    const id = created.json.data.id as string;
    try {
      await runCronSchedulerTick();
      await started;
      expect((await api('POST', `/jobs/${id}/pause`)).json.data.job.status).toBe('paused');
    } finally {
      releaseRun();
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect((await api('POST', `/jobs/${id}/resume`)).response.status).toBe(409);
  });
});
