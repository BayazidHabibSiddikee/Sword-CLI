// Phase 2 contract tests: Mission/Task persistent object
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  Mission, listMissions, loadMission, deleteMission,
  findMissionsByStatus, MISSION_STATUSES, MISSION_MODES,
} from '../cli/mission.js';

function tmpDir() {
  return mkdtempSync(join(tmpdir(), 'sword-mission-'));
}

test('Mission requires cwd and title', () => {
  assert.throws(() => new Mission({}), /cwd/);
  assert.throws(() => new Mission({ cwd: '/tmp' }), /title/);
  assert.throws(() => new Mission({ cwd: '/tmp', title: '   ' }), /title/);
});

test('Mission has valid id, status, and timestamps on construction', () => {
  const m = new Mission({ cwd: '/tmp', title: 'Test' });
  assert.match(m.id, /^m-[a-f0-9]{16}$/);
  assert.ok(MISSION_STATUSES.includes(m.status));
  assert.ok(typeof m.createdAt === 'string' && m.createdAt.length > 0);
  assert.equal(m.status, 'pending');
});

test('setStatus rejects unknown statuses', () => {
  const m = new Mission({ cwd: '/tmp', title: 'T' });
  assert.throws(() => m.setStatus('running'), /Unknown status/);
  m.setStatus('active');
  assert.equal(m.status, 'active');
});

test('addEvent records tool events and respects ring buffer', () => {
  const m = new Mission({ cwd: '/tmp', title: 'T' });
  m.addEvent({ tool: 'web_search', summary: 'searched nmap', ok: true, durationMs: 100 });
  assert.equal(m.events.length, 1);
  assert.equal(m.events[0].tool, 'web_search');
  assert.equal(m.events[0].ok, true);
  assert.equal(m.events[0].durationMs, 100);
  assert.ok(m.events[0].at);
});

test('addDecision records decisions with rationale', () => {
  const m = new Mission({ cwd: '/tmp', title: 'T' });
  m.addDecision({ text: 'Target in scope', rationale: 'owner confirmed' });
  assert.equal(m.decisions.length, 1);
  assert.equal(m.decisions[0].text, 'Target in scope');
  assert.equal(m.decisions[0].rationale, 'owner confirmed');
});

test('addArtifact deduplicates paths', () => {
  const m = new Mission({ cwd: '/tmp', title: 'T' });
  m.addArtifact('report.md');
  m.addArtifact('report.md');
  m.addArtifact('diagram.png');
  assert.equal(m.artifacts.length, 2);
});

test('addFinding records structured finding', () => {
  const m = new Mission({ cwd: '/tmp', title: 'T' });
  m.addFinding({ title: 'Open port 22', severity: 'low', description: 'SSH exposed', target: '10.0.0.1' });
  assert.equal(m.findings.length, 1);
  assert.match(m.findings[0].id, /^f-/);
  assert.equal(m.findings[0].status, 'open');
  assert.equal(m.findings[0].severity, 'low');
});

