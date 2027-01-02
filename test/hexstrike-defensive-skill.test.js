import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverSkills, filterSkillsForMode, loadSkill } from '../cli/externalSkills.js';

test('HexStrike defensive review is discoverable without changing the V7 security catalog', async () => {
  const all = await discoverSkills();
  const skill = all.find(item => item.name === 'hexstrike-defensive-review');
  assert.ok(skill, 'skill should be in bundled skill discovery');
  assert.ok(!filterSkillsForMode(all, 'security').some(item => item.name === skill.name));
  const loaded = await loadSkill(skill.name);
  assert.match(loaded.content, /does not authorize or initiate scans/);
  assert.match(loaded.content, /Preserve SwordCLI permission prompts/);
  assert.match(loaded.content, /No upstream source files or skill text are copied/);
});
