import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createSharedClient, recentContext } from '../cli/shared.js';

test('shared CLI client uses authenticated persistent agent-session endpoints', async t => {
  const id = '00000000-0000-4000-8000-000000000001';
  const requests = [];
  const session = {
    id, title: 'demo', workdir: '/tmp/project', mode: 'coding', model: 'fixture',
    recentMessages: [],
  };
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture');
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, body: body && JSON.parse(body) });
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST' && req.url === '/api/agent/sessions') {
      res.writeHead(201);
      res.end(JSON.stringify({ success: true, data: { id } }));
      return;
    }
    if (req.method === 'GET' && req.url === `/api/agent/sessions/${id}?limit=5000`) {
      res.end(JSON.stringify({ success: true, data: session }));
      return;
    }
    if (req.method === 'PATCH') {
      res.end(JSON.stringify({ success: true, data: { ...session, model: 'fixture-next' } }));
      return;
    }
    if (req.method === 'DELETE') {
      res.end(JSON.stringify({ success: true, data: { cleared: true } }));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  const client = createSharedClient({
    url: `http://127.0.0.1:${server.address().port}/v1/chat/completions`,
    key: 'fixture',
  });
  const created = await client.createSession({ title: 'demo', workdir: '/tmp/project' });
  assert.equal(created.id, id);
  assert.deepEqual(created.messages, []);
  assert.equal((await client.getSession(id)).model, 'fixture');
  assert.equal((await client.patchSession(id, { model: 'fixture-next' })).model, 'fixture-next');
  await client.clearMessages(id);
  assert.deepEqual(requests.map(request => request.method), ['POST', 'GET', 'GET', 'PATCH', 'DELETE']);
  await assert.rejects(client.getSession('../escape'), /session id/i);
});

test('recent context retains entire tool groups and rejects oversized turns', () => {
  const first = [{ role: 'user', content: 'old'.repeat(100) }, { role: 'assistant', content: 'old reply' }];
  const recent = [{ role: 'user', content: 'new' }, { role: 'assistant', content: null, tool_calls: [{ id: 'a' }] }, { role: 'tool', tool_call_id: 'a', content: 'result' }, { role: 'assistant', content: 'done' }];
  const messages = [...first, ...recent];
  assert.deepEqual(recentContext(messages, 300), recent);
  assert.equal(messages.length, 6);
  assert.throws(() => recentContext(recent, 2), /too large/i);
});
