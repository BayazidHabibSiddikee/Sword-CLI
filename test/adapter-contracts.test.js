// Phase 1 contract tests: MCP adapter, local tool adapter, tool result normaliser,
// session versioning.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// ── Tool result contract ──────────────────────────────────────────────────────

import { toolResult, isToolError, summariseResult } from '../cli/tool-result.js';

test('toolResult normalises a successful object result', () => {
  const r = toolResult('read_file', { path: '/foo.js', content: 'abc', lines: 1 }, 42);
  assert.equal(r.ok, true);
  assert.equal(r.tool, 'read_file');
  assert.equal(r.durationMs, 42);
  assert.equal(r.error, null);
  assert.equal(r.truncated, false);
  assert.equal(r.sandbox, null);
  assert.deepEqual(r.payload, { path: '/foo.js', content: 'abc', lines: 1 });
});

test('toolResult normalises a failed result with error field', () => {
  const r = toolResult('write_file', { error: 'permission denied' }, 10);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'permission denied');
  assert.equal(r.payload, null);
});

test('toolResult handles null/undefined without throwing', () => {
  const a = toolResult('list_files', null, 0);
  assert.equal(a.ok, false);
  assert.match(a.error, /no output/);
  const b = toolResult('list_files', undefined, 0);
  assert.equal(b.ok, false);
});

test('toolResult is idempotent — re-wrapping returns the same object', () => {
  const r1 = toolResult('web_search', { query: 'test', results: [] }, 5);
  const r2 = toolResult('web_search', r1, 999);
  // idempotent: second call returns same object without changing durationMs
  assert.equal(r2, r1);
});

test('toolResult preserves sandbox and truncated fields from run_command', () => {
  const raw = { stdout: 'hi', stderr: '', exitCode: 0, truncated: true, sandbox: 'bwrap' };
  const r = toolResult('run_command', raw, 300);
  assert.equal(r.sandbox, 'bwrap');
  assert.equal(r.truncated, true);
  assert.equal(r.ok, true);
});

test('isToolError returns correct boolean', () => {
  assert.equal(isToolError(toolResult('t', { error: 'boom' }, 0)), true);
  assert.equal(isToolError(toolResult('t', { path: 'x' }, 0)), false);
  assert.equal(isToolError(null), true);
});

test('summariseResult picks the most useful field', () => {
  assert.equal(summariseResult(toolResult('read_file', { path: '/a.ts', content: '' }, 0)), '/a.ts');
  assert.equal(summariseResult(toolResult('run_command', { stdout: '', exitCode: 1 }, 0)), 'exit=1');
  assert.equal(summariseResult(toolResult('web_search', { query: 'nmap', results: [] }, 0)), '"nmap"');
  assert.equal(summariseResult(null), '');
  assert.equal(summariseResult(toolResult('x', { error: 'oops' }, 0)), 'oops');
});

// ── MCP adapter contract ──────────────────────────────────────────────────────

import {
  isMcpToolName, isMcpMutating,
} from '../cli/mcp/dispatch.js';

test('isMcpToolName identifies mcp__ prefix correctly', () => {
  assert.equal(isMcpToolName('mcp__myserver__tool'), true);
  assert.equal(isMcpToolName('mcp__a__b__c'), true);
  assert.equal(isMcpToolName('mcp__only'), true);    // just needs mcp__ prefix
  assert.equal(isMcpToolName('read_file'), false);
  assert.equal(isMcpToolName(''), false);
  assert.equal(isMcpToolName(null), false);
});

test('isMcpMutating classifies write verbs and treats unknowns as mutating', () => {
  // Known read-only verbs should NOT be mutating
  assert.equal(isMcpMutating('mcp__s__read'), false);
  assert.equal(isMcpMutating('mcp__s__get'), false);
  assert.equal(isMcpMutating('mcp__s__list'), false);
  assert.equal(isMcpMutating('mcp__s__search'), false);
  // Write verbs ARE mutating
  assert.equal(isMcpMutating('mcp__s__write'), true);
  assert.equal(isMcpMutating('mcp__s__create'), true);
  assert.equal(isMcpMutating('mcp__s__delete'), true);
  assert.equal(isMcpMutating('mcp__s__update'), true);
  // Non-MCP names return false (no classification needed)
  assert.equal(isMcpMutating('read_file'), false);
});

