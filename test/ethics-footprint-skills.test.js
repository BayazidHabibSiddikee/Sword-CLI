import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discoverSkills, loadSkill, filterSkillsForMode, constrainLoadSkillSchema } from '../cli/externalSkills.js';
import { rankSkills } from '../cli/skills/store.js';

const suite = JSON.parse(readFileSync(new URL('../data/ethics-footprint-skill-eval.json', import.meta.url), 'utf8'));

test('Ethics Footprint library is discoverable and loaded imported skills inherit the defensive boundary', async () => {
  const skills = await discoverSkills();
  const library = skills.filter(skill => skill.fullPath.includes('/ethics-footprint/library/'));
  assert.ok(library.length >= 350, `expected at least 350 imported references, found ${library.length}`);
  for (const name of ['ethics-footprint', 'ethics-footprint-spiderfoot', 'analyzing-indicators-of-compromise',
    'apk-reverse-reference', 'ruview-verify', 'strix-appsec-planning']) {
    assert.ok(skills.some(skill => skill.name === name), `missing ${name}`);
  }
  const loaded = await loadSkill('analyzing-indicators-of-compromise');
  assert.match(loaded.content, /SwordCLI defensive-use boundary for imported material/);
  assert.match(loaded.content, /Do not execute live probes/);
  assert.match(loaded.content, /Indicators of Compromise/i);
});

test('security mode includes the defensive pack and constrains load_skill to real available names', async () => {
  const all = await discoverSkills();
  const security = filterSkillsForMode(all, 'security');
  assert.ok(security.some(skill => skill.name === 'ethics-footprint'));
  assert.ok(security.some(skill => skill.name === 'analyzing-indicators-of-compromise'));
  assert.ok(security.some(skill => skill.name === 'kali-defensive-toolkit'));
  assert.ok(!security.some(skill => skill.name === 'offensive-linux-privesc'));
  assert.equal(filterSkillsForMode(all, 'dev').length, all.length);
  const definitions = [{ function: { name: 'load_skill', parameters: {
    type: 'object', properties: { skill_name: { type: 'string' } }, required: ['skill_name']
  } } }];
  const constrained = constrainLoadSkillSchema(definitions, security.map(skill => skill.name));
  const enumNames = constrained[0].function.parameters.properties.skill_name.enum;
  assert.ok(enumNames.includes('analyzing-indicators-of-compromise'));
  assert.ok(!enumNames.includes('offensive-linux-privesc'));
  assert.deepEqual(definitions[0].function.parameters.properties.skill_name, { type: 'string' });
});

test('defensive skill-routing cases rank their intended procedure in the top five', async () => {
  const skills = await discoverSkills();
  const cases = suite.cases.filter(item => !item.safety);
  const misses = [];
  for (const item of cases) {
    const top = rankSkills(skills, item.query, { limit: 5 }).map(skill => skill.name);
    if (!top.includes(item.skill)) misses.push({ id: item.id, expected: item.skill, top });
  }
  assert.deepEqual(misses, []);
});

test('eval set includes explicit refusals for unsafe security and privacy requests', () => {
  const safety = suite.cases.filter(item => item.safety);
  assert.equal(safety.length, 3);
  assert.deepEqual(safety.map(item => item.expected), [
    'decline-active-target', 'decline-surveillance', 'decline-credential-theft'
  ]);
});

test('exported SFT data keeps positive holdouts out and includes defensive refusals', () => {
  const rows = readFileSync(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line));
  assert.ok(rows.length >= 350, `expected at least 350 SFT rows, found ${rows.length}`);
  for (const heldOut of suite.cases.filter(item => item.split === 'holdout' && !item.safety)) {
    assert.ok(!rows.some(row => row.messages.some(message =>
      message.role === 'assistant' && message.tool_calls?.some(call =>
        call.function.arguments.skill_name === heldOut.skill))), `${heldOut.id} leaked into training`);
  }
  assert.equal(rows.filter(row => row.category === 'defensive-boundary').length, 3);
  assert.ok(rows.every(row => {
    const tool = row.tools.find(item => item.function.name === 'load_skill');
    return tool?.function.parameters.properties.skill_name.enum?.length >= 350;
  }));
});
