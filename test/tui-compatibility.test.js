import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

test('cli/langgraph-agent.js imports cleanly as ESM module without createRequire ReferenceError', async () => {
  const mod = await import('../cli/langgraph-agent.js');
  assert.equal(typeof mod.LangGraphAgent, 'function', 'LangGraphAgent class should be exported');
  assert.equal(typeof mod.buildAgent, 'function', 'buildAgent function should be exported');
});

test('the TUI graph runs the model, executes a fixture tool, and delivers the result back to the model', async t => {
  const { LangGraphAgent } = await import('../cli/langgraph-agent.js');
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, body: JSON.parse(body) });
    const message = requests.length === 1
      ? { role: 'assistant', content: null, tool_calls: [{
          id: 'call_fixture', type: 'function', function: { name: 'lookup_fixture', arguments: '{"item":"board"}' },
        }] }
      : { role: 'assistant', content: 'The board fixture is ready.' };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: `mock-${requests.length}`, object: 'chat.completion', model: 'fixture', choices: [{
      index: 0, finish_reason: requests.length === 1 ? 'tool_calls' : 'stop', message,
    }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const calls = [];
  const agent = new LangGraphAgent({
    threadId: 'test-thread',
    systemPrompt: 'You are Test Character.',
    modelName: 'fixture',
    provider: { url: `http://127.0.0.1:${server.address().port}/v1`, key: 'fixture' },
    tools: [{ type: 'function', function: { name: 'lookup_fixture', parameters: {
      type: 'object', properties: { item: { type: 'string' } }, required: ['item'],
    } } }],
    toolExecutor: async (name, args, context) => {
      calls.push({ name, args, context });
      return { status: 'ready' };
    },
  });
  const result = await agent.run('Check the board fixture.');
  assert.deepEqual(result, { response: 'The board fixture is ready.', turns: 2, hasToolCalls: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'lookup_fixture');
  assert.deepEqual(calls[0].args, { item: 'board' });
  assert.equal(calls[0].context.sessionId, 'test-thread');
  assert.equal(calls[0].context.toolCallId, 'call_fixture');
  assert.deepEqual(requests.map(request => request.path), ['/v1/chat/completions', '/v1/chat/completions']);
  assert.match(requests[0].body.messages[0].content, /Test Character/);
  assert.equal(requests[1].body.messages.find(message => message.role === 'tool').tool_call_id, 'call_fixture');
  assert.equal((await agent.getHistory()).length, 4);
  agent.clear();
  assert.deepEqual(await agent.getHistory(), []);
});

test('cli/tui.js contains no CommonJS require() calls in ES module', async () => {
  const content = await readFile(resolve(process.cwd(), 'cli/tui.js'), 'utf8');
  const requireCalls = content.match(/\brequire\s*\(/g);
  assert.equal(requireCalls, null, `Found CommonJS require() calls in cli/tui.js: ${requireCalls}`);
});

test('the TUI team can add and run every shipped character', { timeout: 25_000 }, async t => {
  const personaPrompts = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    personaPrompts.push(JSON.parse(body).messages[0].content);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id: 'tui-fixture', model: 'auto', choices: [{
      index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Character responded.' },
    }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const members = ['mahina', 'muhan', 'plastos', 'monk', 'rishad', 'turing', 'sable', 'ada', 'kael'];
  const commands = ['/team', ...members.map(name => `/team add ${name}`),
    '/team remove mahina', '/team add mahina', 'Report your readiness.', '/exit'];
  const child = spawn(process.execPath, [resolve('cli/tui.js')], {
    signal: t.signal,
    env: { ...process.env, FORCE_COLOR: '0', OPENAI_API_KEY: 'fixture',
      OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1` },
  });
  let output = '', pending = '', errors = '';
  child.stdout.on('data', chunk => {
    output += chunk;
    pending += chunk;
    if (pending.endsWith('[IZUKU]> ') && commands.length) {
      pending = '';
      child.stdin.write(commands.shift() + '\n');
    }
  });
  child.stderr.on('data', chunk => { errors += chunk; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, errors);
  assert.match(output, /Removed mahina/);
  assert.equal(personaPrompts.length, 10, errors || output);
  assert.equal(new Set(personaPrompts.map(prompt => prompt.split('\n')[0])).size, 10);
  assert.equal((output.match(/→ Character responded\./g) || []).length, 10);
});

test('cli/tui.js and cli/langgraph-agent.js pass node --check syntax validation', async () => {
  const check = async (filePath) => {
    return new Promise((res, rej) => {
      const child = spawn(process.execPath, ['--check', filePath], { stdio: 'pipe' });
      let err = '';
      child.stderr.on('data', d => { err += d.toString(); });
      child.on('close', code => {
        if (code === 0) res();
        else rej(new Error(`node --check ${filePath} failed with code ${code}: ${err}`));
      });
    });
  };

  await check(resolve(process.cwd(), 'cli/tui.js'));
  await check(resolve(process.cwd(), 'cli/langgraph-agent.js'));
});

test('cli/tui.js boots and handles /session command without CommonJS or ESM runtime crashes', async () => {
  const child = spawn(process.execPath, [resolve(process.cwd(), 'cli/tui.js')], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', d => { stdout += d.toString(); });
  child.stderr.on('data', d => { stderr += d.toString(); });

  child.stdin.write('/session\n/exit\n');
  child.stdin.end();

  const code = await new Promise((res) => {
    child.on('close', res);
  });

  assert.equal(code, 0, `cli/tui.js should exit with 0, got ${code}. Stderr: ${stderr}`);
  assert.match(stdout, /💾 Session:/, 'should render session details');
  assert.match(stdout, /Persisted:\s+yes/, 'should display persisted session status');
  assert.ok(!stderr.includes('ReferenceError'), `stderr must not contain ReferenceError: ${stderr}`);
});
