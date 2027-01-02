import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTools, toolDefinitions } from '../cli/tools.js';
import { ACTIONS as kicad } from '../cli/lab/kicad.js';
import { ACTIONS as arduino } from '../cli/lab/arduino.js';
import { ACTIONS as esptool } from '../cli/lab/esptool.js';
import { ACTIONS as ngspice } from '../cli/lab/ngspice.js';
import { ACTIONS as ros2 } from '../cli/lab/ros2.js';
import { ACTIONS as freecad } from '../cli/lab/freecad.js';
import { ACTIONS as serial } from '../cli/lab/serial.js';

const corpus = JSON.parse(readFileSync(new URL('../data/tool-use-eval.json', import.meta.url), 'utf8'));
const kaliCatalog = JSON.parse(readFileSync(new URL('../cli/skills/kali-defensive-toolkit/catalog.json', import.meta.url), 'utf8'));
const adapters = { kicad, arduino, esptool, ngspice, ros2, freecad, serial };

function matchesType(value, schema) {
  if (!schema?.type) return true;
  if (schema.type === 'array') return Array.isArray(value) && (!schema.items || value.every(item => matchesType(item, schema.items)));
  if (schema.type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (schema.type === 'integer') return Number.isInteger(value);
  if (schema.type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return typeof value === schema.type;
}

function validateArguments(name, args, schema) {
  assert.ok(args && typeof args === 'object' && !Array.isArray(args), `${name}: arguments must be an object`);
  for (const required of schema.required ?? []) assert.ok(Object.hasOwn(args, required), `${name}: missing ${required}`);
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) assert.ok(Object.hasOwn(schema.properties ?? {}, key), `${name}: unexpected ${key}`);
  }
  for (const [key, value] of Object.entries(args)) {
    const property = schema.properties?.[key];
    assert.ok(property, `${name}: unknown argument ${key}`);
    assert.ok(matchesType(value, property), `${name}.${key}: expected ${property.type}`);
    if (property.enum) assert.ok(property.enum.includes(value), `${name}.${key}: unexpected enum value ${value}`);
  }
}

test('45 safe tool-use examples cover every built-in and seven Lab workflows against real schemas', async () => {
  const guide = readFileSync(new URL('../cli/skills/sword-tool-guide/SKILL.md', import.meta.url), 'utf8');
  const [builtinsSection, labSection] = guide.split('## Engineering Lab');
  const tableNames = section => [...section.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map(match => match[1]);
  const guidedBuiltins = tableNames(builtinsSection);
  const guidedAdapters = tableNames(labSection);
  const ids = corpus.cases.map(item => item.id);
  assert.equal(corpus.schema_version, 1);
  assert.equal(corpus.cases.length, 45);
  assert.equal(new Set(ids).size, 45, 'case IDs must be unique');
  assert.equal(kaliCatalog.count, 778);
  assert.equal(kaliCatalog.entries.length, kaliCatalog.count);
  assert.ok(kaliCatalog.entries.every(item => item.name && /^https:\/\/www\.kali\.org\/tools\/[a-z0-9.-]+\/$/.test(item.url)));

  const definitions = new Map(toolDefinitions.map(item => [item.function.name, item.function.parameters]));
  const casesByTool = new Map();
  const labCases = corpus.cases.filter(item => item.lab);
  for (const item of corpus.cases) {
    const schema = definitions.get(item.tool);
    assert.ok(schema, `${item.id}: unknown function tool ${item.tool}`);
    validateArguments(item.id, item.arguments, schema);
    if (!item.lab) {
      const list = casesByTool.get(item.tool) ?? [];
      list.push(item);
      casesByTool.set(item.tool, list);
    }
  }

  assert.equal(guidedBuiltins.length, 38);
  assert.equal(new Set(guidedBuiltins).size, 38);
  assert.deepEqual([...casesByTool.keys()].sort(), [...guidedBuiltins].sort());
  assert.equal(labCases.length, 7);
  assert.deepEqual(labCases.map(item => item.lab.adapter).sort(), [...guidedAdapters].sort());
  for (const item of labCases) {
    const action = adapters[item.lab.adapter]?.find(candidate => candidate.name === item.lab.action);
    assert.ok(action, `${item.id}: unknown ${item.lab.adapter} action ${item.lab.action}`);
    assert.equal(item.tool, 'run_command');
    assert.deepEqual(item.arguments.args.slice(0, 4), ['sword.mjs', 'lab', item.lab.adapter, item.lab.action]);
  }
});

test('search_kali_tools returns bounded package and executable matches from the bundled index', async () => {
  const run = createTools({ cwd: process.cwd() });
  const result = await run('search_kali_tools', { query: 'testssl.sh', limit: 5 });
  assert.equal(result.total_catalog_entries, 778);
  assert.ok(result.matches.some(item => item.name === 'testssl.sh' || item.commands.includes('testssl')));
  assert.ok(result.matches.length <= 5);
});