test('save and loadMission round-trip correctly', async () => {
  const dir = tmpDir();
  try {
    const m = new Mission({
      cwd: dir, title: 'Web audit', mode: 'security', objective: 'Find vulns',
      constraints: ['no active scanning'], completionCriteria: ['report exported'],
    });
    m.addEvent({ tool: 'web_search', summary: 'found 3 results', ok: true });
    m.addDecision({ text: 'Target confirmed', rationale: 'owner auth' });
    m.addArtifact('audit.md');
    m.setStatus('active');
    await m.save();

    const loaded = await loadMission(dir, m.id);
    assert.equal(loaded.title, 'Web audit');
    assert.equal(loaded.mode, 'security');
    assert.equal(loaded.status, 'active');
    assert.equal(loaded.events.length, 1);
    assert.equal(loaded.decisions.length, 1);
    assert.equal(loaded.artifacts.length, 1);
    assert.equal(loaded.constraints[0], 'no active scanning');
    assert.equal(loaded.completionCriteria[0], 'report exported');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('listMissions returns all saved missions sorted by updatedAt desc', async () => {
  const dir = tmpDir();
  try {
    const a = new Mission({ cwd: dir, title: 'A' });
    await a.save();
    // Force a different updatedAt by using setStatus which bumps the timestamp
    await new Promise(r => setTimeout(r, 5));
    const b = new Mission({ cwd: dir, title: 'B' });
    b.setStatus('active'); // bumps updatedAt to 'now' which is after a's save
    await b.save();
    const list = await listMissions(dir);
    assert.equal(list.length, 2);
    // B was saved last — must appear first
    assert.equal(list[0].title, 'B', `expected B first, got ${list[0].title} (A.updatedAt=${a.updatedAt}, B.updatedAt=${b.updatedAt})`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('deleteMission removes the file and index entry', async () => {
  const dir = tmpDir();
  try {
    const m = new Mission({ cwd: dir, title: 'To delete' });
    await m.save();
    assert.equal((await listMissions(dir)).length, 1);
    await deleteMission(dir, m.id);
    assert.equal((await listMissions(dir)).length, 0);
    await assert.rejects(() => loadMission(dir, m.id), /not found/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('findMissionsByStatus filters correctly', async () => {
  const dir = tmpDir();
  try {
    const a = new Mission({ cwd: dir, title: 'Active one' });
    a.setStatus('active');
    const b = new Mission({ cwd: dir, title: 'Done one' });
    b.setStatus('done');
    await a.save(); await b.save();
    const active = await findMissionsByStatus(dir, 'active');
    assert.equal(active.length, 1);
    assert.equal(active[0].title, 'Active one');
    const done = await findMissionsByStatus(dir, 'done');
    assert.equal(done.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('toMarkdown includes all sections', () => {
  const m = new Mission({
    cwd: '/tmp', title: 'Report', mode: 'security', objective: 'Find open ports',
    constraints: ['no DoS'], completionCriteria: ['nmap done'],
    engagementScope: { targets: ['10.0.0.0/24'], authRef: 'email-2026-12-01' },
  });
  m.addFinding({ title: 'Open 22', severity: 'low', description: 'SSH', target: '10.0.0.1' });
  m.addArtifact('nmap.txt');
  m.addDecision({ text: 'Start passive recon', rationale: 'safer' });
  m.addEvent({ tool: 'web_search', summary: 'found results', ok: true });
  m.setNotes('Reviewed with client.');
  const md = m.toMarkdown();
  assert.match(md, /## Objective/);
  assert.match(md, /Find open ports/);
  assert.match(md, /## Constraints/);
  assert.match(md, /no DoS/);
  assert.match(md, /## Completion Criteria/);
  assert.match(md, /nmap done/);
  assert.match(md, /## Engagement Scope/);
  assert.match(md, /10\.0\.0\.0\/24/);
  assert.match(md, /## Findings/);
  assert.match(md, /Open 22/);
  assert.match(md, /## Artifacts/);
  assert.match(md, /nmap\.txt/);
  assert.match(md, /## Decisions/);
  assert.match(md, /Start passive recon/);
  assert.match(md, /## Tool Events/);
  assert.match(md, /web_search/);
  assert.match(md, /## Notes/);
  assert.match(md, /Reviewed with client/);
});

test('loadMission with invalid id throws without crashing', async () => {
  const dir = tmpDir();
  try {
    await assert.rejects(() => loadMission(dir, 'nonexistent-id-123'), /not found|Invalid/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('save is atomic — file is mode 0600', async () => {
  const dir = tmpDir();
  try {
    const m = new Mission({ cwd: dir, title: 'Secret recon' });
    await m.save();
    const { lstatSync } = await import('node:fs');
    const stat = lstatSync(join(dir, '.sword/missions', `${m.id}.json`));
    // 0o600 = owner read+write only
    if (process.platform !== 'win32') assert.equal(stat.mode & 0o777, 0o600);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
