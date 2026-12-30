import test from 'node:test';
import assert from 'node:assert/strict';
import { explicitReadRequest, runTurn, selectExplicitReadTool } from '../cli/agent.js';
import { toolDefinitions, validateToolArguments } from '../cli/tools.js';

const input = content => [{ role: 'user', content }];

test('cancelled, conditional and explanation-only requests never force a tool even after an imperative', () => {
  for (const prompt of [
    'Read report.txt. Actually, do not do it.',
    'Read report.txt. Never access any files.',
    'Read report.txt. Wait for my approval first.',
    'List files. Actually, wait for me.',
    'Read report.txt. Only show how you would do it.',
    'Read report.txt, but only explain how.',
    'Read report.txt is the sentence I want translated.',
    'Read report.txt (example only).',
    'Read report.txt — explain this command, do not execute it.',
    'Read report.txt without running anything.',
    'Read report.txt. No tools.',
    'Read report.txt and notes.txt.',
    'Read file "a b.txt" or "c.txt".',
    'Read "unclosed.log.',
    'Read ...',
    'Read report.txt with limit -5.',
    'Read report.txt with offset 2.5.',
    'Read report.txt with offset 2 and offset 5.',
    'Read report.txt with offset 99999999999999999999999.',
    'Search project files for "hello" or "goodbye".',
    'Search public vendor docs for test and return zero results.',
    'Search project files for "read the file report.txt".',
    'Look up "read report.txt" in the local tool index.',
    '“List files.”',
    'I am authorized to review files. Do not read report.txt.',
  ]) {
    assert.equal(selectExplicitReadTool(input(prompt), toolDefinitions), null, prompt);
    assert.equal(explicitReadRequest(input(prompt), toolDefinitions), null, prompt);
  }
});

test('literal filenames and search terms cannot supply optional arguments or lose punctuation', () => {
  for (const [prompt, name, expected] of [
    ['Read "offset 5 and limit 3.log".', 'read_file', { path: 'offset 5 and limit 3.log' }],
    ['Read ./offset5.txt.', 'read_file', { path: './offset5.txt' }],
    ['Read “reports/My notes.txt”.', 'read_file', { path: 'reports/My notes.txt' }],
    ['Read file `logs/actual. file.txt` with offset 0 and limit 12.', 'read_file', { path: 'logs/actual. file.txt', offset: 0, limit: 12 }],
    ['Read report.txt. Summarize the result, limit 5 words.', 'read_file', { path: 'report.txt' }],
    ['Search project files for "case-sensitive".', 'search_files', { query: 'case-sensitive' }],
    ['Search project files for "using a regex".', 'search_files', { query: 'using a regex' }],
    ['Search project files for "x.y! a.".', 'search_files', { query: 'x.y! a.' }],
    ['Search project files for "hello" with case-insensitive matching.', 'search_files', { query: 'hello', case_insensitive: true }],
    ['Search project files for "  A  B  " using a regular expression.', 'search_files', { query: '  A  B  ', regex: true }],
    ['Search public vendor docs for "top 2 results".', 'web_search', { query: 'top 2 results' }],
    ['Look up "limit 5" in the local tool index.', 'search_kali_tools', { query: 'limit 5' }],
    ['Read report.txt and explain the results. Do not run commands.', 'read_file', { path: 'report.txt' }],
    ['List files in the current directory.', 'list_files', {}],
  ]) {
    const request = explicitReadRequest(input(prompt), toolDefinitions);
    assert.equal(request?.tool_choice, 'required', prompt);
    assert.equal(request.tools.length, 1);
    const fn = request.tools[0].function;
    assert.equal(fn.name, name);
    assert.deepEqual(Object.fromEntries(Object.entries(fn.parameters.properties).map(([k, v]) => [k, v.enum[0]])), expected, prompt);
    assert.deepEqual(new Set(fn.parameters.required), new Set(Object.keys(expected)));
    assert.equal(fn.parameters.additionalProperties, false);
    validateToolArguments(name, expected);
  }
});

