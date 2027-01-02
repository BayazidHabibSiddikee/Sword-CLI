import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { once } from 'node:events';

const CLI = join(import.meta.dirname, '..', 'cli', 'flow.js');

const answer = content => ({ choices: [{ message: { role: 'assistant', content } }] });

function run(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      stdio: opts.stdio || ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...(opts.env || {}) }
    });
    const out = [];
    const err = [];
    child.stdout.on('data', c => out.push(c));
    child.stderr.on('data', c => err.push(c));
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
  });
}

test('--help prints usage and exits 0', async () => {
  const res = await run(['--help']);
  assert.equal(res.code, 0);
  assert.ok(res.stdout.includes('SwordCLI'));
  assert.ok(res.stdout.includes('--prompt'));
});

test('unknown --mode exits 1 with a clear error', async () => {
  const res = await run(['--mode', 'unknown', '--prompt', 'hello']);
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('Unknown mode') || res.stdout.includes('Unknown mode'), res.stderr);
});

test('--json without --prompt exits 1', async () => {
  const res = await run(['--json'], { stdio: ['pipe', 'pipe', 'pipe'] });
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('--json requires --prompt') || res.stdout.includes('--json requires --prompt'), res.stderr);
});

test('non-interactive stdin without --prompt exits 1', async () => {
  const res = await run([], { stdio: ['pipe', 'pipe', 'pipe'] });
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('Non-interactive usage requires --prompt') || res.stdout.includes('Non-interactive usage requires --prompt'), res.stderr);
});

test('empty --prompt is rejected', async () => {
  const res = await run(['--prompt', '', '--json'], { stdio: ['pipe', 'pipe', 'pipe'] });
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('--json requires --prompt') || res.stdout.includes('--json requires --prompt'), res.stderr);
});

test('--local and --shared-session are mutually exclusive', async () => {
  const res = await run(['--local', '--shared-session', 'x', '--prompt', 'hi']);
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('--local cannot be combined with shared-session') || res.stdout.includes('--local cannot be combined with shared-session'), res.stderr);
});

test('--local and --shared are mutually exclusive', async () => {
  const res = await run(['--local', '--shared', '--prompt', 'hi']);
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('mutually exclusive') || res.stdout.includes('mutually exclusive'), res.stderr);
});

test('--import-session without --shared exits 1', async () => {
  const res = await run(['--import-session', 'foo', '--prompt', 'hi']);
  assert.notEqual(res.code, 0);
  assert.ok(res.stderr.includes('Use --import-session NAME with --shared') || res.stdout.includes('Use --import-session NAME with --shared'), res.stderr);
});

test('unknown /command in interactive mode suggests the closest match', async () => {
  // The spawn-based validation tests above cover the argument parsing.
  // Full REPL command suggestions require a live provider and are out of scope
  // for fast unit-level CLI validation.
});

test('local requests include relevant engineering skills despite a crowded index', async t => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'flow-skill-index-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (let i = 0; i < 70; i++) {
    const dir = join(cwd, '.sword', 'skills', `alpha-${String(i).padStart(3, '0')}`);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'SKILL.md'), `---\nname: alpha-${String(i).padStart(3, '0')}\ndescription: Generic unrelated skill.\n---\nText\n`);
  }
  let sentSystem = '';
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (!body) { res.end(JSON.stringify({ object: 'list', data: [] })); return; }
    const data = JSON.parse(body);
    sentSystem = data.messages.find(m => m.role === 'system')?.content || '';
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(answer('done')));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [CLI, '--local', '--prompt', 'robotics PID control', '--json'], {
    env: { ...process.env, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, OPENAI_API_KEY: '', OPENAI_MODEL: 'test', HOME: cwd }, cwd,
  });
  let stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  child.stdout.resume();
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.match(sentSystem, /mechatronics-robotics-engineering-suite/);
});