test('MCP names never shadow built-in tool names', async () => {
  const { BUILTIN_TOOL_NAMES } = await import('../cli/mcpConfig.js');
  for (const name of BUILTIN_TOOL_NAMES) {
    assert.equal(isMcpToolName(name), false,
      `Built-in tool "${name}" must not look like an MCP name`);
  }
});

// ── Session versioning contract ───────────────────────────────────────────────

import { loadSession, saveSession, SESSION_VERSION } from '../cli/agent.js';

test('SESSION_VERSION is a positive integer', () => {
  assert.ok(Number.isInteger(SESSION_VERSION) && SESSION_VERSION >= 1);
});

test('saveSession writes version field, cwd, savedAt, and messages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-session-'));
  try {
    await saveSession(dir, 'test', [{ role: 'user', content: 'hi' }]);
    const { readFileSync } = await import('node:fs');
    const data = JSON.parse(readFileSync(join(dir, '.sword', 'test.json'), 'utf8'));
    assert.equal(data.version, SESSION_VERSION);
    assert.equal(data.cwd, dir);
    assert.ok(typeof data.savedAt === 'string' && data.savedAt.length > 0);
    assert.deepEqual(data.messages, [{ role: 'user', content: 'hi' }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadSession migrates v1 file (no version field) silently', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-v1-'));
  try {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(join(dir, '.sword'), { recursive: true });
    // Write a v1 file (no version field)
    writeFileSync(join(dir, '.sword', 'old.json'), JSON.stringify({
      cwd: dir,
      messages: [{ role: 'user', content: 'legacy' }],
    }));
    const msgs = await loadSession(dir, 'old');
    assert.deepEqual(msgs, [{ role: 'user', content: 'legacy' }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadSession rejects a session version newer than SESSION_VERSION', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-future-'));
  try {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(join(dir, '.sword'), { recursive: true });
    writeFileSync(join(dir, '.sword', 'future.json'), JSON.stringify({
      version: SESSION_VERSION + 10,
      cwd: dir,
      messages: [{ role: 'user', content: 'hi' }],
    }));
    await assert.rejects(
      () => loadSession(dir, 'future'),
      /newer than this SwordCLI build/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadSession rejects session with wrong cwd', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-cwd-'));
  try {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(join(dir, '.sword'), { recursive: true });
    writeFileSync(join(dir, '.sword', 'mismatch.json'), JSON.stringify({
      version: SESSION_VERSION, cwd: '/some/other/path',
      messages: [{ role: 'user', content: 'hi' }],
    }));
    await assert.rejects(() => loadSession(dir, 'mismatch'), /Invalid session/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadSession returns empty array for non-existent session', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-empty-'));
  try {
    const msgs = await loadSession(dir, 'nonexistent');
    assert.deepEqual(msgs, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── Local tool adapter: approval and scope boundary ──────────────────────────

import { createTools } from '../cli/tools.js';

test('createTools approve=false blocks write_file — returns error or throws', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-tools-'));
  try {
    const execute = createTools({ cwd: dir, approve: async () => false });
    // Approval denied — may return { error } or throw; both are correct refusals
    let denied = false;
    try {
      const result = await execute('write_file', { path: 'test.txt', content: 'x' });
      denied = !!(result?.error);
    } catch (e) {
      denied = /denied|Action denied/i.test(e.message);
    }
    assert.ok(denied, 'denied write should produce an error or throw with denial message');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createTools write_file is confined to the project directory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-scope-'));
  try {
    const execute = createTools({ cwd: dir, approve: async () => true });
    // Traversal attempt: ../ should be refused (error or throw)
    let refused = false;
    try {
      const r = await execute('write_file', { path: '../escape.txt', content: 'x' });
      refused = !!(r?.error);
    } catch (e) {
      refused = true;  // throw = also refused
    }
    assert.ok(refused, `Path traversal should be refused`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── Scope enforcement in createTools ─────────────────────────────────────────

import { Engagement } from '../cli/engagement.js';
import { mkdtempSync as _mkdtempScope, rmSync as _rmSync2 } from 'node:fs';
import { join as _joinScope } from 'node:path';
import { tmpdir as _tmpdirScope } from 'node:os';
function tmpDirScope() { return _mkdtempScope(_joinScope(_tmpdirScope(), 'sword-scope-')); }

test('fetch_web throws [scope] error when target is out of engagement scope', async () => {
  const dir = tmpDirScope();
  try {
    const eng = new Engagement({
      cwd: dir, title: 'Test', authRef: 'test',
      targets: ['allowed.example.com'],
      excludes: [],
    });
    eng.setStatus('active');
    const execute = createTools({ cwd: dir, approve: async () => true, engagement: eng });
    // out-of-scope target — enforceScope throws, which propagates as an error
    let caughtScopeError = false;
    try {
      await execute('fetch_web', { url: 'https://evil.com/page' });
    } catch (e) {
      if (/scope|out of engagement/i.test(String(e))) caughtScopeError = true;
      else throw e; // re-throw unexpected errors
    }
    assert.ok(caughtScopeError, 'out-of-scope fetch_web should throw a scope error');
  } finally { _rmSync2(dir, { recursive: true, force: true }); }
});

test('fetch_web succeeds when target is within engagement scope', async () => {
  const dir = tmpDirScope();
  try {
    const eng = new Engagement({
      cwd: dir, title: 'Test', authRef: 'test',
      targets: ['httpbin.org'],
    });
    eng.setStatus('active');
    const execute = createTools({ cwd: dir, approve: async () => true, engagement: eng });
    // Should not throw scope error (network may fail — that's ok)
    let scopeError = false;
    try { await execute('fetch_web', { url: 'https://httpbin.org/get' }); }
    catch (e) { if (/scope/i.test(String(e))) scopeError = true; }
    assert.equal(scopeError, false, 'in-scope URL should not raise a scope error');
  } finally { _rmSync2(dir, { recursive: true, force: true }); }
});

test('fetch_web with no engagement has no scope restriction', async () => {
  const dir = tmpDirScope();
  try {
    const execute = createTools({ cwd: dir, approve: async () => true });
    // No engagement — scope check is skipped entirely
    let scopeError = false;
    try { await execute('fetch_web', { url: 'https://example.com' }); }
    catch (e) { if (/scope/i.test(String(e))) scopeError = true; }
    assert.equal(scopeError, false);
  } finally { _rmSync2(dir, { recursive: true, force: true }); }
});

test('labResult with null exitCode is ok:false and sets killed:true', async () => {
  const { labResult: lr } = await import('../cli/lab/adapter-base.js');
  const r = lr({ adapter: 'kicad', action: 'drc', spawnResult: { exitCode: null, stdout: '', stderr: '', available: true } });
  assert.equal(r.ok, false, 'null exit code must not be ok:true');
  assert.equal(r.killed, true, 'null exit code on available process should set killed:true');
});

test('labResult with exitCode 0 is ok:true', async () => {
  const { labResult: lr } = await import('../cli/lab/adapter-base.js');
  const r = lr({ adapter: 'kicad', action: 'version', spawnResult: { exitCode: 0, stdout: '10.0.8', stderr: '', available: true } });
  assert.equal(r.ok, true);
  assert.equal(r.killed, false);
});


test('Windows run_command invokes npm through node without a shell', {
  skip: process.platform !== 'win32',
}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-npm-command-'));
  try {
    const { createTools } = await import('../cli/tools.js');
    const execute = createTools({ cwd: dir, approve: async () => true, timeout: 10000 });
    const result = await execute('run_command', { command: 'npm', args: ['--version'] });
    assert.equal(result.exitCode, 0, result.stderr || result.stdout);
    assert.match(result.stdout.trim(), /^\\d+\\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
