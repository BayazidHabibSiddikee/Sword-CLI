#!/usr/bin/env node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const temp = mkdtempSync(join(tmpdir(), 'sword-installer-lifecycle-'));
const install = join(temp, 'Sword CLI install');
const bin = join(temp, 'user bin');
const branch = `installer-lifecycle-${process.pid}`;
const windows = process.platform === 'win32';
const operationTimeoutMs = 15 * 60 * 1000;
const env = {
  ...process.env,
  SWORD_REPO_URL: repo,
  SWORD_REPO_REF: branch,
  SWORD_HOME: install,
  SWORD_BIN_DIR: bin,
  SWORD_INSTALL_SKIP_START: '1',
  SWORD_OPEN_BROWSER: '0',
  SWORD_BACKEND_PORT: '0',
};

function run(command, args, label, runEnv = env) {
  console.log(`[installer-lifecycle] ${label} (timeout ${operationTimeoutMs / 60000} minutes)`);
  const result = spawnSync(command, args, {
    cwd: repo,
    env: runEnv,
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

try {
  run('git', ['branch', '--force', branch, 'HEAD'], 'Create installer source ref');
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

  const offlineEnv = { ...env, npm_config_offline: 'true' };
  if (windows) {
    run('pwsh', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '& $env:SWORD_CLI_LAUNCHER --help',
    ], 'Offline launcher smoke test', { ...offlineEnv, SWORD_CLI_LAUNCHER: launcher });
  } else {
    console.log(`[installer-lifecycle] Offline launcher smoke test (timeout ${operationTimeoutMs / 60000} minutes)`);
    const result = spawnSync(launcher, ['--help'], {
      cwd: install,
      env: offlineEnv,
      encoding: 'utf8',
      timeout: operationTimeoutMs,
    });
    if (result.error?.code === 'ETIMEDOUT') {
      throw new Error(`Offline launcher smoke test exceeded the ${operationTimeoutMs / 60000}-minute timeout`);
    }
    if (result.error) throw result.error;
    if (result.status !== 0 || !`${result.stdout}${result.stderr}`.includes('Usage:')) {
      throw new Error(`Offline launcher smoke test failed with status ${result.status}`);
    }
  }

  invokeInstaller(windows ? ['-Update'] : ['--update'], 'Upgrade');
  if (readFileSync(sentinel, 'utf8') !== 'preserve-across-update\n') {
    throw new Error('Upgrade removed user data');
  }
  if (!readFileSync(envFile, 'utf8').includes('INSTALL_LIFECYCLE_SENTINEL=preserve-me')) {
    throw new Error('Upgrade replaced user configuration');
  }

  invokeInstaller(windows ? ['-Uninstall'] : ['--uninstall'], 'Uninstall');
  if (existsSync(install) || existsSync(launcher)) throw new Error('Uninstall left installed files behind');
  console.log(`Installer lifecycle passed on ${process.platform}: clean install, upgrade preservation, offline launcher, uninstall.`);
} finally {
  spawnSync('git', ['branch', '-D', branch], { cwd: repo, env, stdio: 'ignore' });
  rmSync(temp, { recursive: true, force: true });
}
