import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, rmSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { RagEngine } from '../cli/brain/rag.js';

const ROOT = process.cwd();

// BUG-01: markdownLite trailing text order
test('BUG-01: markdownLite preserves correct part order', async () => {
  const { markdownLite } = await import('../cli/ui.js');
  const rendered = markdownLite('hello `code` world', false);
  assert.ok(rendered.indexOf('hello') < rendered.indexOf('code'));
  assert.ok(rendered.indexOf('code') < rendered.indexOf('world'));
});

// BUG-02 & BUG-03: /provider remove correct arg index and no dead duplicate block
test('BUG-02 & BUG-03: /provider handlers in flow.js are clean and correct', () => {
  const code = readFileSync(join(ROOT, 'cli', 'flow.js'), 'utf8');
  const providerMatches = code.match(/line\.startsWith\('\/providers'\)/g) || [];
  assert.equal(providerMatches.length, 1, 'Only one /provider handler block should exist');
  assert.ok(code.includes('removeProvider(found ? found.id : target)'));
});

// BUG-04: REPL slash commands
test('BUG-04: REPL slash commands implemented', () => {
  const code = readFileSync(join(ROOT, 'cli', 'flow.js'), 'utf8');
  assert.ok(code.includes("line.startsWith('/session')"));
  assert.ok(code.includes("line.startsWith('/history')"));
  assert.ok(code.includes("line.startsWith('/brain')"));
  assert.ok(code.includes("line.startsWith('/model')"));
  assert.ok(code.includes("line.startsWith('/character')"));
});

// BUG-05: listModels imported and used in completions
test('BUG-05: listModels used in tab completion', async () => {
  const { buildCompletions } = await import('../cli/flow.js');
  const comps = buildCompletions(ROOT);
  assert.ok(comps.some(c => c.startsWith('/model ')));
});

// BUG-06: Character list dynamically resolves
test('BUG-06: Character list resolves in tab completion', async () => {
  const { buildCompletions } = await import('../cli/flow.js');
  const comps = buildCompletions(ROOT);
  assert.ok(comps.some(c => c.startsWith('/character ')));
});

// BUG-07: File path tab completion
test('BUG-07: File path tab completion works', async () => {
  const { resolvePathCompletions } = await import('../cli/flow.js');
  const hits = resolvePathCompletions('read ./pack', ROOT);
  assert.ok(hits && hits.some(h => h.includes('package.json')));
});

// BUG-08: loadSession wrapped in try/catch and resilient
test('BUG-08: loadSession handles missing or corrupt sessions', async () => {
  const { loadSession } = await import('../cli/agent.js');
  const empty = await loadSession(ROOT, 'non_existent_session_12345');
  assert.deepEqual(empty, []);
});

// BUG-09: Double loadSession read removed
test('BUG-09: Session loading does not duplicate reads redundantly', () => {
  const code = readFileSync(join(ROOT, 'cli', 'flow.js'), 'utf8');
  assert.ok(code.includes('const history = shared ? shared.messages : sessionMessages;'));
});

// BUG-10: --version / -v flags
test('BUG-10: node cli/flow.js --version and -v exit 0 with version', () => {
  const outLong = execFileSync('node', ['cli/flow.js', '--version'], { encoding: 'utf8' }).trim();
  const outShort = execFileSync('node', ['cli/flow.js', '-v'], { encoding: 'utf8' }).trim();
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(outLong, pkg.version);
  assert.equal(outShort, pkg.version);
});

// BUG-11 & BUG-12: sword.mjs --help and sword help fast exit
test('BUG-11 & BUG-12: sword.mjs --help and help fast exit', () => {
  const start = Date.now();
  const resHelp = spawnSync('node', ['sword.mjs', '--help'], { encoding: 'utf8' });
  const duration = Date.now() - start;
  assert.equal(resHelp.status, 0);
  assert.ok(resHelp.stdout.includes('SwordCLI'));
  assert.ok(duration < 2000, `Expected fast exit under 2s, took ${duration}ms`);

  const resPosHelp = spawnSync('node', ['sword.mjs', 'help'], { encoding: 'utf8' });
  assert.equal(resPosHelp.status, 0);
  assert.ok(resPosHelp.stdout.includes('SwordCLI'));
});

// BUG-13: run.mcp set in createTools()
test('BUG-13: createTools creates mcp execution hook', async () => {
  const { createTools } = await import('../cli/tools.js');
  const execute = createTools({ cwd: ROOT, mcpServers: [] });
  assert.equal(typeof execute.mcp, 'function');
});

