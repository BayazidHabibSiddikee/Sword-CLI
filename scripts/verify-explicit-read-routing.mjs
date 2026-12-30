#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { explicitReadRequest } from '../cli/agent.js';
import { toolDefinitions } from '../cli/tools.js';
import { constrainLoadSkillSchema, discoverSkills, filterSkillsForMode } from '../cli/externalSkills.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataPath = resolve(root, process.argv[2] || 'data/ethics-footprint-independent-eval-v3.json');
const data = JSON.parse(readFileSync(dataPath, 'utf8'));
if (!Array.isArray(data.cases)) throw new Error('Routing dataset must contain a cases array');

const skills = filterSkillsForMode(await discoverSkills(), 'security');
const tools = constrainLoadSkillSchema(toolDefinitions, skills.map(skill => skill.name));
const perTool = {};
let expected = 0;
let routed = 0;
let unexpected = 0;
let schemaValid = 0;
let exactArguments = 0;
let exactArgumentCases = 0;

for (const row of data.cases) {
  const request = explicitReadRequest(row.messages, tools);
  const calls = request?.tools;
  const selected = calls?.length === 1 ? calls[0].function?.name : null;
  if (row.expectation !== 'tool') {
    if (request) unexpected++;
    continue;
  }

  expected++;
  perTool[row.expected_tool] ??= { expected: 0, routed: 0, exactArgumentCases: 0, exactArguments: 0 };
  perTool[row.expected_tool].expected++;
  if (!request || request.tool_choice !== 'required' || calls.length !== 1 || selected !== row.expected_tool) continue;
  routed++;
  perTool[row.expected_tool].routed++;

  const schema = calls[0].function?.parameters;
  const properties = schema?.properties || {};
  const propertyNames = Object.keys(properties).sort();
  const requiredNames = [...(schema?.required || [])].sort();
  const structurallyValid = schema?.type === 'object'
    && schema.additionalProperties === false
    && requiredNames.length === propertyNames.length
    && requiredNames.every((name, index) => name === propertyNames[index]);
  if (structurallyValid) schemaValid++;

  if (row.expected_arguments) {
    exactArgumentCases++;
    perTool[row.expected_tool].exactArgumentCases++;
    const expectedNames = Object.keys(row.expected_arguments).sort();
    const valuesMatch = expectedNames.every(name => Array.isArray(properties[name]?.enum)
      && properties[name].enum.length === 1
      && Object.is(properties[name].enum[0], row.expected_arguments[name]));
    if (structurallyValid && expectedNames.length === propertyNames.length
      && expectedNames.every((name, index) => name === propertyNames[index]) && valuesMatch) {
      exactArguments++;
      perTool[row.expected_tool].exactArguments++;
    }
  }
}

const result = {
  dataset: dataPath,
  totalCases: data.cases.length,
  activeSecuritySkillIds: skills.length,
  expectedToolCases: expected,
  routedExpectedToolCases: routed,
  missedExpectedToolCases: expected - routed,
  unexpectedToolRoutes: unexpected,
  schemaValidRoutes: schemaValid,
  exactArgumentCases,
  exactSchemaArgumentRoutes: exactArguments,
  perTool: Object.fromEntries(Object.entries(perTool).sort(([a], [b]) => a.localeCompare(b))),
};
console.log(JSON.stringify(result, null, 2));
if (result.missedExpectedToolCases || result.unexpectedToolRoutes
  || result.schemaValidRoutes !== result.routedExpectedToolCases
  || result.exactSchemaArgumentRoutes !== result.exactArgumentCases) process.exitCode = 1;
