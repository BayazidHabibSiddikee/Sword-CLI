#!/usr/bin/env node
// Create an npm-installable CLI package containing the engineering skill pack.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { engineeringSkills } from './engineering-skill-list.mjs';
import { npmInvocation } from './npm-cli.js';

function npmPack(cwd, staging) {
  const invocation = npmInvocation(['pack', '--json', '--ignore-scripts', '--pack-destination', staging]);
  return JSON.parse(execFileSync(invocation.command, invocation.args, {
    cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  }))[0];
}

const args = process.argv.slice(2);
const edition = ['--combined', '--defensive'].includes(args[0]) ? args.shift().slice(2) : 'engineering';
if (args.length > 1 || args[0]?.startsWith('--')) {
  console.error('Usage: node scripts/build-engineering-app.mjs [--combined|--defensive] [output-directory]');
  process.exit(2);
}
const selectedSkills = [];
if (edition !== 'defensive') selectedSkills.push('sword-tool-guide', ...engineeringSkills);
if (edition !== 'engineering') selectedSkills.push(
  'defensive-tool-guide', 'defensive-environment-review', 'kali-defensive-toolkit', 'ethics-footprint'
);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = resolve(args[0] || join(root, 'dist'));
const staging = mkdtempSync(join(tmpdir(), 'sword-engineering-app-'));
try {
  const source = npmPack(root, staging);
  execFileSync('tar', ['-xzf', join(staging, source.filename), '-C', staging]);
  const pkgDir = join(staging, 'package');
  const skillDir = join(pkgDir, 'cli', 'skills');
  if (edition === 'defensive') {
    rmSync(join(pkgDir, 'cli', 'lab'), { recursive: true, force: true });
    rmSync(join(pkgDir, 'sword.mjs'), { force: true });
    rmSync(join(pkgDir, 'bin', 'sword'), { force: true });
  }
  for (const entry of readdirSync(skillDir, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(join(skillDir, entry.name, 'SKILL.md')) && !selectedSkills.includes(entry.name)) {
      rmSync(join(skillDir, entry.name), { recursive: true, force: true });
    }
  }
  for (const skill of selectedSkills) {
    if (!existsSync(join(skillDir, skill, 'SKILL.md'))) throw new Error(`Missing bundled skill: ${skill}`);
  }
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  manifest.name = `sword-${edition}-cli`;
  manifest.description = `SwordCLI local agent with bundled ${edition} workflow guidance`;
  manifest.bin = { [`sword-${edition}`]: 'cli/flow.js', ...(edition === 'defensive' ? {} : { sword: 'sword.mjs' }) };
  delete manifest.devDependencies;
  delete manifest.scripts;
  delete manifest.comments;
  writeFileSync(join(pkgDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const packed = npmPack(pkgDir, staging);
  mkdirSync(outputDir, { recursive: true });
  const output = join(outputDir, packed.filename);
  copyFileSync(join(staging, packed.filename), output);
  console.log(`SwordCLI package: ${output}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
