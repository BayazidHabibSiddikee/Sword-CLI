import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { runAgentTurn } from '../../agent/loop.js';

vi.mock('../../agent/loop.js', () => ({ runAgentTurn: vi.fn() }));

let server: Server;
let base: string;
const runTurnMock = vi.mocked(runAgentTurn);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  base = `http://127.0.0.1:${address.port}/api/agent`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  getDb().close();
});

beforeEach(() => runTurnMock.mockReset());

async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { response, json: await response.json() };
}

describe('shared agent API', () => {
  it('creates shared sessions, streams request-scoped approvals, and rejects concurrent turns', async () => {
    const created = await api('POST', '/sessions', {
      title: 'Shared test',
      workdir: '/tmp/shared-agent-route-test',
      model: 'model-a',
      seedMessages: [{ role: 'user', content: 'imported goal' }],
    });
    expect(created.response.status).toBe(201);
    const sessionId = created.json.data.id as string;
    expect(created.json.data.mode).toBe('coding');

    let decision: boolean | undefined;
    runTurnMock.mockImplementationOnce(async (options) => {
      options.onEvent({ type: 'tool_call', id: 'tool-1', name: 'write_file', arguments: { path: 'file.txt' } });
      decision = await options.approveTool?.({
        id: 'call-1',
        name: 'write_file',
        arguments: { path: 'file.txt' },
      });
      options.onEvent({ type: 'tool_result', id: 'call-1', ok: decision === true, preview: 'result', truncated: false });
      options.onEvent({ type: 'done', text: 'finished', turns: 1 });
      return { text: 'finished', turns: 1, toolCalls: 1 };
    });

    const chat = await fetch(`${base}/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'write a file' }),
    });
    expect(chat.status).toBe(200);
    const reader = chat.body!.getReader();
    let buffer = '';
    const events: Record<string, unknown>[] = [];
    const nextEvent = async (type: string): Promise<Record<string, unknown>> => {
      while (true) {
        let sep = buffer.indexOf('\n\n');
        while (sep !== -1) {
          const frame = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data: ')) continue;
            const event = JSON.parse(line.slice(6)) as Record<string, unknown>;
            events.push(event);
            if (event.type === type) return event;
          }
          sep = buffer.indexOf('\n\n');
        }
        const { value, done } = await reader.read();
        if (done) throw new Error(`SSE ended before ${type}`);
        buffer += new TextDecoder().decode(value, { stream: true });
      }
    };

    const approval = await nextEvent('approval_required');
    expect(approval).toMatchObject({ name: 'write_file', id: 'call-1' });
    const busy = await api('POST', `/sessions/${sessionId}/messages`, { content: 'another turn' });
    expect(busy.response.status).toBe(409);

    const resolved = await api('POST', `/sessions/${sessionId}/approvals`, {
      requestId: approval.requestId,
      toolCallId: approval.id,
      approved: true,
    });
    expect(resolved.response.status).toBe(200);
    await nextEvent('done');
    await reader.cancel();
    expect(decision).toBe(true);
    expect(runTurnMock).toHaveBeenCalledTimes(1);

    const session = await api('GET', `/sessions/${sessionId}?limit=10`);
    expect(session.json.data).toMatchObject({
      mode: 'coding',
      recentMessages: [expect.objectContaining({ role: 'user', content: 'imported goal' })],
    });
    expect(events.some((event) => event.type === 'tool_result')).toBe(true);
    expect((await api('DELETE', `/sessions/${sessionId}/messages`)).response.status).toBe(200);
    expect((await api('GET', `/sessions/${sessionId}?limit=10`)).json.data.recentMessages).toEqual([]);
  });
});
