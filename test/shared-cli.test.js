import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

test('CLI resumes and continues the persistent agent session through its shared execution API', async t => {
  const { spawn } = await import('node:child_process');
  const id = '00000000-0000-4000-8000-000000000001';
  const original = [
    { role: 'user', content: 'earlier goal' },
    { role: 'assistant', content: 'earlier result' },
  ];
  let received;
  let swordApiCalls = 0;
  const session = {
    id, title: 'test', workdir: process.cwd(), mode: 'coding', model: 'fixture',
    messages: original, revision: 3,
  };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url.startsWith('/v1/models')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [] }));
      return;
    }
    if (req.url.startsWith('/api/sword')) {
      swordApiCalls++;
      res.writeHead(404);
      res.end();
      return;
    }
    if (req.url === `/api/agent/sessions/${id}?limit=5000`) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        data: {
          ...session,
          recentMessages: session.messages.map((message, index) => ({
            ...message, id: index + 1, session_id: id, seq: index + 1,
            tool_calls: null, tool_call_id: null, name: null,
          })),
        },
      }));
      return;
    }
    if (req.url === `/api/agent/sessions/${id}/messages`) {
      received = JSON.parse(body);
      session.messages = [
        ...session.messages,
        { role: 'user', content: received.content },
        { role: 'assistant', content: 'new answer' },
      ];
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end([
        `data: ${JSON.stringify({ type: 'token', delta: 'new answer' })}\n\n`,
        `data: ${JSON.stringify({ type: 'done', text: 'new answer', turns: 1 })}\n\n`,
      ].join(''));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  const child = spawn(process.execPath, [
    fileURLToPath(new URL('../cli/flow.js', import.meta.url)),
    '--shared-session', id, '--prompt', 'next goal', '--json',
  ], {
    env: {
      ...process.env,
      SWORDCLI_BASE_URL: '',
      OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      OPENAI_API_KEY: 'fixture',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, err);
  assert.equal(JSON.parse(out).response, 'new answer');
  assert.deepEqual(received, { content: 'next goal' });
  assert.deepEqual(session.messages.slice(-2), [
    { role: 'user', content: 'next goal' },
    { role: 'assistant', content: 'new answer' },
  ]);
  assert.equal(swordApiCalls, 0);
});
