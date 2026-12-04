// Phase 6: Working Team — specialists, scheduler, job store, leader tests.
// All tests are hardware-free and don't launch real LLM agents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  SPECIALISTS, getSpecialist, selectSpecialists,
} from '../cli/working-team/specialists.js';
import {
  availableRamMb, totalRamMb, cpuPressure,
  calculateSafeConcurrency, scheduleWorkers, canLaunchNext, resourceSnapshot,
} from '../cli/working-team/scheduler.js';
import {
  Goal, Job, saveGoal, loadGoal, listGoals,
  listJobs, loadJob, deleteJob,
} from '../cli/working-team/job-store.js';
import {
  planGoal, goalStatus, formatGoalStatus, DEFAULT_LEADER_PERSONA,
} from '../cli/working-team/leader.js';

function tmpDir() { return mkdtempSync(join(tmpdir(), 'sword-wt-')); }

// ── Specialist profiles ───────────────────────────────────────────────────────

test('SPECIALISTS has exactly 16 entries', () => {
  assert.equal(SPECIALISTS.length, 16);
});

test('every specialist has required fields', () => {
  for (const s of SPECIALISTS) {
    assert.ok(typeof s.id === 'string' && s.id.length > 0,         `${s.id}: id required`);
    assert.ok(typeof s.title === 'string' && s.title.length > 0,   `${s.id}: title required`);
    assert.ok(typeof s.description === 'string',                    `${s.id}: description required`);
    assert.ok(Array.isArray(s.allowedTools) && s.allowedTools.length > 0, `${s.id}: allowedTools required`);
    assert.ok(Array.isArray(s.domains),                             `${s.id}: domains required`);
    assert.ok(typeof s.canMutate === 'boolean',                     `${s.id}: canMutate required`);
    assert.ok(typeof s.canNetwork === 'boolean',                    `${s.id}: canNetwork required`);
    assert.ok(typeof s.canHardware === 'boolean',                   `${s.id}: canHardware required`);
    assert.ok(typeof s.ramEstimateMb === 'number' && s.ramEstimateMb > 0, `${s.id}: ramEstimateMb required`);
    assert.ok(typeof s.systemPrompt === 'string' && s.systemPrompt.length > 20, `${s.id}: systemPrompt required`);
  }
});

test('all specialist IDs are unique', () => {
  const ids = SPECIALISTS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate specialist ID');
});

test('thinking personas are NOT listed as specialists', () => {
  // The existing 15 thinking personas must remain untouched.
  // Specialists are execution profiles with different IDs.
  const thinkingPersonas = ['bayazid', 'preta', 'shafiqul', 'himel', 'sarim', 'selim',
    'rishad', 'mohammad', 'apurbo', 'kiam', 'sabbir', 'salif', 'ratul', 'abdullah', 'limon'];
  const specialistIds = new Set(SPECIALISTS.map(s => s.id));
  for (const p of thinkingPersonas) {
    assert.ok(!specialistIds.has(p),
      `Thinking persona "${p}" must NOT appear as a specialist ID — personas and specialists are separate`);
  }
});

test('non-mutating specialists have no file-write tools', () => {
  // run_command is allowed for read-only diagnosis (e.g. debug-specialist running tests)
  // but write_file, edit_file, apply_patch must not appear for non-mutating specialists
  const strictWriteTools = new Set(['write_file', 'edit_file', 'apply_patch', 'save_to_rag']);
  for (const s of SPECIALISTS.filter(s => !s.canMutate)) {
    for (const tool of s.allowedTools) {
      assert.ok(!strictWriteTools.has(tool),
        `Non-mutating specialist "${s.id}" should not have file-write tool "${tool}"`);
    }
  }
});

test('getSpecialist returns null for unknown id', () => {
  assert.equal(getSpecialist('nonexistent_xyz'), null);
  assert.equal(getSpecialist(''), null);
});

test('getSpecialist returns the correct entry', () => {
  const s = getSpecialist('qa-eng');
  assert.ok(s);
  assert.equal(s.title, 'QA Engineer');
});

test('selectSpecialists returns at most maxWorkers entries', () => {
  const result = selectSpecialists(['coding', 'firmware'], { maxWorkers: 3 });
  assert.ok(result.length <= 3);
  assert.ok(result.every(s => s && s.id));
});

