import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { runShell } from '../src/agent/tools.js';

test('runShell invokes the native host shell and captures stdout', async () => {
  const windows = process.platform === 'win32';
  const command = windows
    ? "Write-Output 'Sword native Windows shell OK'"
    : "printf 'Sword native POSIX shell OK'";
  const result = await runShell(command, os.tmpdir());
  assert.equal(result.ok, true, result.text);
  assert.match(result.text, windows ? /Sword native Windows shell OK/ : /Sword native POSIX shell OK/);
});

test('runShell reports non-zero exit codes', async () => {
  const windows = process.platform === 'win32';
  const command = windows ? 'exit 7' : 'exit 7';
  const result = await runShell(command, os.tmpdir());
  assert.equal(result.ok, false);
  assert.match(result.text, /\[exit 7\]/);
});

test('runShell rejects empty commands without starting a shell', async () => {
  const result = await runShell('   ', os.tmpdir());
  assert.deepEqual(result, { ok: false, text: 'empty command' });
});
