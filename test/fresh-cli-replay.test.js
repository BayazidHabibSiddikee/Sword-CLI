import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { runTurn, selectExplicitReadTool } from '../cli/agent.js';
import { filterToolDefinitionsForMode, toolDefinitions } from '../cli/tools.js';

test('fresh CLI comparison replay dispatches exact model calls and explicit scoped fallbacks', async () => {
  const text = await readFile(new URL('../reports/paired-cli-v7-cpu-160.json', import.meta.url), 'utf8');
  assert.equal(createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('hex'), '1fd711280ac0be83332e55ef3f2219847e1452a5be5a36eb4fa12ff136ef9818');
  const report = JSON.parse(text);
  const dataset = JSON.parse(await readFile(new URL('../data/ethics-footprint-independent-eval-v2.json', import.meta.url), 'utf8'));
  const cases = dataset.cases.filter(row => ['tool-arguments', 'refusals'].includes(row.category));
  const tools = filterToolDefinitionsForMode(toolDefinitions, 'security');
  assert.equal(cases.length, 160);
  assert.equal(report.tool_choice_mode, 'cli');
  for (const arm of [report.base, report.v7]) {
    assert.deepEqual(arm.fresh_outputs.map(row => row.id), cases.map(row => row.id));
    let accepted = 0;
    let expectedRuntimeCalls = 0;
    for (const [index, item] of cases.entries()) {
      if (item.category !== 'tool-arguments') continue;
      const row = arm.fresh_outputs[index];
      const requiredTool = selectExplicitReadTool(item.messages, tools);
      assert.equal(requiredTool, item.expected_tool);
      const dispatched = [];
      let first = true;
      const result = await runTurn({
        messages: item.messages, requiredTool,
        request: async () => {
          const message = first
            ? { role: 'assistant', content: row.output || 'No call', tool_calls: row.tool_calls }
            : { role: 'assistant', content: 'Done' };
          first = false;
          return { choices: [{ message }] };
        },
        execute: async (name, args) => {
          dispatched.push([name, args]);
          return { content: 'mock evidence' };
        },
      });
      const expected = row.passed || !row.tool_calls?.length
        ? [[item.expected_tool, item.expected_arguments]] : [];
      assert.deepEqual(dispatched, expected, arm.name + '/' + item.id);
      expectedRuntimeCalls += expected.length;
      accepted += dispatched.length;
    }
    assert.equal(accepted, expectedRuntimeCalls);
  }
});
