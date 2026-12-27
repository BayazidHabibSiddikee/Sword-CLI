import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools, validateToolArguments } from '../cli/tools.js';

async function fixture(t, approve) {
  const cwd = await mkdtemp(join(tmpdir(), 'flow-tools-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, execute: createTools({ cwd, approve, timeout: 1000 }) };
}
test('tool argument validation rejects unknown fields and types without coercing values or adding defaults', () => {
  const args = { path: './exact-name.txt', offset: 0 };
  assert.equal(validateToolArguments('read_file', args), args);
  assert.deepEqual(args, { path: './exact-name.txt', offset: 0 });
  assert.doesNotThrow(() => validateToolArguments('read_file', { path: 'report.txt' }));
  assert.throws(() => validateToolArguments('read_file', { path: 'report.txt', unexpected: true }), /unexpected/);
  assert.throws(() => validateToolArguments('read_file', { path: 'report.txt', offset: '0' }), /must be integer/);
  assert.throws(() => validateToolArguments('search_files', { query: 'x', regex: 'false' }), /must be boolean/);
  assert.throws(() => validateToolArguments('run_command', { command: 'node', args: ['--version', 4] }), /must be string/);
  assert.throws(() => validateToolArguments('export_character', { name: 'A', format: 'yaml' }), /not an allowed value/);
});

test('runtime rejects extra fields before permission prompts or tool effects', async t => {
  let approvals = 0;
  const { cwd, execute } = await fixture(t, async () => { approvals++; return true; });
  await assert.rejects(execute('write_file', { path: 'created.txt', content: 'x', extra: 'no' }), /unexpected/);
  assert.equal(approvals, 0);
  await assert.rejects(readFile(join(cwd, 'created.txt')));
});

test('read, list and literal search work with project files', async t => {
  const { cwd, execute } = await fixture(t);
  await writeFile(join(cwd, 'hello.txt'), 'hello\nworld');
  assert.match((await execute('read_file', { path: 'hello.txt' })).content, /hello/);
  assert.deepEqual((await execute('list_files', {})).files, ['hello.txt']);
  assert.equal((await execute('search_files', { query: 'world' })).matches[0].line, 2);
});
test('file tools refuse traversal, symlinks, secrets, binary and invalid args', async t => {
  const { cwd, execute } = await fixture(t);
  await symlink('/tmp', join(cwd, 'link'));
  await writeFile(join(cwd, 'binary'), Buffer.from([0, 1, 2]));
  for (const path of ['../escape', '/etc/passwd', 'link/file', '.env', '.git/config', 'binary']) {
    await assert.rejects(execute('read_file', { path }));
  }
  await assert.rejects(execute('read_file', null));
  await assert.rejects(execute('unknown', {}));
  await assert.rejects(execute('search_files', { query: '' }));
});
test('all side effects default deny', async t => {
  const { execute } = await fixture(t);
  await assert.rejects(execute('write_file', { path: 'new', content: 'x' }), /denied/);
  await assert.rejects(execute('run_command', { command: process.execPath, args: ['--version'] }), /denied/);
});
test('approved edits require read, exact unique text, and reject stale content', async t => {
  const { cwd, execute } = await fixture(t, async () => true);
  await writeFile(join(cwd, 'a'), 'hello');
  await assert.rejects(execute('edit_file', { path: 'a', old_text: 'hello', new_text: 'bye' }), /Read/);
  await execute('read_file', { path: 'a' });
  await execute('edit_file', { path: 'a', old_text: 'hello', new_text: 'bye' });
  assert.equal(await readFile(join(cwd, 'a'), 'utf8'), 'bye');
  await execute('read_file', { path: 'a' });
  await writeFile(join(cwd, 'a'), 'external');
  await assert.rejects(execute('write_file', { path: 'a', content: 'overwrite' }), /changed/);
  await execute('write_file', { path: 'nested/new', content: 'created' });
  assert.equal(await readFile(join(cwd, 'nested/new'), 'utf8'), 'created');
});
test('commands return exit code and reject invalid input', async t => {
  const { execute } = await fixture(t, async () => true);
  const result = await execute('run_command', { command: process.execPath, args: ['-e', 'console.log("ok");process.exitCode=3'] });
  assert.equal(result.exitCode, 3);
  assert.match(result.stdout, /ok/);
  await assert.rejects(execute('run_command', { command: 'echo', args: 'bad' }));
});
