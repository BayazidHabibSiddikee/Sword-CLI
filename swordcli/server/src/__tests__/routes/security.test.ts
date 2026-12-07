import { beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb } from '../../db/index.js';

let app: Express;

async function request(path: string, method = 'GET', body?: unknown) {
  const server = app.listen(0);
  const address = server.address() as { port: number };
  try {
    const response = await fetch('http://127.0.0.1:' + address.port + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

describe('authorized security engagements', () => {
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
  });

  it('rejects hostnames and CIDR ranges in the single-host adapter', async () => {
    const result = await request('/api/security/engagements', 'POST', {
      target: 'example.com',
      authorizationStatement: 'I have written authorization to test this target.',
      confirmAuthorization: true,
      durationHours: 4,
    });
    expect(result.status).toBe(400);
  });

  it('requires an explicit written-authorization attestation', async () => {
    const result = await request('/api/security/engagements', 'POST', {
      target: '192.0.2.10',
      authorizationStatement: 'I want to test this host.',
      confirmAuthorization: true,
      durationHours: 4,
    });
    expect(result.status).toBe(400);
  });

  it('creates a time-bounded single-IP engagement and requires separate scan confirmation', async () => {
    const created = await request('/api/security/engagements', 'POST', {
      target: '192.0.2.10',
      authorizationStatement: 'I have written authorization to assess this IP within the approved engagement scope.',
      confirmAuthorization: true,
      durationHours: 2,
    });
    expect(created.status).toBe(201);
    const id = created.body.engagement.id as string;
    expect(created.body.engagement.target).toBe('192.0.2.10');

    const list = await request('/api/security/engagements');
    expect(list.body.engagements.some((item: any) => item.id === id)).toBe(true);

    const denied = await request('/api/security/engagements/' + id + '/scans', 'POST', {});
    expect(denied.status).toBe(400);
  });

  it('does not start a scan for an unknown engagement', async () => {
    const result = await request('/api/security/engagements/missing/scans', 'POST', { confirmScan: true });
    expect(result.status).toBe(404);
  });
});
