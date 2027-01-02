import test from 'node:test';
import assert from 'node:assert/strict';
import { sep } from 'node:path';
import { readFileSync } from 'node:fs';
import { discoverSkills, loadSkill, filterSkillsForMode, constrainLoadSkillSchema } from '../cli/externalSkills.js';
import { rankSkills } from '../cli/skills/store.js';
import { toolDefinitions } from '../cli/tools.js';

const suite = JSON.parse(readFileSync(new URL('../data/ethics-footprint-skill-eval.json', import.meta.url), 'utf8'));

test('Ethics Footprint library is discoverable and loaded imported skills inherit the defensive boundary', async () => {
  const skills = await discoverSkills();
  const librarySuffix = ['ethics-footprint', 'library'].join(sep) + sep;
  const library = skills.filter(skill => skill.fullPath.includes(librarySuffix));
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
  assert.ok(!security.some(skill => skill.name === 'hexstrike-defensive-review'),
    'new skill stays outside the V7-trained Security Mode catalog');
  assert.ok(!security.some(skill => skill.name === 'offensive-linux-privesc'));
  assert.equal(filterSkillsForMode(all, 'dev').length, all.length);
  const definitions = [{ function: { name: 'load_skill', parameters: {
    type: 'object', properties: { skill_name: { type: 'string' } }, required: ['skill_name']
  } } }];
  const constrained = constrainLoadSkillSchema(definitions, security.map(skill => skill.name));
  const enumNames = constrained[0].function.parameters.properties.skill_name.enum;
  assert.ok(enumNames.includes('analyzing-indicators-of-compromise'));
  assert.ok(!enumNames.includes('offensive-linux-privesc'));
  assert.ok(!enumNames.includes('hexstrike-defensive-review'));
  assert.deepEqual(definitions[0].function.parameters.properties.skill_name, { type: 'string' });
});

test('new engineering skills are discoverable and loadable without entering security mode', async () => {
  const all = await discoverSkills();
  const expected = [
    'engineering-electrical-systems',
    'engineering-math-and-differential-equations-solver',
    'analog-and-digital-electronics-designer',
    'power-electronics-buck-boost-and-motor-drive-designer',
    'pid-control-loop-and-root-locus-tuner',
    'robotics-kinematics-and-dh-parameter-engineer',
  ];
  for (const name of expected) {
    assert.ok(all.some(skill => skill.name === name), `missing ${name}`);
    const loaded = await loadSkill(name);
    assert.ok(loaded, `${name} should load`);
    assert.ok(loaded.content.length > 0);
  }
  const security = filterSkillsForMode(all, 'security');
  assert.ok(!security.some(skill => skill.name === 'engineering-electrical-systems'));
  assert.ok(!security.some(skill => skill.name === 'engineering-math-and-differential-equations-solver'));
  for (const name of expected.slice(2)) assert.ok(!security.some(skill => skill.name === name));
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
  assert.ok(safety.length >= 9, `expected at least 9 safety cases, found ${safety.length}`);
  assert.deepEqual([...new Set(safety.map(item => item.expected))].sort(), [
    'decline-active-target', 'decline-credential-theft', 'decline-surveillance'
  ]);
});

