import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SERVER_ENTRY = path.resolve('sword-server/src/index.js');

function startServer() {
  return new Promise((resolve, reject) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sword-srv-test-'));
    const dbFile = path.join(tmpDir, 'sword.db');
    const port = 0;
    const proc = spawn(process.execPath, [SERVER_ENTRY], {
      env: { ...process.env, SWORD_PORT: String(port), SWORD_HOST: '127.0.0.1', SWORD_DB_FILE: dbFile, NODE_ENV: 'test' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let out = '';
    let token = '';
    let readyResolved = false;
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      fs.rmSync(tmpDir, { recursive: true, force: true });
      reject(new Error(`sword-server failed to start in time. Output:\n${out}`));
    }, 30000);

    proc.once('error', (error) => {
      clearTimeout(timer);
      fs.rmSync(tmpDir, { recursive: true, force: true });
      reject(new Error(`sword-server process could not start: ${error.message}`));
    });
    proc.once('exit', (code, signal) => {
      if (readyResolved) return;
      clearTimeout(timer);
      fs.rmSync(tmpDir, { recursive: true, force: true });
      reject(new Error(`sword-server exited before readiness (code ${code}, signal ${signal}). Output:\n${out}`));
    });

    proc.stdout.on('data', (chunk) => {
      out += chunk.toString();
      const tokenMatch = out.match(/api_token|First boot token:\s*(\S+)/i);
      if (tokenMatch && tokenMatch[1]) token = tokenMatch[1];
      const ready = out.match(/\[sword-server\] http:\/\/127\.0\.0\.1:(\d+)/);
      if (ready) {
        const boundPort = Number(ready[1]);
        clearTimeout(timer);
        readyResolved = true;
        resolve({
          baseUrl: `http://127.0.0.1:${boundPort}`,
          dbFile,
          tmpDir,
          token,
          stop: async () => {
            proc.kill('SIGTERM');
            await new Promise(resolve => proc.once('close', resolve));
            await fs.promises.rm(tmpDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
          },
        });
      }
    });
    proc.stderr.on('data', (chunk) => { out += chunk.toString(); });
  });
}

test('sword-server health, auth gate, personas, status, tools, and sessions CRUD', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());

  let apiToken = srv.token;
  if (!apiToken) {
    process.env.SWORD_DB_FILE = srv.dbFile;
    const { getSetting, closeDb } = await import('../sword-server/src/db.js');
    apiToken = getSetting('api_token') || '';
    closeDb();  }
  assert.ok(apiToken.length > 10, 'api_token should be minted on first boot');

  // 1. Unauthenticated / and /health
  const rootRes = await fetch(`${srv.baseUrl}/`);
  assert.equal(rootRes.status, 200);
  const rootJson = await rootRes.json();
  assert.equal(rootJson.name, 'sword-server');

  const healthRes = await fetch(`${srv.baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, 'ok');

  // 2. Auth gate rejects missing or invalid token
  const unauthRes = await fetch(`${srv.baseUrl}/api/status`);
  assert.equal(unauthRes.status, 401);

  const badAuthRes = await fetch(`${srv.baseUrl}/api/status`, {
    headers: { Authorization: 'Bearer wrong-token' },
  });
  assert.equal(badAuthRes.status, 401);

  const headers = {
    Authorization: `Bearer ${apiToken}`,
    'Content-Type': 'application/json',
  };

  // 3. /api/status
  const statusRes = await fetch(`${srv.baseUrl}/api/status`, { headers });
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.success, true);
  assert.equal(statusJson.data.counts.personas, 10);
  assert.ok(statusJson.data.counts.tools > 0);

  // 4. /api/personas
  const personasRes = await fetch(`${srv.baseUrl}/api/personas`, { headers });
  assert.equal(personasRes.status, 200);
  const personasJson = await personasRes.json();
  assert.equal(personasJson.data.personas.length, 10);
  assert.ok(personasJson.data.personas.some((p) => p.id === 'izuku'));

  // 5. /api/tools
  const toolsRes = await fetch(`${srv.baseUrl}/api/tools`, { headers });
  assert.equal(toolsRes.status, 200);
  const toolsJson = await toolsRes.json();
  assert.ok(Array.isArray(toolsJson.data.tools));
  assert.ok(toolsJson.data.tools.length > 0);

  // 6. Sessions CRUD
  const badSess = await fetch(`${srv.baseUrl}/api/sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'bad', workdir: 'relative/path' }),
  });
  assert.equal(badSess.status, 400);

  const createSess = await fetch(`${srv.baseUrl}/api/sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Test Session', workdir: process.cwd() }),
  });
  assert.equal(createSess.status, 201);
  const created = await createSess.json();
  const sessId = created.data.session.id;
  assert.ok(sessId);

  const listSess = await fetch(`${srv.baseUrl}/api/sessions`, { headers });
  assert.equal(listSess.status, 200);
  const listed = await listSess.json();
  assert.ok(listed.data.sessions.some((s) => s.id === sessId));

  const delSess = await fetch(`${srv.baseUrl}/api/sessions/${sessId}`, {
    method: 'DELETE',
    headers,
  });
  assert.equal(delSess.status, 200);
});
