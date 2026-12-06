// Phase 3 contract tests: Engagement Manager and scope enforcement
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Engagement, checkScope, listEngagements, loadEngagement, TECHNIQUES } from '../cli/engagement.js';

function tmpDir() { return mkdtempSync(join(tmpdir(), 'sword-eng-')); }

// ── TECHNIQUES taxonomy ───────────────────────────────────────────────────────

test('TECHNIQUES contains passive, active, intrusive', () => {
  assert.ok(TECHNIQUES.includes('passive'));
  assert.ok(TECHNIQUES.includes('active'));
  assert.ok(TECHNIQUES.includes('intrusive'));
});

// ── Scope enforcement — the security boundary ─────────────────────────────────

test('checkScope allows an exact hostname match', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['med.com.bd'], authRef: 'email' });
  assert.equal(checkScope(eng, 'med.com.bd').allowed, true);
  assert.equal(checkScope(eng, 'https://med.com.bd/page').allowed, true);
});

test('checkScope allows a subdomain of a target', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['med.com.bd'], authRef: 'email' });
  assert.equal(checkScope(eng, 'api.med.com.bd').allowed, true);
  assert.equal(checkScope(eng, 'sub.api.med.com.bd').allowed, true);
});

test('checkScope rejects a domain not in the list', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['med.com.bd'], authRef: 'email' });
  const r = checkScope(eng, 'evil.com');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /not in the engagement/);
});

test('checkScope rejects an excluded domain even when parent is in scope', () => {
  const eng = new Engagement({
    cwd: '/tmp', title: 'T',
    targets: ['med.com.bd'],
    excludes: ['admin.med.com.bd'],
    authRef: 'email',
  });
  assert.equal(checkScope(eng, 'med.com.bd').allowed, true);
  const r = checkScope(eng, 'admin.med.com.bd');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /excluded/);
});

test('checkScope allows an IP within a CIDR target', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['10.0.0.0/24'], authRef: 'email' });
  assert.equal(checkScope(eng, '10.0.0.1').allowed, true);
  assert.equal(checkScope(eng, '10.0.0.254').allowed, true);
  assert.equal(checkScope(eng, '10.0.1.1').allowed, false);
});

test('checkScope rejects an IP in an excluded CIDR', () => {
  const eng = new Engagement({
    cwd: '/tmp', title: 'T',
    targets: ['10.0.0.0/16'],
    excludes: ['10.0.1.0/24'],
    authRef: 'email',
  });
  assert.equal(checkScope(eng, '10.0.0.5').allowed, true);
  const r = checkScope(eng, '10.0.1.5');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /excluded/);
});

test('checkScope blocks all targets when emergencyStop is true', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['med.com.bd'], authRef: 'email', emergencyStop: true });
  const r = checkScope(eng, 'med.com.bd');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /Emergency stop/);
});

test('checkScope blocks when engagement is done or cancelled', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['med.com.bd'], authRef: 'email' });
  eng.setStatus('done');
  assert.equal(checkScope(eng, 'med.com.bd').allowed, false);
  eng.setStatus('cancelled');
  assert.equal(checkScope(eng, 'med.com.bd').allowed, false);
  eng.setStatus('active');
  assert.equal(checkScope(eng, 'med.com.bd').allowed, true);
});

test('checkScope respects time window — before start is blocked', () => {
  const future = new Date(Date.now() + 86400000).toISOString(); // tomorrow
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['t.com'], authRef: 'e', windowStart: future });
  const r = checkScope(eng, 't.com');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /not started yet/);
});

test('checkScope respects time window — after end is blocked', () => {
  const past = new Date(Date.now() - 86400000).toISOString(); // yesterday
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['t.com'], authRef: 'e', windowEnd: past });
  const r = checkScope(eng, 't.com');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /expired/);
});

test('inScope is a boolean shorthand for checkScope', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['med.com.bd'], authRef: 'email' });
  assert.equal(eng.inScope('med.com.bd'), true);
  assert.equal(eng.inScope('other.com'), false);
});

// ── Engagement only allows passive by default ─────────────────────────────────

test('Engagement defaults to passive technique only', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['t.com'], authRef: 'e' });
  assert.deepEqual(eng.permittedTechniques, ['passive']);
});

test('Engagement rejects unknown technique strings', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['t.com'], authRef: 'e', permittedTechniques: ['passive', 'hack', 'active'] });
  assert.deepEqual(eng.permittedTechniques, ['passive', 'active']); // 'hack' filtered
});

// ── Persistence ───────────────────────────────────────────────────────────────