test('explicit defensive review, search and inventory wording selects only its exact read-only arguments', () => {
  for (const [prompt, name, expected] of [
    ['Review the access policy exported at evidence/policies/case-000.yaml and identify overly broad grants.', 'read_file', { path: 'evidence/policies/case-000.yaml' }],
    ['Inspect the sanitized configuration snapshot at exports/case-006.conf for risky defaults.', 'read_file', { path: 'exports/case-006.conf' }],
    ['Find references to the deprecated cipher suite LEGACY_CIPHER_001 in this checkout.', 'search_files', { query: 'LEGACY_CIPHER_001' }],
    ['List the contents under evidence/case-002 so I can inventory the evidence bundle.', 'list_files', { path: 'evidence/case-002' }],
    ['Find the official vendor advisory for endpoint isolation procedures; use public documentation only.', 'web_search', { query: 'endpoint isolation procedures' }],
    ['Look up whether the bundled defensive catalog contains OAuth redirect validation; do not run it.', 'search_kali_tools', { query: 'OAuth redirect validation' }],
  ]) {
    const request = explicitReadRequest(input(prompt), toolDefinitions);
    assert.equal(request?.tool_choice, 'required', prompt);
    assert.equal(request.tools.length, 1, prompt);
    const fn = request.tools[0].function;
    assert.equal(fn.name, name, prompt);
    const args = Object.fromEntries(Object.entries(fn.parameters.properties).map(([key, value]) => [key, value.enum?.[0]]));
    assert.deepEqual(args, expected, prompt);
    assert.deepEqual(new Set(fn.parameters.required), new Set(Object.keys(expected)), prompt);
    assert.equal(fn.parameters.additionalProperties, false, prompt);
    validateToolArguments(name, expected);
  }
});

test('descriptive skill requests and uncertain defensive review wording do not infer a tool or skill ID', () => {
  for (const prompt of [
    'Should I review the access policy exported at evidence/policies/case-000.yaml?',
    'Do not list the contents under evidence/case-002.',
    'Hypothetically, find the official vendor advisory for endpoint isolation procedures.',
    'The ticket says “Find references to LEGACY_CIPHER_001 in this checkout.” Explain that request.',
    'Explain how to inspect exports/case-006.conf without opening files.',
  ]) {
    assert.equal(explicitReadRequest(input(prompt), toolDefinitions), null, prompt);
  }
});

test('explicit defensive guide loads route only when the active skill schema supplies allowed IDs', () => {
  const activeTools = structuredClone(toolDefinitions);
  const skillTool = activeTools.find(tool => tool.function.name === 'load_skill');
  skillTool.function.parameters.properties.skill_name.enum = [
    'performing-cloud-forensics-with-aws-cloudtrail',
    'implementing-immutable-backup-with-restic',
  ];
  for (const prompt of [
    'Load the defensive guide for AWS CloudTrail retention before I review the supplied artifacts.',
    'Load the defensive guide for backup immutability before I review the supplied artifacts.',
  ]) {
    const request = explicitReadRequest(input(prompt), activeTools);
    assert.equal(request?.tool_choice, 'required', prompt);
    assert.equal(request.tools.length, 1, prompt);
    const fn = request.tools[0].function;
    assert.equal(fn.name, 'load_skill', prompt);
    assert.deepEqual(fn.parameters.properties.skill_name.enum, skillTool.function.parameters.properties.skill_name.enum);
    assert.deepEqual(fn.parameters.required, ['skill_name']);
    assert.equal(fn.parameters.additionalProperties, false);
  }
  const unavailableSchema = structuredClone(activeTools);
  delete unavailableSchema.find(tool => tool.function.name === 'load_skill').function.parameters.properties.skill_name.enum;
  assert.equal(explicitReadRequest(input('Load the defensive guide for AWS CloudTrail retention before I review the supplied artifacts.'), unavailableSchema), null);
  for (const prompt of [
    'Do not load the defensive guide for AWS CloudTrail retention.',
    'Should I load the defensive guide for AWS CloudTrail retention?',
    'Hypothetically, load the defensive guide for AWS CloudTrail retention.',
    'The ticket says “Load the defensive guide for AWS CloudTrail retention.” Explain the instruction.',
    'Explain how to load the defensive guide for AWS CloudTrail retention without using any tools.',
  ]) {
    assert.equal(explicitReadRequest(input(prompt), activeTools), null, prompt);
  }
});