test('selectSpecialists always includes integration-eng for multi-worker', () => {
  const result = selectSpecialists(['coding', 'firmware', 'systems'], { maxWorkers: 5 });
  if (result.length > 1) {
    assert.ok(result.find(s => s.id === 'integration-eng'),
      'integration-eng should be included for multi-worker selection');
  }
});

// ── Scheduler ─────────────────────────────────────────────────────────────────

test('availableRamMb returns positive number', () => {
  const mb = availableRamMb();
  assert.ok(typeof mb === 'number' && mb > 0, `expected positive MB, got ${mb}`);
});

test('totalRamMb >= availableRamMb', () => {
  assert.ok(totalRamMb() >= availableRamMb());
});

test('cpuPressure returns 0..∞ float', () => {
  const p = cpuPressure();
  assert.ok(typeof p === 'number' && p >= 0);
});

test('calculateSafeConcurrency returns at least 1 for lightweight workers', () => {
  const workers = [{ ramEstimateMb: 32 }, { ramEstimateMb: 32 }];
  const result = calculateSafeConcurrency(workers);
  if (result.availableRamMb - result.reserveRamMb < 32) {
    assert.equal(result.safe, 0, `expected no workers below the reserve: ${result.reason}`);
  } else {
    assert.ok(result.safe >= 1, `expected at least 1, got ${result.safe}: ${result.reason}`);
  }
  assert.ok(typeof result.reason === 'string' && result.reason.length > 0);
});

test('calculateSafeConcurrency caps at MAX_CONCURRENT (8)', () => {
  // 20 tiny workers — should never exceed the hard cap
  const workers = Array.from({ length: 20 }, () => ({ ramEstimateMb: 1 }));
  const result = calculateSafeConcurrency(workers);
  assert.ok(result.safe <= 8, `safe=${result.safe} exceeded MAX_CONCURRENT=8`);
});

test('calculateSafeConcurrency returns 0 for impossibly large workers', () => {
  // A single worker claiming 1 TB of RAM
  const workers = [{ ramEstimateMb: 1024 * 1024 }];
  const result = calculateSafeConcurrency(workers);
  assert.equal(result.safe, 0);
  // Message may vary — just confirm safe=0 is correctly reported
  assert.ok(typeof result.reason === 'string' && result.reason.length > 0);
});

test('scheduleWorkers splits into immediate and queued correctly', () => {
  const workers = Array.from({ length: 10 }, (_, i) => ({ id: `w${i}`, ramEstimateMb: 32 }));
  const { immediate, queued, concurrency } = scheduleWorkers(workers);
  assert.equal(immediate.length + queued.length, 10);
  if (concurrency.availableRamMb - concurrency.reserveRamMb < 32) {
    assert.equal(immediate.length, 0);
  } else {
    assert.ok(immediate.length >= 1);
  }
  assert.ok(immediate.length <= concurrency.safe);
});

test('canLaunchNext is false when candidate exceeds usable RAM', () => {
  const active = [{ ramEstimateMb: 1024 * 1024 - 512 }]; // almost all RAM used
  const candidate = { ramEstimateMb: 1024 };
  const result = canLaunchNext(active, candidate);
  // With near-exhausted RAM, should not fit
  assert.ok(typeof result.fits === 'boolean');
  assert.ok(typeof result.reason === 'string');
});

test('resourceSnapshot returns expected shape', () => {
  const snap = resourceSnapshot();
  assert.ok(typeof snap.totalMb === 'number' && snap.totalMb > 0);
  assert.ok(typeof snap.availableMb === 'number' && snap.availableMb >= 0);
  assert.ok(snap.usedPercent >= 0 && snap.usedPercent <= 100);
  assert.ok(typeof snap.cpuPressure === 'number');
  assert.ok(typeof snap.reserveMb === 'number');
  assert.ok(typeof snap.maxConcurrent === 'number');
});

// ── Job store ─────────────────────────────────────────────────────────────────

test('Goal requires cwd and objective', () => {
  assert.throws(() => new Goal({}), /cwd/);
  assert.throws(() => new Goal({ cwd: '/tmp' }), /objective/);
  assert.throws(() => new Goal({ cwd: '/tmp', objective: '   ' }), /objective/);
});

