import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';

const root = fileURLToPath(new URL('../', import.meta.url));
async function sword(args, env = {}) {
  const command = process.platform === 'win32' ? process.execPath : 'npm';
  const npmArgs = process.platform === 'win32'
    ? [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), 'run', '--silent', 'sword', '--', ...args]
    : ['run', '--silent', 'sword', '--', ...args];
  const child = spawn(command, npmArgs, {
    cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(child, 'close');
  return { code, stdout, stderr };
}
test('root npm run sword forwards --help to the CLI', async () => {
  const result = await sword(['--help']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Usage: sword/);
  assert.match(result.stdout, /--mode\s+MODE/);
});
test('root launcher preserves project cwd and forwards task arguments', async t => {
  let created, received;
  const session = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'SwordCLI session',
    workdir: root.replace(/[\\/]+$/, ''),
    mode: 'marketing-video',
    model: 'fixture',
  };
  const messages = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.method === 'POST' && req.url === '/api/agent/sessions') {
      created = JSON.parse(body);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: session }));
      return;
    }
    if (req.method === 'GET' && req.url === `/api/agent/sessions/${session.id}?limit=5000`) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        data: {
          ...session,
          recentMessages: messages.map((message, index) => ({
            ...message, id: index + 1, session_id: session.id, seq: index + 1,
            tool_calls: null, tool_call_id: null, name: null,
          })),
        },
      }));
      return;
    }
    if (req.method === 'POST' && req.url === `/api/agent/sessions/${session.id}/messages`) {
      received = JSON.parse(body);
      messages.push(
        { role: 'user', content: received.content },
        { role: 'assistant', content: 'Launcher works' },
      );
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end([
        `data: ${JSON.stringify({ type: 'token', delta: 'Launcher works' })}\n\n`,
        `data: ${JSON.stringify({ type: 'done', text: 'Launcher works', turns: 1 })}\n\n`,
      ].join(''));
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    if (!body || req.url.startsWith('/v1/models')) {
      res.end(JSON.stringify({ object: 'list', data: [] })); return;
    }
    res.writeHead(404);
    res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const result = await sword(['--mode', 'marketing-video', '--prompt', 'Plan a campaign', '--json'], {
    OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
    SWORD_API_PORT: String(server.address().port),
    SWORD_BACKEND_PORT: String(server.address().port),
    SWORD_WEB_PORT: String(server.address().port),
    OPENAI_API_KEY: '', OPENAI_MODEL: 'fixture'
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).response, 'Launcher works');
  assert.equal(created.workdir, root.replace(/[\\/]+$/, ''));
  assert.equal(created.mode, 'marketing-video');
  assert.deepEqual(received, { content: 'Plan a campaign' });
  assert.deepEqual(messages.slice(-2), [
    { role: 'user', content: 'Plan a campaign' },
    { role: 'assistant', content: 'Launcher works' },
  ]);
});