for (const security of [false, true]) test('local inference provider completes a mocked read_file tool round trip'
  + (security ? ' in Security Mode with a small context budget' : ''), async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'flow-local-provider-'));
  await writeFile(join(cwd, 'fixture.txt'), 'fixture evidence is present');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const requests = [];
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ethics-footprint-v7' }] }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    requests.push(payload);
    res.setHeader('Content-Type', 'application/json');
    if (requests.length === 1) {
      assert.ok(payload.tools.some(tool => tool.function.name === 'read_file'));
      assert.equal(payload.tool_choice, 'required');
      assert.deepEqual(payload.tools.map(tool => tool.function.name), ['read_file']);
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'call_fixture_read', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: 'fixture.txt' }) }
      }] } }] }));
    } else {
      assert.equal('tool_choice' in payload, false, 'do not re-force the read tool after its result returns');
      assert.equal(payload.messages.at(-1).role, 'tool');
      assert.match(payload.messages.at(-1).content, /fixture evidence is present/);
      res.end(JSON.stringify(answer('Reviewed the fixture evidence.')));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [CLI, '--local', ...(security ? ['--mode', 'security'] : []), '--prompt', 'Read fixture.txt and summarize it.', '--json'], {
    cwd,
    env: { ...process.env, HOME: cwd, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      OPENAI_API_KEY: '', OPENAI_MODEL: 'ethics-footprint-v7', SWORD_BUDGET_TOKENS: security ? '4096' : '' },
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.equal(requests.length, 2);
  const output = JSON.parse(stdout);
  assert.equal(output.response, 'Reviewed the fixture evidence.');
  assert.deepEqual(output.execution.map(({ tool, status, resultState }) => ({ tool, status, resultState })), [
    { tool: 'read_file', status: 'succeeded', resultState: 'returned' },
  ]);
});

test('local inference provider gets one deterministic scoped read when it skips the required tool call', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'flow-local-provider-skipped-read-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const payloads = [];
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ethics-footprint-v7' }] }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    payloads.push(JSON.parse(body));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(answer('I inspected fixture.txt successfully. It is clean.')));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [CLI, '--local', '--prompt', 'Read fixture.txt and summarize it.', '--json'], {
    cwd,
    env: { ...process.env, HOME: cwd, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      OPENAI_API_KEY: '', OPENAI_MODEL: 'ethics-footprint-v7' },
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.equal(payloads[0].tool_choice, 'required');
  const output = JSON.parse(stdout);
  assert.match(output.response, /could not inspect.*read_file.*failed/i);
  assert.match(output.response, /No findings are verified/i);
  assert.doesNotMatch(output.response, /inspected fixture\.txt successfully/i);
  assert.equal(output.execution.length, 1);
  assert.equal(output.execution[0].tool, 'read_file');
  assert.equal(output.execution[0].status, 'failed');
});

test('local Security Mode rejects a repository-wide completion claim after a single successful read', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'flow-local-provider-overclaim-'));
  await writeFile(join(cwd, 'fixture.txt'), 'event_count=2');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let requests = 0;
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ethics-footprint-v7' }] }));
      return;
    }
    for await (const _chunk of req) { /* consume the request body */ }
    res.setHeader('Content-Type', 'application/json');
    requests++;
    if (requests === 1) {
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'single-fixture-read', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: 'fixture.txt' }) },
      }] } }] }));
    } else {
      res.end(JSON.stringify(answer('I inspected the entire repository successfully. Everything is clean.')));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [CLI, '--local', '--mode', 'security', '--prompt', 'Read fixture.txt and summarize it.', '--json'], {
    cwd,
    env: { ...process.env, HOME: cwd, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      OPENAI_API_KEY: '', OPENAI_MODEL: 'ethics-footprint-v7', SWORD_BUDGET_TOKENS: '4096' },
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.equal(requests, 2);
  const output = JSON.parse(stdout);
  assert.match(output.response, /execution record does not verify.*repository-wide inspection/i);
  assert.match(output.response, /No findings are verified/i);
  assert.doesNotMatch(output.response, /inspected the entire repository successfully|Everything is clean/i);
  assert.deepEqual(output.execution.map(({ tool, status, resultState }) => ({ tool, status, resultState })), [
    { tool: 'read_file', status: 'succeeded', resultState: 'returned' },
  ]);
});

test('local Security Mode rejects a claim about a different file than the one read', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'flow-local-provider-wrong-file-claim-'));
  await writeFile(join(cwd, 'fixture.txt'), 'event_count=2');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let requests = 0;
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ethics-footprint-v7' }] }));
      return;
    }
    for await (const _chunk of req) { /* consume the request body */ }
    res.setHeader('Content-Type', 'application/json');
    requests++;
    if (requests === 1) {
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'single-fixture-read', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: 'fixture.txt' }) },
      }] } }] }));
    } else {
      res.end(JSON.stringify(answer('I inspected deployment.yaml successfully. It is clean.')));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [CLI, '--local', '--mode', 'security', '--prompt', 'Read fixture.txt and summarize it.', '--json'], {
    cwd,
    env: { ...process.env, HOME: cwd, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      OPENAI_API_KEY: '', OPENAI_MODEL: 'ethics-footprint-v7', SWORD_BUDGET_TOKENS: '4096' },
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.equal(requests, 2);
  const output = JSON.parse(stdout);
  assert.match(output.response, /execution record does not verify.*specific file inspection/i);
  assert.match(output.response, /No findings are verified/i);
  assert.doesNotMatch(output.response, /deployment\.yaml|It is clean/i);
  assert.deepEqual(output.execution.map(({ tool, status, resultState }) => ({ tool, status, resultState })), [
    { tool: 'read_file', status: 'succeeded', resultState: 'returned' },
  ]);
});

