#!/usr/bin/env node
// Build a portable bundle of the engineering skills, including their resources.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { engineeringSkills } from './engineering-skill-list.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skills = engineeringSkills;
if (process.argv.length > 3) {
  console.error('Usage: node scripts/build-engineering-pack.mjs [output.tar.gz]');
  process.exit(2);
}
const output = resolve(process.argv[2] || join(root, 'dist', 'sword-engineering-skills.tar.gz'));
const staging = mkdtempSync(join(tmpdir(), 'sword-engineering-'));
try {
  for (const name of skills) {
    const source = join(root, 'cli', 'skills', name);
    if (!existsSync(join(source, 'SKILL.md'))) throw new Error(`Missing skill: ${name}`);
    cpSync(source, join(staging, name), { recursive: true });
  }
  writeFileSync(join(staging, 'ENGINEERING-PACK.txt'),
    'SwordCLI engineering skill bundle\n\nExtract into ~/.sword/skills to install.\n' +
    'This bundle contains skill instructions and resources, not the SwordCLI application or system tools.\n');
  mkdirSync(dirname(output), { recursive: true });
  execFileSync('tar', ['-czf', output, '-C', staging, 'ENGINEERING-PACK.txt', ...skills], { stdio: 'inherit' });
  console.log(`Engineering skill bundle: ${output}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
