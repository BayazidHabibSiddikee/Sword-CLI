import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const launcher = resolve('scripts/run-ethics-footprint-v7-local.sh');

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sword-v7-launcher-'));
  const modelRoot = join(root, 'models');
  mkdirSync(join(modelRoot, 'base-q4'), { recursive: true });
  mkdirSync(join(modelRoot, 'adapter'), { recursive: true });
  writeFileSync(join(modelRoot, 'base-q4', 'qwen2.5-1.5b-instruct-q4_k_m.gguf'), 'fixture');
  writeFileSync(join(modelRoot, 'adapter', 'ethics-footprint-v7-lora.gguf'), 'fixture');
  const server = join(root, 'llama-server');
  writeFileSync(server, '#!/bin/sh\nprintf "%s\\n" "$@" > "$TEST_ARGS_OUT"\n');
  chmodSync(server, 0o755);
  return { root, modelRoot, server, argsOut: join(root, 'args.txt') };
}

test('local V7 launcher allocates enough context for SwordCLI tool schemas and allows a supported override', () => {
  const fixture = setup();
  try {
    const result = spawnSync('bash', [launcher, '--port', '8791'], { encoding: 'utf8', env: {
      ...process.env, SWORD_ETHICS_V7_DIR: fixture.modelRoot, SWORD_ETHICS_V7_CONTEXT_SIZE: '12288',
      LLAMA_SERVER_BIN: fixture.server, TEST_ARGS_OUT: fixture.argsOut,
    } });
    assert.equal(result.status, 0, result.stderr);
    const args = readFileSync(fixture.argsOut, 'utf8').trim().split('\n');
    assert.ok(args.includes('--ctx-size'));
    assert.equal(args[args.indexOf('--ctx-size') + 1], '12288');
    assert.equal(args[args.indexOf('--temp') + 1], '0');
    assert.equal(args[args.indexOf('--seed') + 1], '0');
    assert.ok(args.includes('--lora'));
    assert.ok(args.includes('--port'));
    assert.equal(args[args.indexOf('--port') + 1], '8791');
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test('local V7 launcher rejects undersized or out-of-range context before starting the server', () => {
  const fixture = setup();
  try {
    const result = spawnSync('bash', [launcher], { encoding: 'utf8', env: {
      ...process.env, SWORD_ETHICS_V7_DIR: fixture.modelRoot, SWORD_ETHICS_V7_CONTEXT_SIZE: '8192',
      LLAMA_SERVER_BIN: fixture.server, TEST_ARGS_OUT: fixture.argsOut,
    } });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /multiple of 1024 from 12288 through 32768/);
    assert.throws(() => readFileSync(fixture.argsOut));
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});
