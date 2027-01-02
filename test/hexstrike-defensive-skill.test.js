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

test('HexStrike-derived review guides are discoverable, loadable, and excluded from the V7 security catalog', async () => {
  const expected = [
    ['hexstrike-web-app-review', /scanner alert from a confirmed vulnerability/],
    ['hexstrike-cloud-container-review', /cloud accounts, clusters, registries/],
    ['hexstrike-forensics-review', /chain of custody/],
    ['hexstrike-network-exposure-review', /Do not run scans, port probes/],
    ['hexstrike-dependency-risk-review', /exact affected version range/],
    ['hexstrike-asset-inventory-review', /Do not enumerate, probe, scan/],
    ['hexstrike-threat-intel-review', /Do not retrieve, generate, or execute exploit material/],
    ['hexstrike-api-security-review', /object-level and function-level authorization/],
    ['hexstrike-binary-firmware-review', /Do not execute unknown binaries/],
  ];
  const all = await discoverSkills();
  const security = filterSkillsForMode(all, 'security');
  for (const [name, evidence] of expected) {
    const skill = all.find(item => item.name === name);
    assert.ok(skill, `${name} should be discoverable`);
    const loaded = await loadSkill(name);
    assert.match(loaded.content, evidence);
    assert.match(loaded.content, /No upstream skill text or source code is included/);
    assert.ok(!security.some(item => item.name === name), `${name} must stay outside the V7 security catalog`);
  }
});
