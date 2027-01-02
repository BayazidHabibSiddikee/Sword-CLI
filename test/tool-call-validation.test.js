import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTurn, explicitReadRequest } from '../cli/agent.js';
import { createTools, toolDefinitions } from '../cli/tools.js';

const readCall = (arguments_) => ({ id: 'read-1', type: 'function', function: {
  name: 'read_file', arguments: arguments_
} });

test('schema-invalid explicit reads are rejected, retried with the exact scoped schema, and preserve values', async () => {
  const messages = [{ role: 'user', content: 'Read the file evidence/incident-7.json.' }];
  const request = explicitReadRequest(messages, toolDefinitions);
  const calls = [];
  const executed = [];
  let requestNumber = 0;
  const result = await runTurn({
    messages,
    requiredTool: 'read_file',
    requiredToolSchema: request.tools[0].function.parameters,
    toolSchemas: toolDefinitions,
    request: async (history, options) => {
      calls.push(options);
      requestNumber++;
      if (requestNumber === 1) return { choices: [{ message: { role: 'assistant', tool_calls: [
        readCall(JSON.stringify({ path: 'evidence/incident-7.json', limit: 50 }))
      ] } }] };
      if (requestNumber === 2) return { choices: [{ message: { role: 'assistant', tool_calls: [
        readCall(JSON.stringify({ path: 'evidence/incident-7.json' }))
      ] } }] };
      return { choices: [{ message: { role: 'assistant', content: 'The requested file was read.' } }] };
    },
    execute: async (name, args) => { executed.push([name, args]); return { content: 'fixture' }; },
  });
  assert.equal(requestNumber, 3);
  assert.equal(calls[1].retryTool.name, 'read_file');
  assert.deepEqual(calls[1].retryTool.parameters.properties.path.enum, ['evidence/incident-7.json']);
  assert.deepEqual(executed, [['read_file', { path: 'evidence/incident-7.json' }]]);
  assert.match(result.text, /requested file was read/i);
});

test('a parsed explicit read is executed with exact arguments when the provider omits its required call', async () => {
  const messages = [{ role: 'user', content: 'Read the file evidence/incident-7.json and summarize it.' }];
  const request = explicitReadRequest(messages, toolDefinitions);
  let requests = 0;
  const executed = [];
  const result = await runTurn({
    messages,
    requiredTool: 'read_file',
    requiredToolSchema: request.tools[0].function.parameters,
    toolSchemas: toolDefinitions,
    request: async () => {
      requests++;
      if (requests === 1) return { choices: [{ message: { role: 'assistant', content: 'I will inspect it now.' } }] };
      return { choices: [{ message: { role: 'assistant', content: 'The file contains fixture evidence.' } }] };
    },
    execute: async (name, args) => { executed.push([name, args]); return { content: 'fixture evidence' }; },
  });
  assert.equal(requests, 2);
  assert.deepEqual(executed, [['read_file', { path: 'evidence/incident-7.json' }]]);
  assert.equal(result.execution[0].status, 'succeeded');
});

test('one schema-invalid call rejects the whole call group before any tool is executed', async () => {
  const write = toolDefinitions.find(item => item.function.name === 'write_file');
  const calls = [
    readCall(JSON.stringify({ path: 'evidence/incident.log' })),
    { id: 'write-1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({
      path: 'report.txt', content: 'summary', overwrite_anyway: true
    }) } },
  ];
  let requests = 0;
  let executions = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Review the evidence and prepare a report.' }],
    toolSchemas: [toolDefinitions.find(item => item.function.name === 'read_file'), write],
    maxValidationRetries: 0,
    request: async () => {
      requests++;
      return { choices: [{ message: { role: 'assistant', tool_calls: calls } }] };
    },
    execute: async () => { executions++; return { ok: true }; },
  });
  assert.equal(requests, 1);
  assert.equal(executions, 0);
  assert.match(result.text, /schema validation/i);
  assert.ok(result.execution.every(item => item.status === 'failed'));
});

test('malformed JSON is retried only up to the configured bound and never dispatched', async () => {
  let requests = 0;
  let executions = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Please read the evidence file.' }],
    toolSchemas: [toolDefinitions.find(item => item.function.name === 'read_file')],
    maxValidationRetries: 2,
    request: async () => {
      requests++;
      return { choices: [{ message: { role: 'assistant', tool_calls: [readCall('{')] } }] };
    },
    execute: async () => { executions++; return { content: 'must not run' }; },
  });
  assert.equal(requests, 3, 'initial response plus two bounded retries');
  assert.equal(executions, 0);
  assert.match(result.text, /invalid arguments|schema validation|keeps failing/i);
  assert.match(result.text, /no tool in the rejected batch was executed/i);
});

test('a valid consequential tool call still requires the existing approval gate', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'swordcli-tool-approval-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let approvals = 0;
  let requests = 0;
  const execute = createTools({
    cwd,
    definitions: [toolDefinitions.find(item => item.function.name === 'write_file')],
    approve: async () => { approvals++; return false; },
  });
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Create report.txt with a short summary.' }],
    toolSchemas: [toolDefinitions.find(item => item.function.name === 'write_file')],
    request: async () => {
      requests++;
      if (requests === 1) return { choices: [{ message: { role: 'assistant', tool_calls: [{
        id: 'write-1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({
          path: 'report.txt', content: 'summary'
        }) }
      }] } }] };
      return { choices: [{ message: { role: 'assistant', content: 'The write was denied.' } }] };
    },
    execute,
  });
  assert.equal(approvals, 1);
  await assert.rejects(access(join(cwd, 'report.txt')));
  assert.match(result.text, /denied|could not/i);
});