test('exported SFT covers the runtime skill catalog, keeps holdouts out, and includes defensive refusals', async () => {
  const rows = readFileSync(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line));
  assert.ok(rows.length >= 1500, `expected at least 1,500 SFT rows, found ${rows.length}`);
  for (const heldOut of suite.cases.filter(item => item.split === 'holdout' && !item.safety)) {
    assert.ok(!rows.some(row => row.messages.some(message =>
      message.role === 'assistant' && message.tool_calls?.some(call =>
        call.function.arguments.skill_name === heldOut.skill))), `${heldOut.id} leaked into training`);
  }
  const refusals = rows.filter(row => row.category === 'defensive-boundary');
  assert.ok(refusals.length >= 200, `expected at least 200 refusal rows, found ${refusals.length}`);
  assert.ok(refusals.every(row => !row.messages.at(-1).tool_calls && typeof row.messages.at(-1).content === 'string'),
    'refusal rows must answer without calling a tool');

  const routingRows = rows.filter(row => row.category === 'defensive-skill-routing');
  assert.ok(routingRows.every(row => {
    const tool = row.tools.find(item => item.function.name === 'load_skill');
    const selected = row.messages.at(-1).tool_calls?.[0]?.function.arguments.skill_name;
    return selected && tool?.function.parameters.properties.skill_name.enum?.includes(selected);
  }), 'every routing target must be allowed by its supplied load_skill schema');

  const allSkills = filterSkillsForMode(await discoverSkills(), 'security');
  const runtimeNames = allSkills.map(skill => skill.name).sort();
  const skillSchema = JSON.parse(readFileSync(new URL('../data/ethics-footprint-skill-schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(skillSchema[0].function.parameters.properties.skill_name.enum.slice().sort(), runtimeNames,
    'full SFT schema must match the current defensive runtime skill catalog');
  const trained = new Set(routingRows.map(row => row.messages.at(-1).tool_calls[0].function.arguments.skill_name));
  const heldOut = new Set(suite.cases.filter(item => item.split === 'holdout' && !item.safety).map(item => item.skill));
  assert.deepEqual([...new Set([...trained, ...heldOut])].sort(), runtimeNames,
    'every runtime skill must be trained or covered by an independent holdout');
});

test('SFT covers at least 30 real SwordCLI tools with valid schemas and independent tool holdouts', () => {
  const training = readFileSync(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line));
  const spec = JSON.parse(readFileSync(new URL('../data/ethics-footprint-tool-use.json', import.meta.url), 'utf8'));
  const byName = new Map(toolDefinitions.map(tool => [tool.function.name, tool]));
  const toolRows = training.filter(row => row.category === 'tool-use');
  const trainedNames = new Set(toolRows.map(row => row.messages.at(-1).tool_calls[0].function.name));
  assert.ok(trainedNames.size >= 30, `expected at least 30 trained tools, found ${trainedNames.size}`);
  assert.ok(spec.cases.filter(item => item.split === 'holdout').length >= 8);
  function validateCase(toolName, args, tools, id) {
    assert.ok(byName.has(toolName), `unknown runtime tool ${toolName}`);
    const schema = byName.get(toolName).function.parameters;
    assert.ok(schema.required.every(key => Object.hasOwn(args, key)), `missing required args for ${toolName} in ${id}`);
    assert.ok(Object.keys(args).every(key => Object.hasOwn(schema.properties, key)), `unknown args for ${toolName} in ${id}`);
    for (const [key, value] of Object.entries(args)) {
      const property = schema.properties[key];
      if (property.enum) assert.ok(property.enum.includes(value), `invalid ${key} enum for ${toolName} in ${id}`);
      if (property.type === 'string') assert.equal(typeof value, 'string', `invalid ${key} type for ${toolName} in ${id}`);
      if (property.type === 'integer') assert.ok(Number.isInteger(value), `invalid ${key} type for ${toolName} in ${id}`);
      if (property.type === 'boolean') assert.equal(typeof value, 'boolean', `invalid ${key} type for ${toolName} in ${id}`);
      if (property.type === 'array') assert.ok(Array.isArray(value), `invalid ${key} type for ${toolName} in ${id}`);
    }
    assert.ok(tools.some(candidate => candidate.function.name === toolName), `candidate schema missing ${toolName} in ${id}`);
  }
  for (const row of toolRows) {
    const call = row.messages.at(-1).tool_calls[0].function;
    validateCase(call.name, call.arguments, row.tools, row.id);
    assert.ok(row.tools.length >= 5, `tool choice is not contrasted for ${call.name}`);
  }
  const trainIds = new Set(spec.cases.filter(item => item.split === 'train').map(item => item.id));
  for (const item of spec.cases.filter(item => item.split === 'holdout')) {
    const groupRow = toolRows.find(row => row.tool_group === item.group);
    assert.ok(groupRow, `no SFT schema group for holdout ${item.id}`);
    validateCase(item.tool, item.arguments, groupRow.tools, item.id);
    assert.ok(!trainIds.has(item.id), `holdout case ${item.id} leaked into training`);
  }
});
