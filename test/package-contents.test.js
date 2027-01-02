import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { npmInvocation } from '../scripts/npm-cli.js';

test('npm package excludes local runtime data and nested installed dependencies', () => {
  const destination = mkdtempSync(join(tmpdir(), 'sword-package-'));
  try {
    const root = join(import.meta.dirname, '..');
    const npm = npmInvocation(['pack', '--json', '--ignore-scripts', '--pack-destination', destination]);
    const result = JSON.parse(execFileSync(npm.command, npm.args, {
      cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
    }))[0];
    const paths = execFileSync('tar', ['-tzf', join(destination, result.filename)], { encoding: 'utf8' })
      .trim().split(/\r?\n/).map(path => path.replaceAll('\\', '/'));
    assert.ok(paths.includes('package/cli/flow.js'));
    assert.ok(!paths.includes('package/scripts/installer-loopback-only.cjs'));
    assert.ok(!paths.includes('package/scripts/test-installer-lifecycle.mjs'));
    assert.ok(paths.includes('package/cli/skills/mechatronics-robotics-engineering-suite/SKILL.md'));
    assert.ok(paths.includes('package/cli/skills/kali-defensive-toolkit/SKILL.md'));
    assert.ok(paths.includes('package/cli/skills/ethics-footprint/SKILL.md'));
    assert.ok(paths.includes('package/cli/skills/ethics-footprint/library/SOURCE.json'));
    assert.ok(paths.includes('package/cli/skills/ethics-footprint/library/analyzing-indicators-of-compromise/SKILL.md'));
    assert.ok(paths.includes('package/cli/skills/defensive-tool-guide/SKILL.md'));
    const packagedTrainingData = paths.filter(path =>
      /^package\/data\/(?:ethics-footprint-skill-sft|tool-use-sft)\.jsonl$/.test(path));
    assert.deepEqual(packagedTrainingData, [], 'training SFT data must not ship in the npm package');
    const unwanted = paths.filter(path => /(?:^|\/)node_modules\/|\.db(?:-|$)|\.key$|\.pem$|\.log$|(?:^|\/)\.env(?:\.|$)/.test(path));
    assert.deepEqual(unwanted, []);
    const developmentEvaluationFiles = paths.filter(path =>
      /^package\/data\/(?:ethics-footprint-independent-eval-v|defensive-model-eval-dev-|defensive-privacy-eval-dev-|engineering-independent-eval-dev-)/.test(path)
      || /^package\/scripts\/(?:defensive-model-evaluation\.mjs|engineering-independent-benchmark\.mjs|verify-engineering-independent-references\.py)$/.test(path));
    assert.deepEqual(developmentEvaluationFiles, [], 'development evaluation corpora and evaluators must not ship in the npm package');
    execFileSync('tar', ['-xzf', join(destination, result.filename), '-C', destination]);
    // Reuse the test checkout's installed dependencies; this is a package smoke
    // test, not a clean npm installation or companion-workspace test.
    symlinkSync(join(root, 'node_modules'), join(destination, 'package', 'node_modules'), 'dir');
    const help = execFileSync(process.execPath, [join(destination, 'package', 'cli', 'flow.js'), '--help'], {
      cwd: destination, env: { ...process.env, HOME: destination }, encoding: 'utf8',
    });
    assert.match(help, /SwordCLI/);
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
});