test('Engagement round-trips through save/loadEngagement', async () => {
  const dir = tmpDir();
  try {
    const eng = new Engagement({
      cwd: dir, title: 'Web audit', authRef: 'email-2026-12-01',
      targets: ['med.com.bd', '10.0.0.0/24'],
      excludes: ['admin.med.com.bd'],
      permittedTechniques: ['passive', 'active'],
      rateLimitRps: 5,
    });
    eng.setStatus('active');
    await eng.save();

    const loaded = await loadEngagement(dir, eng.id);
    assert.equal(loaded.title, 'Web audit');
    assert.equal(loaded.authRef, 'email-2026-12-01');
    assert.deepEqual(loaded.targets, ['med.com.bd', '10.0.0.0/24']);
    assert.deepEqual(loaded.excludes, ['admin.med.com.bd']);
    assert.equal(loaded.rateLimitRps, 5);
    assert.equal(loaded.inScope('med.com.bd'), true);
    assert.equal(loaded.inScope('admin.med.com.bd'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('listEngagements returns only security-mode missions', async () => {
  const dir = tmpDir();
  try {
    const eng = new Engagement({ cwd: dir, title: 'Audit', targets: ['t.com'], authRef: 'e' });
    const { Mission } = await import('../cli/mission.js');
    const devMission = new Mission({ cwd: dir, title: 'Dev task', mode: 'dev' });
    await eng.save(); await devMission.save();
    const engs = await listEngagements(dir);
    assert.equal(engs.length, 1);
    assert.equal(engs[0].title, 'Audit');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('loadEngagement throws for non-security missions', async () => {
  const dir = tmpDir();
  try {
    const { Mission } = await import('../cli/mission.js');
    const m = new Mission({ cwd: dir, title: 'Dev task', mode: 'dev' });
    await m.save();
    await assert.rejects(() => loadEngagement(dir, m.id), /not a security engagement/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('stopNow sets emergencyStop and pauses the engagement', async () => {
  const dir = tmpDir();
  try {
    const eng = new Engagement({ cwd: dir, title: 'Audit', targets: ['t.com'], authRef: 'e' });
    eng.setStatus('active');
    await eng.save();
    await eng.stopNow();
    assert.equal(eng.emergencyStop, true);
    assert.equal(eng.status, 'paused');
    assert.equal(checkScope(eng, 't.com').allowed, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test('checkScope fails closed when authorization reference is missing', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', targets: ['owned.example'] });
  const result = checkScope(eng, 'owned.example');
  assert.equal(result.allowed, false);
  assert.match(result.reason, /Authorization reference is missing/);
});

test('checkScope fails closed when no allowlisted targets exist', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', authRef: 'approval-123', targets: [] });
  const result = checkScope(eng, 'owned.example');
  assert.equal(result.allowed, false);
  assert.match(result.reason, /no allowlisted targets/);
});

test('checkScope enforces the permitted technique level', () => {
  const passiveOnly = new Engagement({ cwd: '/tmp', title: 'T', authRef: 'approval-123', targets: ['owned.example'] });
  assert.equal(checkScope(passiveOnly, 'owned.example', 'passive').allowed, true);
  assert.equal(checkScope(passiveOnly, 'owned.example', 'active').allowed, false);

  const active = new Engagement({
    cwd: '/tmp', title: 'T', authRef: 'approval-123',
    targets: ['owned.example'], permittedTechniques: ['passive', 'active']
  });
  assert.equal(checkScope(active, 'owned.example', 'active').allowed, true);
});

test('checkScope rejects empty and malformed CIDR targets', () => {
  const eng = new Engagement({ cwd: '/tmp', title: 'T', authRef: 'approval-123', targets: ['10.0.0.0/24'] });
  assert.equal(checkScope(eng, '').allowed, false);
  assert.equal(checkScope(eng, '10.0.0.1', 'passive').allowed, true);
  const malformed = new Engagement({ cwd: '/tmp', title: 'T', authRef: 'approval-123', targets: ['10.0.0.0/24abc'] });
  assert.equal(checkScope(malformed, '10.0.0.1').allowed, false);
});

test('checkScope rejects invalid engagement time-window dates', () => {
  const eng = new Engagement({
    cwd: '/tmp', title: 'T', authRef: 'approval-123',
    targets: ['owned.example'], windowStart: 'not-a-date'
  });
  const result = checkScope(eng, 'owned.example');
  assert.equal(result.allowed, false);
  assert.match(result.reason, /window start is invalid/);
});


test('checkScope does not treat a malformed CIDR as an exact host entry', () => {
  const eng = new Engagement({
    cwd: '/tmp', title: 'T', authRef: 'approval-123',
    targets: ['10.0.0.0/24abc']
  });
  assert.equal(checkScope(eng, '10.0.0.0').allowed, false);
  assert.equal(checkScope(eng, '10.0.0.1').allowed, false);
});

test('checkScope normalizes URL paths and ports to the scoped hostname', () => {
  const eng = new Engagement({
    cwd: '/tmp', title: 'T', authRef: 'approval-123',
    targets: ['https://owned.example']
  });
  assert.equal(checkScope(eng, 'https://owned.example:8443/admin').allowed, true);
  assert.equal(checkScope(eng, 'https://owned.example.attacker.test').allowed, false);
});
