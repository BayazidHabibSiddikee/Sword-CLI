#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { windowsSandboxPath } from '../cli/sandbox.js';
import { runWindowsSandbox } from '../cli/windowsSandbox.js';

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('This smoke test must run on Windows.');
  }

  const sandboxExecutable = windowsSandboxPath();
  if (!existsSync(sandboxExecutable)) {
    throw new Error(
      'Windows Sandbox is not installed. Enable the Windows Sandbox optional feature, reboot, and rerun this test.'
    );
  }

  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const commandPath = join(systemRoot, 'System32', 'whoami.exe');
  const result = await runWindowsSandbox({
    command: 'whoami.exe',
    args: [],
    commandPath,
    cwd: process.cwd(),
    timeout: 15_000,
    sandboxExecutable,
  });

  if (result.aborted || result.timedOut || result.exitCode !== 0) {
    throw new Error(
      'Windows Sandbox smoke test failed (exit=' + result.exitCode +
      ', timedOut=' + result.timedOut + '): ' + result.stderr
    );
  }

  console.log('Windows Sandbox VM started successfully.');
  console.log('Guest identity: ' + result.stdout.trim());
  console.log('Duration: ' + result.durationMs + ' ms');
}

main().catch(error => {
  console.error('[windows-sandbox-smoke] ' + (error.stack || error.message || error));
  process.exitCode = 1;
});
