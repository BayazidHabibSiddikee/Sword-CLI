#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolDefinitions } from '../cli/tools.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'data/tool-use-eval.json');
const output = resolve(root, 'data/tool-use-sft.jsonl');
const { cases } = JSON.parse(await readFile(source, 'utf8'));
const usedNames = new Set(cases.map(item => item.tool));
const tools = toolDefinitions.filter(item => usedNames.has(item.function.name));
if (tools.length !== 38) throw new Error(`Expected 38 callable tools, found ${tools.length}`);
const byName = new Map(tools.map(item => [item.function.name, item]));
const rows = cases.map(item => {
  const def = byName.get(item.tool);
  if (!def) throw new Error(`Missing schema for ${item.tool}`);
  const args = item.lab ? { command: 'node', args: ['sword.mjs', 'lab', item.lab.adapter, item.lab.action] } : item.arguments;
  return {
    id: item.id,
    category: item.category,
    messages: [
      { role: 'user', content: item.prompt },
      { role: 'assistant', tool_calls: [{ type: 'function', function: { name: item.tool, arguments: args } }] },
    ],
    tools,
  };
});
await mkdir(dirname(output), { recursive: true });
await writeFile(output, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
console.log(`Exported ${rows.length} examples covering ${tools.length} model-callable tool schemas and Lab adapter workflows to ${output}`);