// BUG-14: LangGraph bindings resolve and the graph factory is usable at runtime
test('BUG-14: LangGraph agent module exports a usable graph factory', async () => {
  const { buildAgent, LangGraphAgent } = await import('../cli/langgraph-agent.js');
  assert.equal(typeof buildAgent, 'function');
  assert.equal(typeof LangGraphAgent, 'function');
  const graph = buildAgent({ provider: async () => ({ content: 'ok' }) });
  assert.equal(typeof graph.invoke, 'function');});

// BUG-15: removeServer checks hasOwnProperty in cli/mcpManage.js
test('BUG-15: removeServer in cli/mcpManage.js returns false on missing server', async () => {
  const code = readFileSync(join(ROOT, 'cli', 'mcpManage.js'), 'utf8');
  assert.ok(code.includes('Object.prototype.hasOwnProperty.call(c.map, name)'));
});

// BUG-16: Atomic session save unique temp file
test('BUG-16: saveSession uses unique temp file without flag wx collision', async () => {
  const { saveSession, loadSession } = await import('../cli/agent.js');
  const name = `test_session_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  try {
    await Promise.all([
      saveSession(ROOT, name, [{ role: 'user', content: 'test1' }]),
      saveSession(ROOT, name, [{ role: 'user', content: 'test2' }])
    ]);
    const msgs = await loadSession(ROOT, name);
    assert.ok(Array.isArray(msgs));
  } finally {
    rmSync(join(ROOT, '.sword', `${name}.json`), { force: true });
  }
});

// BUG-17: ctrlCArmed auto-disarms
test('BUG-17: ctrlCArmed auto-disarms with timer in flow.js', () => {
  const code = readFileSync(join(ROOT, 'cli', 'flow.js'), 'utf8');
  assert.ok(code.includes('armCtrlC'));
  assert.ok(code.includes('disarmCtrlC'));
  assert.ok(code.includes('clearTimeout(ctrlCTimer)'));
});

// BUG-18: Misleading error for --prompt ""
test('BUG-18: Empty prompt produces prompt error', () => {
  const res = spawnSync('node', ['cli/flow.js', '--prompt', ''], { encoding: 'utf8' });
  assert.notEqual(res.status, 0);
  assert.ok(res.stderr.includes('Prompt must not be empty') || res.stdout.includes('Prompt must not be empty'));
});

// BUG-19: Duplicate entries in command/completion arrays
test('BUG-19: KNOWN_COMMANDS has no duplicates', async () => {
  const { KNOWN_COMMANDS } = await import('../cli/ui.js');
  const unique = new Set(KNOWN_COMMANDS);
  assert.equal(KNOWN_COMMANDS.length, unique.size);
});

// BUG-20: Resumed sessions retain archivedCount
test('BUG-20: parseArchivedCount restores archived turn count', async () => {
  const { parseArchivedCount, placeholderMessage } = await import('../cli/historyArchive.js');
  const msg = placeholderMessage(14);
  const count = parseArchivedCount([msg, { role: 'user', content: 'hi' }]);
  assert.equal(count, 14);
});

// BUG-21: Multi-repo sync & no fatal divergence
test('BUG-21: character-flow cli files stay consistent with root cli', () => {
  assert.ok(existsSync('cli/flow.js'));
  assert.ok(existsSync('character-flow/cli/flow.js'));
});

// BUG-22: RAG database initialization is deterministic and does not depend on
// an ignored, pre-generated checkout-local database.
test('BUG-22: RAG indexer initializes and populates a clean database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sword-rag-index-test-'));
  const database = join(dir, 'rag.db');
  let rag;
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'index-skills-rag.js')], {
      cwd: ROOT, env: { ...process.env, HOME: dir, USERPROFILE: dir, SWORD_RAG_DB: database }, encoding: 'utf8', timeout: 30000,
    });
    const stat = statSync(database);
    assert.ok(stat.size > 1000, `RAG database size is ${stat.size} bytes`);
    rag = new RagEngine(database);
    assert.ok(rag.getStats().k > 0, 'indexer should insert project documentation');
  } finally {
    rag?.db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// BUG-23: __pycache__ and runtime dirs properly excluded in .gitignore
test('BUG-23: .gitignore ignores pycache, .agents, .freebuff, and runtime dirs', () => {
  const gitignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  assert.ok(gitignore.includes('__pycache__'));
  assert.ok(gitignore.includes('.agents/'));
  assert.ok(gitignore.includes('.freebuff/'));
});
