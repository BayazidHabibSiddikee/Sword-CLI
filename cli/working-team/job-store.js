/**
 * cli/working-team/job-store.js — Persistent working job store (Phase 6).
 *
 * A Job represents a unit of work assigned to a specific working specialist.
 * Jobs are persisted in .sword/jobs/<goalId>/<jobId>.json (mode 0600).
 * They survive process restart — the scheduler reads them on boot.
 *
 * Job lifecycle:
 *   pending → running → done | failed | cancelled
 *
 * A Goal groups jobs under one /goal invocation.
 * Goals are stored in .sword/goals/<goalId>.json.
 */

import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const JOB_STATUSES = ['pending', 'running', 'done', 'failed', 'cancelled'];

function jobsDir(cwd, goalId) {
  return join(resolve(cwd), '.sword', 'jobs', goalId);
}
function goalPath(cwd, goalId) {
  return join(resolve(cwd), '.sword', 'goals', `${goalId}.json`);
}

async function atomicWrite(path, data) {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
  const { rename } = await import('node:fs/promises');
  await rename(temp, path);
}

// ── Goal ─────────────────────────────────────────────────────────────────────

export class Goal {
  constructor({ cwd, objective, mode = 'dev', id = null, createdAt = null, status = 'active', jobs = [], notes = '' }) {
    if (!cwd) throw new Error('Goal requires cwd');
    if (!objective?.trim()) throw new Error('Goal requires objective');
    this.cwd = resolve(cwd);
    this.id = id ?? `g-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    this.objective = objective.trim();
    this.mode = mode;
    this.status = status;
    this.jobs = Array.isArray(jobs) ? [...jobs] : [];
    this.createdAt = createdAt ?? new Date().toISOString();
    this.updatedAt = new Date().toISOString();
    this.notes = notes;
  }

  toJSON() {
    return { id: this.id, objective: this.objective, mode: this.mode, status: this.status,
             jobs: this.jobs, createdAt: this.createdAt, updatedAt: this.updatedAt, notes: this.notes };
  }

  async save() {
    const dir = join(this.cwd, '.sword', 'goals');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    this.updatedAt = new Date().toISOString();
    await atomicWrite(goalPath(this.cwd, this.id), this.toJSON());
    return this;
  }
}

export async function saveGoal(goal) { return goal.save(); }

export async function loadGoal(cwd, goalId) {
  const path = goalPath(cwd, goalId);
  try {
    const raw = JSON.parse(await readFile(path, 'utf8'));
    return new Goal({ ...raw, cwd });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`Goal not found: ${goalId}`);
    throw e;
  }
}

export async function listGoals(cwd) {
  const dir = join(resolve(cwd), '.sword', 'goals');
  if (!existsSync(dir)) return [];
  const files = await readdir(dir);
  const goals = [];
  for (const f of files.filter(f => f.endsWith('.json'))) {
    try {
      const raw = JSON.parse(await readFile(join(dir, f), 'utf8'));
      goals.push(raw);
    } catch { /* skip corrupt */ }
  }
  return goals.sort((a, b) => b.updatedAt?.localeCompare(a.updatedAt ?? '') ?? 0);
}

// ── Job ───────────────────────────────────────────────────────────────────────

export class Job {
  constructor({
    cwd, goalId, specialistId, persona, task,
    id = null, status = 'pending',
    createdAt = null, startedAt = null, completedAt = null,
    result = null, error = null, branch = null,
    checkpoints = [], events = [], ramEstimateMb = 256,
  }) {
    if (!cwd) throw new Error('Job requires cwd');
    if (!goalId) throw new Error('Job requires goalId');
    if (!specialistId) throw new Error('Job requires specialistId');
    if (!task?.trim()) throw new Error('Job requires task');
    this.cwd = resolve(cwd);
    this.id = id ?? `j-${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    this.goalId = goalId;
    this.specialistId = specialistId;
    this.persona = persona ?? null;        // e.g. 'rishad' — their thinking style
    this.task = task.trim();
    this.status = JOB_STATUSES.includes(status) ? status : 'pending';
    this.createdAt = createdAt ?? new Date().toISOString();
    this.startedAt = startedAt ?? null;
    this.completedAt = completedAt ?? null;
    this.result = result ?? null;          // { summary, artifacts, findings }
    this.error = error ?? null;
    this.branch = branch ?? null;          // git branch name for isolated work
    this.checkpoints = Array.isArray(checkpoints) ? [...checkpoints] : [];
    this.events = Array.isArray(events) ? [...events] : [];
    this.ramEstimateMb = ramEstimateMb;
  }

  setStatus(status) {
    if (!JOB_STATUSES.includes(status)) throw new Error(`Unknown job status: ${status}`);
    this.status = status;
    if (status === 'running' && !this.startedAt) this.startedAt = new Date().toISOString();
    if (status === 'done' || status === 'failed' || status === 'cancelled') this.completedAt = new Date().toISOString();
    return this;
  }

  addEvent(text) {
    this.events.push({ at: new Date().toISOString(), text: String(text).slice(0, 300) });
    if (this.events.length > 200) this.events = this.events.slice(-200);
    return this;
  }

  addCheckpoint(summary) {
    this.checkpoints.push({ at: new Date().toISOString(), summary: String(summary).slice(0, 500) });
    return this;
  }

  setResult(result) {
    this.result = result;
    return this;
  }

  toJSON() {
    return {
      id: this.id, goalId: this.goalId, specialistId: this.specialistId, persona: this.persona,
      task: this.task, status: this.status, branch: this.branch, ramEstimateMb: this.ramEstimateMb,
      createdAt: this.createdAt, startedAt: this.startedAt, completedAt: this.completedAt,
      result: this.result, error: this.error,
      checkpoints: this.checkpoints, events: this.events,
    };
  }

  async save() {
    const dir = jobsDir(this.cwd, this.goalId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await atomicWrite(join(dir, `${this.id}.json`), this.toJSON());
    return this;
  }
}

export async function loadJob(cwd, goalId, jobId) {
  const path = join(jobsDir(cwd, goalId), `${jobId}.json`);
  try {
    const raw = JSON.parse(await readFile(path, 'utf8'));
    return new Job({ ...raw, cwd });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`Job not found: ${goalId}/${jobId}`);
    throw e;
  }
}

export async function listJobs(cwd, goalId) {
  const dir = jobsDir(cwd, goalId);
  if (!existsSync(dir)) return [];
  const files = await readdir(dir);
  const jobs = [];
  for (const f of files.filter(f => f.endsWith('.json'))) {
    try {
      const raw = JSON.parse(await readFile(join(dir, f), 'utf8'));
      jobs.push(new Job({ ...raw, cwd }));
    } catch { /* skip corrupt */ }
  }
  return jobs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function deleteJob(cwd, goalId, jobId) {
  try { await rm(join(jobsDir(cwd, goalId), `${jobId}.json`), { force: true }); } catch { /* ok */ }
}
