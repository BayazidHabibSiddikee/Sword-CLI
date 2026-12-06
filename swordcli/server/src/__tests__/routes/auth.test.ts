import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';

let server: Server;
let base: string;
let accountToken = '';
const originalRemoteAccess = process.env.SWORD_REMOTE_ACCESS;
const originalSetupToken = process.env.SWORD_SETUP_TOKEN;

async function request(method: string, path: string, body?: unknown, token?: string) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() as Record<string, any> };
}

beforeAll(async () => {
  process.env.SWORD_REMOTE_ACCESS = '1';
  process.env.SWORD_SETUP_TOKEN = 'test-owner-setup-token-0123456789abcdef';
  initDb(':memory:');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  base = `http://127.0.0.1:${address.port}/api`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  getDb().close();
  if (originalRemoteAccess === undefined) delete process.env.SWORD_REMOTE_ACCESS;
  else process.env.SWORD_REMOTE_ACCESS = originalRemoteAccess;
  if (originalSetupToken === undefined) delete process.env.SWORD_SETUP_TOKEN;
  else process.env.SWORD_SETUP_TOKEN = originalSetupToken;
});

describe('remote dashboard authentication', () => {
  it('requires a setup token before first remote account creation', async () => {
    expect((await request('GET', '/auth/status')).json).toMatchObject({ needsSetup: true, authenticated: false });
    expect((await request('POST', '/auth/setup', {
      email: 'owner@example.test',
      password: 'secure-password',
    })).status).toBe(403);
    process.env.SWORD_SETUP_TOKEN = 'short';
    expect((await request('POST', '/auth/setup', {
      email: 'owner@example.test',
      password: 'secure-password',
      setupToken: 'short',
    })).status).toBe(403);
    process.env.SWORD_SETUP_TOKEN = 'test-owner-setup-token-0123456789abcdef';

    const setup = await request('POST', '/auth/setup', {
      email: 'owner@example.test',
      password: 'secure-password',
      setupToken: 'test-owner-setup-token-0123456789abcdef',
    });
    expect(setup.status).toBe(201);
    expect(setup.json.email).toBe('owner@example.test');
    accountToken = setup.json.token;
    expect((await request('POST', '/auth/setup', {
      email: 'another@example.test',
      password: 'another-secure-password',
      setupToken: 'test-owner-setup-token-0123456789abcdef',
    })).status).toBe(409);
  });

  it('issues revocable device credentials limited to the session API', async () => {
    const denied = await request('GET', '/sword/sessions');
    expect(denied.status).toBe(401);

    const created = await request('POST', '/auth/device-tokens', { name: 'Test workstation' }, accountToken);
    expect(created.status).toBe(201);
    expect(created.json.token).toMatch(/^sword-device-[a-f0-9]{64}$/);
    const deviceToken = created.json.token as string;
    expect((await request('GET', '/auth/device-tokens', undefined, accountToken)).json.devices)
      .toEqual([expect.objectContaining({ name: 'Test workstation', prefix: deviceToken.slice(0, 20) })]);
    expect((await request('GET', '/sword/sessions', undefined, deviceToken)).status).toBe(503);
    expect((await request('GET', '/settings', undefined, deviceToken)).status).toBe(401);
    expect((await request('POST', '/agent/sessions', {}, accountToken)).status).toBe(503);

    expect((await request('DELETE', `/auth/device-tokens/${created.json.device.id}`, undefined, accountToken)).status).toBe(200);
    expect((await request('GET', '/sword/sessions', undefined, deviceToken)).status).toBe(401);
  });
});
