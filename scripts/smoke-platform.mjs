import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise(resolve => server.close(resolve));
  return port;
}

function runSword(command, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['sword.mjs', command], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve(output) : reject(new Error(`sword ${command} exited ${code}:\\n${output}`)));
  });
}

async function waitFor(url, check, label) {
  let lastError = 'not reachable';
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (await check(response)) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) { lastError = error.message; }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`${label} did not become ready: ${lastError}`);
}

const apiPort = await freePort();
const platformPort = await freePort();
const env = {
  ...process.env,
  SWORD_API_PORT: String(apiPort),
  SWORD_BACKEND_PORT: String(platformPort),
  SWORD_WEB_PORT: String(platformPort),
  SWORD_START_OLLAMA: '0',
  NODE_ENV: 'production',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

try {
  const output = await runSword('up', env);
  if (!output.includes('swordcli API') || !output.includes('sword-server')) {
    throw new Error(`Launcher did not report both services:\\n${output}`);
  }
  await waitFor(`http://127.0.0.1:${platformPort}/api/ping`, async response => {
    if (!response.ok) return false;
    return (await response.json()).status === 'ok';
  }, 'Companion API');
  await waitFor(`http://127.0.0.1:${platformPort}/`, async response => {
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) return false;
    return (await response.text()).includes('id="root"');
  }, 'Production web workbench');
  await waitFor(`http://127.0.0.1:${apiPort}/health`, async response => response.ok, 'Root Sword API');
  console.log(`Complete Sword stack smoke passed on ${process.platform}: TUI launcher, root API, companion API, and production web UI.`);
} finally {
  await runSword('down', env).catch(error => console.error(`Cleanup warning: ${error.message}`));
}
