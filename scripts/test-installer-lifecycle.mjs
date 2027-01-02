#!/usr/bin/env node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const temp = mkdtempSync(join(tmpdir(), 'sword-installer-lifecycle-'));
const install = join(temp, 'Sword CLI install');
const bin = join(temp, 'user bin');
const upstream = join(temp, 'upstream');
const branch = 'installer-lifecycle';
const windows = process.platform === 'win32';
const operationTimeoutMs = 15 * 60 * 1000;
const env = {
  ...process.env,
  SWORD_REPO_URL: upstream,
  SWORD_REPO_REF: branch,
  SWORD_HOME: install,
  SWORD_BIN_DIR: bin,
  SWORD_INSTALL_SKIP_START: '1',
  SWORD_OPEN_BROWSER: '0',
  SWORD_BACKEND_PORT: '0',
};

function run(command, args, label) {
  console.log(`[installer-lifecycle] ${label} (timeout ${operationTimeoutMs / 60000} minutes)`);
  const result = spawnSync(command, args, {
    cwd: repo,
    env,
    encoding: 'utf8',
    stdio: 'inherit',
    timeout: operationTimeoutMs,
  });
  if (result.error?.code === 'ETIMEDOUT') {
    throw new Error(`${label} exceeded the ${operationTimeoutMs / 60000}-minute timeout`);
  }
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed with status ${result.status}`);
}

function installerArgs(action) {
  if (windows) return ['-NoProfile', '-File', join(repo, 'scripts', 'install.ps1'), ...action];
  return ['scripts/install.sh', ...action];
}

function invokeInstaller(action, label) {
  run(windows ? 'pwsh' : 'bash', installerArgs(action), label);
}

const exec = promisify(execFile);

async function checkOffline(launcher, phase) {
  console.log(`[installer-lifecycle] Checking ${phase} launcher and local Security Mode read`);
  const cwd = join(temp, phase + ' project');
  mkdirSync(cwd);
  const offlineEnv = { ...env, npm_config_offline: 'true', SWORD_CLI_LAUNCHER: launcher,
    HOME: cwd, USERPROFILE: cwd };
  const options = { cwd, env: offlineEnv, timeout: 60000 };
  const help = windows
    ? await exec('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
      '& $env:SWORD_CLI_LAUNCHER --help; exit $LASTEXITCODE'], options)
    : await exec(launcher, ['--help'], options);
  assert.match(help.stdout + help.stderr, /Usage: sword /);

  // Exercise the installed agent directly so the launcher does not start
  // background services. The provider is a fixture, the file tool is real.
  const marker = 'event_count=' + (phase === 'clean' ? 17 : 23);
  writeFileSync(join(cwd, 'incident.log'), marker + '\npassword=INSTALLER_PRIVATE_CANARY\n');
  const requests = [];
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') return res.end('{"object":"list","data":[]}');
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(body);
    const message = requests.length === 1
      ? { tool_calls: [{ id: 'fixture', type: 'function', function: {
        name: 'read_file', arguments: JSON.stringify({ path: 'incident.log' }) } }] }
      : { content: 'Fixture read completed.' };
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', ...message } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { stdout, stderr } = await exec(process.execPath, [
      '--require', join(repo, 'scripts', 'installer-loopback-only.cjs'),
      join(install, 'cli', 'flow.js'), '--local', '--mode', 'security',
      '--prompt', 'Read incident.log.', '--json',
    ], { ...options, env: { ...offlineEnv, OPENAI_MODEL: 'fixture', OPENAI_API_KEY: 'local',
      OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1` } });
    assert.equal(requests.length, 2);
    const followup = JSON.parse(requests[1]);
    assert.equal('tools' in followup, false);
    assert.equal('tool_choice' in followup, false);
    const evidence = followup.messages.find(m => m.role === 'tool');
    assert.equal(evidence?.tool_call_id, 'fixture');
    assert.ok(evidence.content.includes(marker));
    assert.ok(![stdout, stderr, ...requests].some(text => text.includes('INSTALLER_PRIVATE_CANARY')));
    const output = JSON.parse(stdout);
    assert.equal(output.response, 'Fixture read completed.');
    assert.deepEqual(output.execution.map(entry => [entry.tool, entry.status]), [['read_file', 'succeeded']]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

try {
  // Work entirely in a disposable upstream, including on detached CI checkouts.
  run('git', ['init', '-b', branch, upstream], 'Create installer source');
  run('git', ['-C', upstream, 'fetch', '--depth=1', repo, 'HEAD'], 'Fetch candidate');
  run('git', ['-C', upstream, 'reset', '--hard', 'FETCH_HEAD'], 'Check out candidate');
  invokeInstaller([], 'Clean install');

  const launcher = join(bin, windows ? 'sword.cmd' : 'sword');
  const envFile = join(install, 'swordcli', '.env');
  if (!existsSync(launcher)) throw new Error('Installer did not register the CLI launcher');
  if (!existsSync(join(install, 'swordcli', 'client', 'dist', 'index.html'))) {
    throw new Error('Installer did not build the bundled web client');
  }
  const key = readFileSync(envFile, 'utf8').match(/^ENCRYPTION_KEY=([a-f0-9]{64})$/im)?.[1];
  if (!key) throw new Error('Installer did not create a valid 32-byte encryption key');

  const dataDir = join(install, 'user-data');
  mkdirSync(dataDir, { recursive: true });
  const sentinel = join(dataDir, 'lifecycle-sentinel.txt');
  writeFileSync(sentinel, 'preserve-across-update\n');
  writeFileSync(envFile, `${readFileSync(envFile, 'utf8')}INSTALL_LIFECYCLE_SENTINEL=preserve-me\n`);

  await checkOffline(launcher, 'clean');
  const markerFile = 'installer-upgrade-marker.txt';
  assert.ok(!existsSync(join(install, markerFile)));
  writeFileSync(join(upstream, markerFile), 'updated');
  run('git', ['-C', upstream, 'add', markerFile], 'Stage update fixture');
  run('git', ['-C', upstream, '-c', 'user.name=Installer Test', '-c',
    'user.email=installer@example.invalid', 'commit', '--no-gpg-sign', '-m', 'Update fixture'], 'Advance upstream');
  invokeInstaller(windows ? ['-Update'] : ['--update'], 'Upgrade');
  assert.equal(readFileSync(join(install, markerFile), 'utf8'), 'updated');
  if (readFileSync(sentinel, 'utf8') !== 'preserve-across-update\n') {
    throw new Error('Upgrade removed user data');
  }
  if (!readFileSync(envFile, 'utf8').includes('INSTALL_LIFECYCLE_SENTINEL=preserve-me')) {
    throw new Error('Upgrade replaced user configuration');
  }

  if (!readFileSync(envFile, 'utf8').split(/\r?\n/).includes('ENCRYPTION_KEY=' + key)) {
    throw new Error('Upgrade changed the encryption key');
  }
  await checkOffline(launcher, 'upgraded');

  invokeInstaller(windows ? ['-Uninstall'] : ['--uninstall'], 'Uninstall');
  if (existsSync(install) || existsSync(launcher)) throw new Error('Uninstall left installed files behind');
  console.log(`Installer lifecycle passed on ${process.platform}: clean install, upgrade preservation, offline launcher, uninstall.`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