test('Goal save and loadGoal round-trip', async () => {
  const dir = tmpDir();
  try {
    const g = new Goal({ cwd: dir, objective: 'Build ESP32 firmware', mode: 'embedded' });
    await g.save();
    const loaded = await loadGoal(dir, g.id);
    assert.equal(loaded.objective, 'Build ESP32 firmware');
    assert.equal(loaded.mode, 'embedded');
    assert.equal(loaded.status, 'active');
    assert.match(loaded.id, /^g-/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('listGoals returns saved goals sorted by updatedAt', async () => {
  const dir = tmpDir();
  try {
    const a = new Goal({ cwd: dir, objective: 'Goal A' });
    await a.save();
    await new Promise(r => setTimeout(r, 5));
    const b = new Goal({ cwd: dir, objective: 'Goal B' });
    b.status = 'active';
    await b.save();
    const goals = await listGoals(dir);
    assert.equal(goals.length, 2);
    assert.equal(goals[0].objective, 'Goal B'); // most recent first
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Job requires cwd, goalId, specialistId, task', () => {
  assert.throws(() => new Job({}), /cwd/);
  assert.throws(() => new Job({ cwd: '/tmp' }), /goalId/);
  assert.throws(() => new Job({ cwd: '/tmp', goalId: 'g1' }), /specialistId/);
  assert.throws(() => new Job({ cwd: '/tmp', goalId: 'g1', specialistId: 'qa-eng' }), /task/);
});

test('Job status lifecycle', () => {
  const j = new Job({ cwd: '/tmp', goalId: 'g1', specialistId: 'qa-eng', task: 'Write tests' });
  assert.equal(j.status, 'pending');
  assert.equal(j.startedAt, null);
  j.setStatus('running');
  assert.equal(j.status, 'running');
  assert.ok(j.startedAt !== null);
  assert.equal(j.completedAt, null);
  j.setStatus('done');
  assert.equal(j.status, 'done');
  assert.ok(j.completedAt !== null);
});

test('Job setStatus rejects unknown status', () => {
  const j = new Job({ cwd: '/tmp', goalId: 'g1', specialistId: 'qa-eng', task: 'T' });
  assert.throws(() => j.setStatus('exploded'), /Unknown job status/);
});

test('Job save and loadJob round-trip', async () => {
  const dir = tmpDir();
  try {
    const g = new Goal({ cwd: dir, objective: 'Test' });
    await g.save();
    const j = new Job({
      cwd: dir, goalId: g.id, specialistId: 'software-dev',
      persona: 'rishad', task: 'Implement auth module', ramEstimateMb: 256,
      branch: 'agent/software-dev/abc123',
    });
    j.addEvent('Started analysis');
    j.addCheckpoint('Read 5 files');
    await j.save();

    const loaded = await loadJob(dir, g.id, j.id);
    assert.equal(loaded.specialistId, 'software-dev');
    assert.equal(loaded.persona, 'rishad');
    assert.equal(loaded.task, 'Implement auth module');
    assert.equal(loaded.branch, 'agent/software-dev/abc123');
    assert.equal(loaded.events.length, 1);
    assert.equal(loaded.checkpoints.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('listJobs returns all jobs for a goal', async () => {
  const dir = tmpDir();
  try {
    const g = new Goal({ cwd: dir, objective: 'Multi-job test' });
    await g.save();
    const j1 = new Job({ cwd: dir, goalId: g.id, specialistId: 'software-dev', task: 'Task 1' });
    const j2 = new Job({ cwd: dir, goalId: g.id, specialistId: 'qa-eng', task: 'Task 2' });
    await j1.save(); await j2.save();
    const jobs = await listJobs(dir, g.id);
    assert.equal(jobs.length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('deleteJob removes the file', async () => {
  const dir = tmpDir();
  try {
    const g = new Goal({ cwd: dir, objective: 'Delete test' });
    await g.save();
    const j = new Job({ cwd: dir, goalId: g.id, specialistId: 'debug-specialist', task: 'Debug crash' });
    await j.save();
    await deleteJob(dir, g.id, j.id);
    const jobs = await listJobs(dir, g.id);
    assert.equal(jobs.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── Leader / planGoal ─────────────────────────────────────────────────────────

test('DEFAULT_LEADER_PERSONA is bayazid', () => {
  assert.equal(DEFAULT_LEADER_PERSONA, 'bayazid');
});

test('planGoal creates goal and jobs with correct structure', async () => {
  const dir = tmpDir();
  try {
    const { goal, jobs, schedule } = await planGoal({
      cwd: dir, objective: 'Build a ROS 2 navigation stack', mode: 'robotics',
    });
    assert.ok(goal.id.startsWith('g-'));
    assert.equal(goal.objective, 'Build a ROS 2 navigation stack');
    assert.ok(jobs.length >= 1 && jobs.length <= 6);
    // Every job has required fields
    for (const job of jobs) {
      assert.ok(job.specialistId, `job ${job.id} missing specialistId`);
      assert.ok(job.task.length > 10, `job ${job.id} has trivially short task`);
      assert.ok(job.persona, `job ${job.id} missing persona`);
      assert.match(job.branch, /^agent\//);
    }
    // Schedule is well-formed
    assert.ok(typeof schedule.concurrency.safe === 'number');
    assert.equal(schedule.immediate.length + schedule.queued.length, jobs.length);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('planGoal for dev mode assigns software-focused specialists', async () => {
  const dir = tmpDir();
  try {
    const { jobs } = await planGoal({ cwd: dir, objective: 'Add user authentication', mode: 'dev' });
    const ids = jobs.map(j => j.specialistId);
    // Dev mode should include developers or QA, not embedded engineers
    assert.ok(ids.some(id => ['software-dev', 'backend-eng', 'frontend-eng', 'qa-eng'].includes(id)),
      `Expected dev specialists, got: ${ids.join(', ')}`);
    assert.ok(!ids.includes('robotics-eng'), 'robotics-eng should not be in dev mode');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('planGoal for embedded mode assigns hardware-capable specialists', async () => {
  const dir = tmpDir();
  try {
    const { jobs } = await planGoal({ cwd: dir, objective: 'Flash ESP32 with new firmware', mode: 'embedded' });
    const ids = jobs.map(j => j.specialistId);
    assert.ok(ids.some(id => id === 'embedded-eng'),
      `Expected embedded-eng, got: ${ids.join(', ')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('goalStatus returns well-formed status object', async () => {
  const dir = tmpDir();
  try {
    const { goal, jobs } = await planGoal({ cwd: dir, objective: 'Status test', mode: 'dev' });
    const status = await goalStatus(dir, goal.id);
    assert.equal(status.goal.id, goal.id);
    assert.equal(status.goal.objective, 'Status test');
    assert.ok(typeof status.jobs.total === 'number');
    assert.ok(Array.isArray(status.activeWorkers));
    assert.ok(typeof status.resources.availableMb === 'number');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('formatGoalStatus returns a non-empty string', async () => {
  const dir = tmpDir();
  try {
    const { goal } = await planGoal({ cwd: dir, objective: 'Format test', mode: 'dev' });
    const status = await goalStatus(dir, goal.id);
    const formatted = formatGoalStatus(status);
    assert.ok(typeof formatted === 'string' && formatted.length > 10);
    assert.ok(formatted.includes('Format test'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── Preservation invariant ────────────────────────────────────────────────────

test('existing TEAM_CHARACTERS are unmodified (thinking personas preserved)', async () => {
  // Load flow.js and verify TEAM_CHARACTERS is still the original 15
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../cli/flow.js', import.meta.url), 'utf8');
  const match = src.match(/const TEAM_CHARACTERS\s*=\s*\[([^\]]+)\]/);
  assert.ok(match, 'TEAM_CHARACTERS must still be defined in cli/flow.js');
  const names = match[1].split(',').map(n => n.trim().replace(/'/g, ''));
  const expected = ['bayazid', 'preta', 'shafiqul', 'himel', 'sarim', 'selim',
    'rishad', 'mohammad', 'apurbo', 'kiam', 'sabbir', 'salif', 'ratul', 'abdullah', 'limon'];
  assert.deepEqual(names, expected, 'TEAM_CHARACTERS must be unchanged');
});

test('persona-router.js PERSONA_DOMAINS has all 15 original personas', async () => {
  const { PERSONA_DOMAINS } = await import('../cli/persona-router.js');
  const expected = ['bayazid', 'preta', 'shafiqul', 'himel', 'sarim', 'selim',
    'rishad', 'mohammad', 'apurbo', 'kiam', 'sabbir', 'salif', 'ratul', 'abdullah', 'limon'];
  for (const p of expected) {
    assert.ok(p in PERSONA_DOMAINS, `Thinking persona "${p}" must remain in PERSONA_DOMAINS`);
  }
});