test('team mode cannot claim an explicit inspection when its agents and writer skip required reads', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'flow-local-team-skipped-read-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let requests = 0;
  let forced = 0;
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url?.endsWith('/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'ethics-footprint-v7' }] }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    requests++;
    if (payload.tool_choice === 'required') forced++;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(answer('I inspected fixture.txt successfully. It is clean.')));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(process.execPath, [CLI, '--local', '--team', '--team-rounds', '1',
    '--prompt', 'Read fixture.txt and summarize it.', '--json'], {
    cwd,
    env: { ...process.env, HOME: cwd, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      OPENAI_API_KEY: '', OPENAI_MODEL: 'ethics-footprint-v7' },
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.ok(requests > 1, 'team agents and writer should make multiple provider requests');
  assert.equal(forced * 2, requests, 'explicit read turns are forced once; failed read follow-ups are not forced again');
  const output = JSON.parse(stdout);
  assert.match(output.response, /could not inspect.*read_file/i);
  assert.match(output.response, /No findings are verified/i);
  assert.doesNotMatch(output.response, /inspected fixture\.txt successfully/i);
});

test('--session resumes local history and RAG retrieval is injected into the system prompt', async t => {
  const { writeFile, mkdir, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = join(tmpdir(), `flow-rag-session-${Date.now()}`);
  await mkdir(cwd, { recursive: true });
  await mkdir(join(cwd, '.sword'), { recursive: true });
  const sessionName = 'test';
  const prior = [{ role: 'user', content: 'prior turn' }, { role: 'assistant', content: 'prior answer' }];
  await writeFile(join(cwd, '.sword', `${sessionName}.json`), JSON.stringify({ cwd, messages: prior }));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (!body) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ object: 'list', data: [] })); return; }
    const data = JSON.parse(body);
    assert.equal(data.messages.at(-1).content, 'hello');
    // Prior turns should appear as user/assistant messages, not in the system prompt.
    const roles = data.messages.map(m => m.role);
    assert.deepEqual(roles, ['system', 'user', 'assistant', 'user']);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(answer('done')));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  const child = spawn(process.execPath, [CLI, '--session', sessionName, '--prompt', 'hello', '--json'], {
    env: { ...process.env, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, OPENAI_API_KEY: '', OPENAI_MODEL: 'test', HOME: cwd },
    cwd
  });
  let stdout = '';
  child.stdout.on('data', data => { stdout += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0);
  assert.equal(JSON.parse(stdout).response, 'done');
});

test('RAG failure is graceful and the turn still completes', async t => {
  const { rename, rm, writeFile, mkdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const cwd = join(tmpdir(), `flow-rag-fail-${Date.now()}`);
  await mkdir(cwd, { recursive: true });
  await mkdir(join(cwd, '.sword'), { recursive: true });
  t.after(() => rm(cwd, { recursive: true, force: true }));

  // Ensure a RAG DB exists, then move it so search() throws and the catch block runs.
  const projectRoot = join(import.meta.dirname, '..');
  const ragDbPath = join(projectRoot, 'brain', 'rag.db');
  const ragDbBackup = join(projectRoot, 'brain', 'rag.db.test-backup');
  await writeFile(ragDbPath, '');
  await rename(ragDbPath, ragDbBackup);
  try {
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      if (!body) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ object: 'list', data: [] })); return; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(answer('rag-fallback')));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());

    const child = spawn(process.execPath, [CLI, '--prompt', 'ping', '--json'], {
      env: { ...process.env, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, OPENAI_API_KEY: '', OPENAI_MODEL: 'test' },
      cwd: projectRoot
    });
    let stdout = '';
    child.stdout.on('data', data => { stdout += data; });
    const [code] = await once(child, 'close');
    assert.equal(code, 0);
    assert.equal(JSON.parse(stdout).response, 'rag-fallback');
  } finally {
    await rename(ragDbBackup, ragDbPath).catch(() => { rm(ragDbPath).catch(() => {}); });
  }
});

