import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scanCodebase } from '../cli/audit/codeScanner.js';

function fixture() { return mkdtempSync(join(tmpdir(), 'sword-code-audit-')); }

test('scanCodebase detects common source security patterns and redacts credentials', async () => {
  const root = fixture();
  try {
    writeFileSync(join(root, 'app.js'), [
      "const API_KEY = 'sk_live_very_secret_value_123';",
      'ACCESS_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz123456',
      'const tls = { rejectUnauthorized: false };',
      'eval(userInput);',
      ''
    ].join('\n'));
    const report = await scanCodebase(root);
    assert.equal(report.scannedFiles, 1);
    assert.ok(report.findings.some(item => item.id === 'SWORD001'));
    assert.ok(report.findings.some(item => item.id === 'SWORD003'));
    assert.ok(report.findings.some(item => item.id === 'SWORD004'));
    assert.ok(!JSON.stringify(report).includes('sk_live_very_secret_value_123'));
    assert.ok(!JSON.stringify(report).includes('ghp_abcdefghijklmnopqrstuvwxyz123456'));
    assert.ok(report.findings.filter(item => item.id === 'SWORD001').every(item => item.evidence.includes('[REDACTED]')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('scanCodebase ignores dependencies, build outputs, and lockfiles', async () => {
  const root = fixture();
  try {
    mkdirSync(join(root, 'node_modules', 'demo'), { recursive: true });
    mkdirSync(join(root, 'dist'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'demo', 'index.js'), 'eval(input);');
    writeFileSync(join(root, 'dist', 'bundle.js'), 'eval(input);');
    writeFileSync(join(root, 'package-lock.json'), '{"scripts":"eval(input)"}');
    writeFileSync(join(root, 'src.py'), 'print("safe")');
    const report = await scanCodebase(root);
    assert.equal(report.scannedFiles, 1);
    assert.equal(report.findings.length, 0);
    assert.ok(report.skipped.ignored >= 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('scanCodebase skips symlinks and oversized files', async () => {
  const root = fixture();
  const outside = fixture();
  try {
    writeFileSync(join(outside, 'external.js'), 'eval(input);');
    symlinkSync(join(outside, 'external.js'), join(root, 'linked.js'));
    writeFileSync(join(root, 'large.js'), 'x'.repeat(128));
    const report = await scanCodebase(root, { maxFileBytes: 32 });
    assert.equal(report.scannedFiles, 0);
    assert.equal(report.skipped.symlink, 1);
    assert.equal(report.skipped.oversized, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('scanCodebase reports deterministic rule IDs, line numbers, and limitations', async () => {
  const root = fixture();
  try {
    writeFileSync(join(root, 'server.py'), 'import subprocess\nsubprocess.run(cmd, shell=True)\n');
    const report = await scanCodebase(root);
    const finding = report.findings.find(item => item.id === 'SWORD005');
    assert.equal(finding.line, 2);
    assert.equal(finding.severity, 'high');
    assert.ok(report.limitations.some(item => item.includes('human verification')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
