import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(root, 'swordcli', 'server');
const clientDist = path.join(root, 'swordcli', 'client', 'dist');
const tempDir = await mkdtemp(path.join(tmpdir(), 'sword-platform-smoke-'));
const envFile = path.join(tempDir, '.env');
await writeFile(envFile, '');

const probe = createServer();
await new Promise((resolve, reject) => {
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', resolve);
});
const address = probe.address();
const port = typeof address === 'object' && address ? address.port : 0;
await new Promise(resolve => probe.close(resolve));

const child = spawn(process.execPath, ['dist/index.js'], {
  cwd: serverDir,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    CLIENT_DIST: clientDist,
    FREEAPI_ENV_PATH: envFile,
    ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
child.stdout.on('data', chunk => { logs += chunk.toString(); });
child.stderr.on('data', chunk => { logs += chunk.toString(); });
let exited = false;
child.once('exit', () => { exited = true; });

try {
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (exited) break;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500) });
      if (response.ok && (await response.json()).status === 'ok') { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error(`Production API did not become ready. Logs:\n${logs}`);
  const page = await fetch(`http://127.0.0.1:${port}/`);
  const html = await page.text();
  if (!page.ok || !html.includes('id="root"')) {
    throw new Error(`Production web client was not served (HTTP ${page.status}). Logs:\n${logs}`);
  }
  console.log(`Production API and web client smoke passed on ${process.platform} (${port}).`);
} finally {
  if (!exited) {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 5000)),
    ]);
  }
  await rm(tempDir, { recursive: true, force: true });
}