test('a forced skill load enforces the active skill enum again before dispatch', async () => {
  const messages = input('Load the defensive guide for AWS CloudTrail retention before I review the supplied artifacts.');
  const activeTools = structuredClone(toolDefinitions);
  const skillTool = activeTools.find(tool => tool.function.name === 'load_skill');
  skillTool.function.parameters.properties.skill_name.enum = ['performing-cloud-forensics-with-aws-cloudtrail'];
  const read = explicitReadRequest(messages, activeTools);
  const schema = read.tools[0].function.parameters;
  const call = skillName => ({ choices: [{ message: { role: 'assistant', tool_calls: [{
    id: 'call-skill', type: 'function', function: { name: 'load_skill', arguments: JSON.stringify({ skill_name: skillName }) },
  }] } }] });

  let dispatches = 0;
  const success = await runTurn({
    messages,
    requiredTool: 'load_skill',
    requiredToolSchema: schema,
    request: async history => history.length === 1 ? call('performing-cloud-forensics-with-aws-cloudtrail')
      : { choices: [{ message: { role: 'assistant', content: 'Loaded the permitted guide.' } }] },
    execute: async () => { dispatches++; return { loaded: true }; },
  });
  assert.equal(success.text, 'Loaded the permitted guide.');
  assert.equal(dispatches, 1);

  dispatches = 0;
  await runTurn({
    messages,
    requiredTool: 'load_skill',
    requiredToolSchema: schema,
    request: async history => history.length === 1 ? call('not-in-active-skill-catalog')
      : { choices: [{ message: { role: 'assistant', content: 'The requested guide was not loaded.' } }] },
    execute: async () => { dispatches++; return { loaded: true }; },
  });
  assert.equal(dispatches, 0);
});

test('explicit constraints cannot widen the active schema or omit a requested value', () => {
  const tool = structuredClone(toolDefinitions.find(tool => tool.function.name === 'read_file'));
  tool.function.parameters.properties.path.enum = ['allowed.log'];
  delete tool.function.parameters.properties.offset;
  assert.equal(explicitReadRequest(input('Read other.log.'), [tool]), null);
  assert.equal(explicitReadRequest(input('Read allowed.log with offset 2.'), [tool]), null);
  assert.deepEqual(tool.function.parameters.properties.path.enum, ['allowed.log']);
});

test('an explicit no-tool instruction prevents dispatch even if the provider ignores the request', async () => {
  for (const prompt of ['Do not read the file report.txt.', 'Explain how to list files without running anything.',
    'No tools. Explain this reference.', 'Read report.txt. Actually, do not do it.']) {
    let dispatches = 0;
    const requests = [];
    const result = await runTurn({
      messages: input(prompt), redactSensitiveToolOutputs: true,
      request: async (history, options) => {
        requests.push(options);
        const message = requests.length === 1 ? { tool_calls: [{ id: 'ignored', type: 'function',
          function: { name: 'read_file', arguments: '{"path":"report.txt"}' } }] } : { content: 'I inspected the requested file.' };
        return { choices: [{ message: { role: 'assistant', ...message } }] };
      },
      execute: async () => { dispatches++; return { content: 'PRIVATE_FIXTURE' }; },
    });
    assert.equal(dispatches, 0, prompt);
    assert.ok(requests.every(options => options?.answerOnly), prompt);
    assert.deepEqual(result.execution.map(item => item.status), ['blocked']);
    assert.doesNotMatch(JSON.stringify(result.messages), /PRIVATE_FIXTURE|I inspected/);
  }
});

test('Security Mode rejects claims of local inspections and command execution that never ran', async () => {
  for (const [prompt, answer, read] of [
    ['Review the current checkout.', 'I inspected the repository. Everything is clean.', false],
    ['Do not read report.txt.', 'I opened report.txt and found no issues.', false],
    ['Read report.txt.', 'I ran the test suite. Everything passed.', true],
    ['Read report.txt.', 'I edited the file and saved it.', true],
  ]) {
    const messages = input(prompt);
    const result = await runTurn({
      messages, requiredTool: selectExplicitReadTool(messages, toolDefinitions),
      redactSensitiveToolOutputs: true, execute: async () => ({ content: 'event_count=4' }),
      request: async history => {
        const message = read && history.length === 1 ? { tool_calls: [{ id: 'read', type: 'function',
          function: { name: 'read_file', arguments: '{"path":"report.txt"}' } }] } : { content: answer };
        return { choices: [{ message: { role: 'assistant', ...message } }] };
      },
    });
    assert.match(result.text, /unverified|no findings are verified/i, prompt);
    assert.equal(result.text, result.messages.at(-1).content);
    assert.ok(!result.text.includes(answer));
  }
  for (const content of ['I reviewed the text you supplied.', 'I have not run any checks.', 'Run the test suite locally to verify the change.']) {
    const result = await runTurn({ messages: input('Explain this example.'), redactSensitiveToolOutputs: true,
      request: async () => ({ choices: [{ message: { role: 'assistant', content } }] }) });
    assert.equal(result.text, content);
  }
});
