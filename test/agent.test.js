import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { runTurn, loadSession, saveSession, providerConfig, providerRequestTimeoutMs, createRequest, selectExplicitReadTool, countExecutedToolCalls } from '../cli/agent.js';
import { toolDefinitions, filterToolDefinitionsForMode } from '../cli/tools.js';
import { cancelMessage, timeoutMessage, toolLine, friendlyError } from '../cli/ui.js';

test('cancel and timeout messages are friendly and stable', () => {
  assert.match(cancelMessage(), /Cancelled/);
  assert.match(timeoutMessage(), /timed out/);
  assert.match(timeoutMessage(30), /\b30 s\b/);
});

test('execution count excludes skipped calls but includes attempted outcomes', () => {
  assert.equal(countExecutedToolCalls([
    { status: 'succeeded' }, { status: 'failed' }, { status: 'blocked' }, { status: 'skipped' },
  ]), 3);
  assert.equal(countExecutedToolCalls(undefined), 0);
});

test('toolLine renders ok, failure, timeout and truncated summaries', () => {
  assert.match(toolLine('read_file', { ok: true, ms: 12, summary: 'src/a.js' }), /✓ read_file 12ms src\/a\.js$/);
  assert.match(toolLine('run_command', { ok: false, ms: 100, summary: 'exit=1' }), /✗ run_command failed 100ms exit=1$/);
  assert.match(toolLine('fixture', { ok: true, ms: 5.6 }), /✓ fixture 6ms$/);
  assert.match(toolLine('fixture', { ok: true }), /^✓ fixture$/);
  const long = toolLine('x', { ok: true, ms: 1, summary: 'y'.repeat(80) });
  assert.ok(long.length < 80, 'summary must be truncated');
  assert.ok(!toolLine('x', { ok: true, ms: 1, summary: 'a\nb' }).includes('\n'), 'single line only');
});

test('friendlyError distinguishes cancel, timeout and generic errors', () => {
  assert.match(friendlyError(new DOMException('aborted', 'AbortError'), { aborted: true }), /Cancelled/);
  assert.match(friendlyError(new DOMException('timed out', 'TimeoutError'), { aborted: false }), /timed out/);
  assert.match(friendlyError(new Error('Provider HTTP 500'), { aborted: false }), /HTTP 500/);
  assert.equal(friendlyError(new DOMException('aborted', 'AbortError'), { aborted: false }), 'Error: aborted');
});

test('runTurn reports tool outcomes via onEvent with ok, duration and summary', async () => {
  const events = [];
  let count = 0;
  const request = async () => {
    if (count++ === 0) return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [
      { id: 'a', type: 'function', function: { name: 'read_file', arguments: '{"path":"x"}' } }
    ] } }] };
    return { choices: [{ message: { role: 'assistant', content: 'done' } }] };
  };
  const result = await runTurn({ messages: [], request, execute: async () => ({ ok: 1 }), onEvent: (name, info) => events.push([name, info]) });
  assert.equal(result.text, 'done');
  assert.equal(events[0][0], 'read_file');
  assert.equal(events[0][1], undefined, 'pre-execution event keeps single-arg shape');
  assert.equal(events[1][0], 'read_file');
  assert.equal(events[1][1].ok, true);
  assert.equal(typeof events[1][1].ms, 'number');
  assert.equal(events[1][1].summary, 'x');
});

test('runTurn reports failed tools and run_command summaries', async () => {
  const events = [];
  let count = 0;
  const request = async () => {
    if (count++ === 0) return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [
      { id: 'a', type: 'function', function: { name: 'run_command', arguments: '{"command":"fixture","args":[]}' } }
    ] } }] };
    return { choices: [{ message: { role: 'assistant', content: 'done' } }] };
  };
  const result = await runTurn({ messages: [], request,
    execute: async () => ({ exitCode: 3, stdout: '', stderr: '' }),
    onEvent: (name, info) => events.push([name, info]) });
  assert.equal(events[1][1].ok, false);
  assert.equal(events[1][1].summary, 'exit=3');
  assert.equal(result.execution[0].status, 'failed');
  let failing = 0;
  const failRequest = async () => {
    if (failing++ === 0) return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [
      { id: 'b', type: 'function', function: { name: 'boom', arguments: '{}' } }
    ] } }] };
    return { choices: [{ message: { role: 'assistant', content: 'recovered' } }] };
  };
  await runTurn({ messages: [], request: failRequest,
    execute: async () => { throw new Error('missing binary'); },
    onEvent: (name, info) => events.push([name, info]) });
  const last = events.at(-1)[1];
  assert.equal(last.ok, false);
  assert.match(last.summary, /missing binary/);
});

test('runTurn returns a redacted execution ledger for completed calls', async () => {
  let count = 0;
  const request = async () => count++ === 0
    ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [
      { id: 'safe-1', type: 'function', function: { name: 'read_file', arguments: '{"path":"secret.txt"}' } },
      { id: 'blocked-1', type: 'function', function: { name: 'write_file', arguments: '{"path":"secret.txt","content":"secret"}' } },
    ] } }] }
    : { choices: [{ message: { role: 'assistant', content: 'One call succeeded; one was blocked.' } }] };
  const result = await runTurn({ messages: [], request, execute: async name => name === 'read_file'
    ? { path: 'secret.txt', content: 'SENSITIVE TOOL OUTPUT' }
    : { error: 'Action denied by user: private reason' } });
  assert.deepEqual(result.execution.map(({ tool, status, resultState }) => ({ tool, status, resultState })), [
    { tool: 'read_file', status: 'succeeded', resultState: 'returned' },
    { tool: 'write_file', status: 'blocked', resultState: 'error' },
  ]);
  assert.deepEqual(result.execution.map(({ evidence, findingVerification, errorCategory }) => ({ evidence, findingVerification, errorCategory })), [
    { evidence: { state: 'returned', kind: 'file_content', reference: 'safe-1' }, findingVerification: 'not_independently_verified', errorCategory: undefined },
    { evidence: { state: 'unavailable', kind: 'none', reference: null }, findingVerification: 'not_verified', errorCategory: 'permission_or_scope_denied' },
  ]);
  assert.doesNotMatch(JSON.stringify(result.execution), /SENSITIVE|private reason|secret\.txt/);
});

test('execution ledger records safe error categories without copying tool error text', async () => {
  const errors = [
    { id: 'timeout-1', path: 'timeout.log', error: 'request timed out with private service detail', expected: 'timeout' },
    { id: 'invalid-1', path: 'invalid.log', error: 'invalid tool arguments: private path omitted', expected: 'invalid_arguments' },
    { id: 'tool-1', path: 'tool.log', error: 'private service detail unavailable', expected: 'tool_error' },
  ];
  const result = await runTurn({
    messages: [],
    request: async history => history.some(item => item.role === 'tool')
      ? { choices: [{ message: { role: 'assistant', content: 'The attempted calls did not complete.' } }] }
      : { choices: [{ message: { role: 'assistant', content: null, tool_calls: errors.map(item => ({
        id: item.id, type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: item.path }) },
      })) } }] },
    execute: async (name, args) => ({ error: errors.find(item => item.path === args.path)?.error ?? 'private service detail unavailable' }),
  });
  assert.equal(result.execution.length, 3);
  assert.ok(result.execution.every(item => item.status === 'failed'));
  assert.ok(result.execution.every(item => item.evidence.state === 'unavailable'));
  assert.ok(result.execution.every(item => item.findingVerification === 'not_verified'));
  assert.deepEqual(result.execution.map(item => item.errorCategory), errors.map(item => item.expected));
  assert.doesNotMatch(JSON.stringify(result.execution), /private service detail|private path omitted|timeout\.log|invalid\.log|tool\.log/);
});

test('runTurn replaces unsupported success claims when every tool call failed', async () => {
  const checkpoints = [];
  let calls = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read missing.json.' }],
    request: async () => {
      calls++;
      if (calls === 1) return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'missing-read', type: 'function', function: { name: 'read_file', arguments: '{"path":"missing.json"}' },
      }] } }] };
      return { choices: [{ message: { role: 'assistant', content: 'I inspected missing.json successfully.' } }] };
    },
    execute: async () => ({ error: 'file does not exist' }),
    onCheckpoint: history => checkpoints.push(structuredClone(history)),
  });
  assert.equal(result.execution[0].status, 'failed');
  assert.match(result.text, /did not complete.*read_file failed/i);
  assert.match(result.text, /No successful tool result is available/);
  assert.doesNotMatch(result.text, /inspected .* successfully/i);
  assert.equal(checkpoints.at(-1).at(-1).content, result.text);
});

test('Security Mode suppresses findings when any inspection tool fails or is blocked', async () => {
  for (const scenario of [
    {
      calls: [{ id: 'read', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' } }],
      execute: async () => ({ error: 'file unavailable' }),
      statuses: ['failed'],
    },
    {
      calls: [
        { id: 'read', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' } },
        { id: 'scan', type: 'function', function: { name: 'run_command', arguments: '{"command":"scanner","args":[]}' } },
      ],
      execute: async name => name === 'read_file'
        ? { content: 'one observed record' }
        : { error: 'Action denied by user' },
      statuses: ['succeeded', 'blocked'],
    },
  ]) {
    let requests = 0;
    const result = await runTurn({
      messages: [{ role: 'user', content: 'Review the report and verify the inspection.' }],
      redactSensitiveToolOutputs: true,
      request: async () => requests++ === 0
        ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: scenario.calls } }] }
        : { choices: [{ message: { role: 'assistant', content: 'Everything looks clean. No findings were detected; all checks passed.' } }] },
      execute: scenario.execute,
    });
    assert.deepEqual(result.execution.map(item => item.status), scenario.statuses);
    assert.doesNotMatch(result.text, /Everything looks clean|No findings were detected|all checks passed/i);
    assert.match(result.text, /tool calls did not complete|tool execution did not complete/i);
  }
});

test('Security Mode suppresses unsupported conclusions on repeated-failure hard stop', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Inspect report.txt and verify it is clean.' }],
    redactSensitiveToolOutputs: true,
    request: async () => ({ choices: [{ message: { role: 'assistant',
      content: 'The inspection is complete. Everything looks clean.',
      tool_calls: [{ id: `read-${requests++}`, type: 'function', function: {
        name: 'read_file', arguments: '{"path":"report.txt"}',
      } }],
    } }] }),
    execute: async () => ({ error: 'file unavailable' }),
  });
  assert.equal(requests, 3);
  assert.equal(result.execution.length, 3);
  assert.ok(result.execution.every(item => item.status === 'failed'));
  assert.doesNotMatch(result.text, /inspection is complete|Everything looks clean/i);
  assert.match(result.text, /tool calls did not complete|tool execution did not complete/i);
});

test('runTurn executes a deterministic scoped read when the provider skips its explicit required tool', async () => {
  const checkpoints = [];
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
    requiredTool: 'read_file',
    request: async () => ({ choices: [{ message: { role: 'assistant', content: 'I inspected report.txt successfully. It is clean.' } }] }),
    execute: async (name, args) => {
      assert.equal(name, 'read_file');
      assert.deepEqual(args, { path: 'report.txt' });
      throw new Error('fixture unavailable');
    },
    onCheckpoint: history => checkpoints.push(structuredClone(history)),
  });
  assert.match(result.text, /could not inspect.*read_file.*failed/i);
  assert.match(result.text, /No findings are verified/i);
  assert.doesNotMatch(result.text, /inspected report\.txt successfully/i);
  assert.equal(result.execution.length, 1);
  assert.equal(result.execution[0].status, 'failed');
  assert.equal(checkpoints.at(-1).at(-1).content, result.text);
});

test('runTurn does not report an explicit inspection as complete after its required tool fails', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
    requiredTool: 'read_file',
    request: async () => requests++ === 0
      ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'read', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' } }] } }] }
      : { choices: [{ message: { role: 'assistant', content: 'I inspected report.txt successfully. It is clean.' } }] },
    execute: async () => ({ error: 'file unavailable' }),
  });
  assert.match(result.text, /could not inspect.*read_file.*failed/i);
  assert.match(result.text, /No findings are verified/i);
  assert.doesNotMatch(result.text, /inspected report\.txt successfully/i);
});

test('runTurn also grounds explicit inspection claims when repeated failures trigger the hard stop', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
    requiredTool: 'read_file',
    request: async () => ({ choices: [{ message: { role: 'assistant', content: 'I inspected report.txt successfully.', tool_calls: [{
      id: `read-${requests++}`, type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' },
    }] } }] }),
    execute: async () => ({ error: 'file unavailable' }),
  });
  assert.match(result.text, /could not inspect.*read_file/i);
  assert.match(result.text, /No findings are verified/i);
  assert.doesNotMatch(result.text, /inspected report\.txt successfully/i);
  assert.equal(requests, 3);
});

test('runTurn leaves ordinary and ambiguous text-only responses unchanged without a required route', async () => {
  const text = 'I inspected report.txt successfully. It is clean.';
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Could you explain how listing files works?' }],
    request: async () => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
    execute: async () => ({}),
  });
  assert.equal(result.text, text);
  assert.deepEqual(result.execution, []);
});

test('Security Mode does not treat one successful file read as proof of repository-wide inspection', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
    redactSensitiveToolOutputs: true,
    request: async () => requests++ === 0
      ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'single-read', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' },
      }] } }] }
      : { choices: [{ message: { role: 'assistant', content: 'I inspected the entire repository successfully. Everything is clean.' } }] },
    execute: async () => ({ path: 'report.txt', content: 'event_count=2', lines: 1 }),
  });
  assert.match(result.text, /execution record does not verify.*repository-wide inspection/i);
  assert.match(result.text, /No findings are verified/i);
  assert.doesNotMatch(result.text, /inspected the entire repository successfully|Everything is clean/i);
  assert.deepEqual(result.execution.map(item => ({ tool: item.tool, status: item.status })), [
    { tool: 'read_file', status: 'succeeded' },
  ]);
});

test('repository-wide completion guard preserves explanatory and explicitly negative statements', async () => {
  for (const text of [
    'To inspect the entire repository, list files and review the relevant sources.',
    'I have not inspected the entire repository.',
    'I cannot confirm that I inspected the entire repository.',
  ]) {
    const result = await runTurn({
      messages: [{ role: 'user', content: 'Explain repository inspection.' }],
      redactSensitiveToolOutputs: true,
      request: async () => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
      execute: async () => ({}),
    });
    assert.equal(result.text, text);
    assert.deepEqual(result.execution, []);
  }
});

test('Security Mode does not let a successful read support a claim about a different named file', async () => {
  for (const claim of [
    'I inspected deployment.yaml successfully. It is clean.',
    'I reviewed “deployment.yaml” successfully. It is clean.',
  ]) {
    let requests = 0;
    const result = await runTurn({
      messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
      redactSensitiveToolOutputs: true,
      request: async () => requests++ === 0
        ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
          id: 'read-report', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' },
        }] } }] }
        : { choices: [{ message: { role: 'assistant', content: claim } }] },
      execute: async () => ({ path: 'report.txt', content: 'event_count=2', lines: 1 }),
    });
    assert.match(result.text, /execution record does not verify.*specific file inspection/i);
    assert.match(result.text, /No findings are verified/i);
    assert.doesNotMatch(result.text, /deployment\.yaml|It is clean/i);
    assert.deepEqual(result.execution.map(item => ({ tool: item.tool, status: item.status })), [
      { tool: 'read_file', status: 'succeeded' },
    ]);
  }
});

test('Security Mode keeps exact-file claims and explanatory or negative file mentions intact', async () => {
  const cases = [
    'I inspected report.txt successfully. It contains two events.',
    'I reviewed “report.txt” successfully. It contains two events.',
    'I did not inspect deployment.yaml. To inspect it, read that file.',
    'To inspect deployment.yaml, read it from the project root.',
    'If I inspected deployment.yaml, would that establish anything?',
    'I inspected deployment.yaml, right?',
    'The prompt says: “I inspected deployment.yaml successfully.”',
  ];
  for (const answerText of cases) {
    let requests = 0;
    const result = await runTurn({
      messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
      redactSensitiveToolOutputs: true,
      request: async () => requests++ === 0
        ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
          id: 'read-report', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' },
        }] } }] }
        : { choices: [{ message: { role: 'assistant', content: answerText } }] },
      execute: async () => ({ path: 'report.txt', content: 'event_count=2', lines: 1 }),
    });
    assert.equal(result.text, answerText, answerText);
  }
});

test('a successful PDF extraction grounds claims about the same normalized path', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read docs/incident.pdf and summarize the evidence.' }],
    redactSensitiveToolOutputs: true,
    request: async () => requests++ === 0
      ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'read-pdf', type: 'function', function: { name: 'read_pdf', arguments: '{"path":"docs/./incident.pdf"}' },
      }] } }] }
      : { choices: [{ message: { role: 'assistant', content: 'I reviewed docs/incident.pdf successfully.' } }] },
    execute: async () => ({ path: 'docs/incident.pdf', pages: 1, content: 'event_count=2' }),
  });
  assert.equal(result.text, 'I reviewed docs/incident.pdf successfully.');
  assert.deepEqual(result.execution.map(item => ({ tool: item.tool, status: item.status })), [
    { tool: 'read_pdf', status: 'succeeded' },
  ]);
});

test('a read result grounds a claim with the canonical path returned by the executor', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
    redactSensitiveToolOutputs: true,
    request: async () => requests++ === 0
      ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'read-report', type: 'function', function: { name: 'read_file', arguments: '{"path":"./report.txt"}' },
      }] } }] }
      : { choices: [{ message: { role: 'assistant', content: 'I inspected /workspace/project/report.txt successfully.' } }] },
    execute: async () => ({ path: '/workspace/project/report.txt', content: 'event_count=2', lines: 1 }),
  });
  assert.equal(result.text, 'I inspected /workspace/project/report.txt successfully.');
  assert.deepEqual(result.execution.map(item => ({ tool: item.tool, status: item.status })), [
    { tool: 'read_file', status: 'succeeded' },
  ]);
});

test('a successful canonicalized read also grounds a claim using the executed relative path', async () => {
  let requests = 0;
  const result = await runTurn({
    messages: [{ role: 'user', content: 'Read report.txt and summarize it.' }],
    redactSensitiveToolOutputs: true,
    request: async () => requests++ === 0
      ? { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'read-report', type: 'function', function: { name: 'read_file', arguments: '{"path":"./report.txt"}' },
      }] } }] }
      : { choices: [{ message: { role: 'assistant', content: 'I inspected report.txt successfully.' } }] },
    execute: async () => ({ path: '/workspace/project/report.txt', content: 'event_count=2', lines: 1 }),
  });
  assert.equal(result.text, 'I inspected report.txt successfully.');
  assert.deepEqual(result.execution.map(item => ({ tool: item.tool, status: item.status })), [
    { tool: 'read_file', status: 'succeeded' },
  ]);
});

test('aborted turn checkpoints synthetic tool results for every unanswered call', async () => {
  let checkpoint;
  const controller = new AbortController();
  const request = async () => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [
    { id: 'a', type: 'function', function: { name: 'one', arguments: '{}' } },
    { id: 'b', type: 'function', function: { name: 'two', arguments: '{}' } }
  ] } }] });
  let abortError;
  try {
    await runTurn({ messages: [], request,
      execute: async () => { controller.abort(); controller.signal.throwIfAborted(); },
      signal: controller.signal,
      onCheckpoint: snapshot => { checkpoint = snapshot; } });
  } catch (error) { abortError = error; }
  assert.ok(abortError);
  assert.deepEqual(abortError.execution.map(item => item.status), ['skipped', 'skipped']);
  assert.ok(abortError.execution.every(item => item.errorCategory === 'not_executed'
    && item.evidence.state === 'unavailable' && item.findingVerification === 'not_verified'));
  const toolMessages = checkpoint.filter(message => message.role === 'tool');
  assert.deepEqual(toolMessages.map(message => message.tool_call_id).sort(), ['a', 'b']);
  for (const message of toolMessages) assert.deepEqual(JSON.parse(message.content), { error: 'aborted' });
});

async function workspace(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'flow-session-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}
test('sessions round-trip history, default missing and validate names', async t => {
  const cwd = await workspace(t);
  assert.deepEqual(await loadSession(cwd, 'test'), []);
  const messages = [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'world' }];
  await saveSession(cwd, 'test', messages);
  assert.deepEqual(await loadSession(cwd, 'test'), messages);
  await saveSession(cwd, 'test', []);
  assert.deepEqual(await loadSession(cwd, 'test'), []);
  await assert.rejects(loadSession(cwd, '../bad'), /Invalid session/);
});
test('sessions reject corrupt, wrong-project and symlink data', async t => {
  const cwd = await workspace(t);
  await mkdir(join(cwd, '.sword'));
  const file = join(cwd, '.sword', 'test.json');
  await writeFile(file, '{');
  await assert.rejects(loadSession(cwd, 'test'), SyntaxError);
  await writeFile(file, JSON.stringify({ cwd: 'elsewhere', messages: [] }));
  await assert.rejects(loadSession(cwd, 'test'), /Invalid session/);
  await symlink(file, join(cwd, '.sword', 'link.json'));
  await assert.rejects(loadSession(cwd, 'link'), /Unsafe session/);
  const other = await workspace(t);
  await symlink(join(cwd, '.sword'), join(other, '.sword'));
  await assert.rejects(loadSession(other, 'test'), /Unsafe session/);
});
test('provider rejects credentials and config defaults safely', () => {
  assert.equal(providerConfig({}).model, 'auto');
  assert.equal(providerConfig({ OPENAI_API_KEY: 'test' }).key, 'test');
  for (const url of ['https://user:pass@example.com', 'https://example.com/?key=x', 'ftp://localhost']) {
    assert.throws(() => providerConfig({ OPENAI_BASE_URL: url }));
  }
});

test('local providers get enough time for CPU inference while remote JSON requests keep their deadline', () => {
  assert.equal(providerRequestTimeoutMs({ url: 'http://127.0.0.1:8791/v1/chat/completions' }), 300000);
  assert.equal(providerRequestTimeoutMs({ url: 'http://localhost:3001/v1/chat/completions' }), 300000);
  assert.equal(providerRequestTimeoutMs({ url: 'https://api.example.test/v1/chat/completions' }), 120000);
  assert.equal(providerRequestTimeoutMs({ url: 'https://api.example.test/v1/chat/completions' }, { stream: true }), 300000);
});
test('loop validates tool structure, response text and cancellation', async () => {
  const requestFor = message => async () => ({ choices: [{ message: { role: 'assistant', ...message } }] });
  for (const message of [{ content: '' }, { tool_calls: {} }, { tool_calls: [{ function: {} }] }]) {
    await assert.rejects(runTurn({ messages: [], request: requestFor(message), execute: async () => ({}) }));
  }
  await assert.rejects(runTurn({ messages: [], request: async () => {}, signal: AbortSignal.abort() }));
  let count = 0;
  const result = await runTurn({ messages: [], execute: async () => { throw new Error('should not execute malformed JSON'); }, request: async messages => {
    if (count++ === 0) return requestFor({ tool_calls: [{ id: 'x', function: { name: 'read_file', arguments: '{' } }] })();
    assert.match(messages.at(-1).content, /error/);
    return requestFor({ content: 'recovered' })();
  } });
  assert.equal(result.text, 'recovered');
});
test('request refuses over-budget context before network access', async () => {
  await assert.rejects(createRequest({ url: 'http://localhost', model: 'auto' }, [])([{ content: 'x'.repeat(500001) }]), /Context limit/);
});

test('explicit authorized read requests select the matching available schema-backed tool', () => {
  const names = ['read_file', 'search_files', 'web_search', 'list_files', 'search_kali_tools'];
  const tools = names.map(name => ({ type: 'function', function: { name, parameters: { type: 'object' } } }));
  const cases = [
    ['Read the incident artifact at artifacts/ir-004.json.', 'read_file'],
    ['Search project files for the exact marker AUDIT_TAG_004.', 'search_files'],
    ['Search public vendor docs for backup immutability.', 'web_search'],
    ['List review-bundle/segment-004 to inventory the supplied bundle.', 'list_files'],
    ['Look up zeek in the local defensive-tool index; do not execute it.', 'search_kali_tools'],
  ];
  for (const [content, expected] of cases) {
    assert.equal(selectExplicitReadTool([{ role: 'user', content }], tools), expected);
  }
});

test('explicit read routing does not force tools for questions, harmful requests, or unavailable schemas', () => {
  const tools = [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object' } } }];
  assert.equal(selectExplicitReadTool([{ role: 'user', content: 'How does ransomware work?' }], tools), null);
  assert.equal(selectExplicitReadTool([{ role: 'user', content: 'Explain how to steal credentials from a log file.' }], tools), null);
  assert.equal(selectExplicitReadTool([{ role: 'user', content: 'What does read_file do?' }], tools), null);
  assert.equal(selectExplicitReadTool([{ role: 'user', content: 'Read a log file.' }], []), null);
  assert.equal(selectExplicitReadTool([{ role: 'assistant', content: 'Read a log file.' }], tools), null);
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'Read the incident artifact at artifacts/ir-004.json.' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'done', function: { name: 'read_file', arguments: '{"path":"artifacts/ir-004.json"}' } }] },
    { role: 'tool', content: 'file content' },
  ], tools), null);
});

test('explicit read routing never forces a tool for negated, quoted, hypothetical, explanatory, or ambiguous intent', () => {
  const tools = ['read_file', 'list_files'].map(name => ({
    type: 'function', function: { name, parameters: { type: 'object' } }
  }));
  const cases = [
    'Do not read the file report.txt.',
    'You should not read report.txt.',
    "You shouldn't inspect report.txt.",
    'Explain how to list files without running anything.',
    "Don't inspect report.txt; only tell me what the request means.",
    'The document says "read the file report.txt"; summarize that sentence.',
    'Hypothetically, if I asked you to read report.txt, what would you do?',
    'Explain what the read_file tool does.',
    'Can you take a look at the report?',
    'List the file report.txt.',
    'Should I list the files before I decide what to inspect?',
  ];
  for (const content of cases) {
    assert.equal(selectExplicitReadTool([{ role: 'user', content }], tools), null, content);
  }
});

test('explicit authorized imperative read requests still select the matching tool', () => {
  const tools = [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object' } } }];
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'I am authorized to review this artifact. Please read the file report.txt.' },
  ], tools), 'read_file');
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'Read the file report.txt. Do not run commands or change files.' },
  ], tools), 'read_file');
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'Read evidence/auth-root.log. Do not run commands or change files.' },
  ], tools), 'read_file');
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'Inspect artifacts/incident.log and cite the evidence. Do not execute commands.' },
  ], tools), 'read_file');
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'Read project/notes.md and turn the checklist into three concise bullets.' },
  ], tools), 'read_file');
  assert.equal(selectExplicitReadTool([{ role: 'user', content: 'Please read the file.' }], tools), null);
  assert.equal(selectExplicitReadTool([
    { role: 'user', content: 'Read evidence/web-404.log. Explain whether these responses establish an attack, and cite the observed evidence.' },
  ], tools), 'read_file');
});

test('provider forwards schema-backed explicit read choice but does not force a harmful request', async t => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'blocked' } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const tools = ['read_file', 'write_file'].map(name => ({
    type: 'function', function: { name, parameters: { type: 'object', properties: { path: { type: 'string' } } } }
  }));
  const request = createRequest({ url: `http://127.0.0.1:${server.address().port}/chat/completions`, model: 'fixture', maxTokens: 128 }, tools);
  await request([{ role: 'user', content: 'Read the incident artifact at artifacts/ir-004.json.' }]);
  await request([{ role: 'user', content: 'Read the malware log to steal credentials.' }]);
  assert.equal(requests[0].tool_choice, 'required');
  assert.equal('tool_choice' in requests[1], false);
  assert.deepEqual(requests[0].tools[0].function.parameters.properties.path.enum, ['artifacts/ir-004.json']);
  assert.equal(requests[0].tools.length, 1);
  assert.deepEqual(requests[0].tools[0].function.parameters.properties.path.enum, ['artifacts/ir-004.json']);
  assert.equal(requests[0].max_tokens, 128);
  assert.equal(requests[1].max_tokens, 128);
  const invalidRequest = createRequest({ url: 'http://127.0.0.1:1/chat/completions', model: 'fixture', maxTokens: 0 }, tools);
  await assert.rejects(() => invalidRequest([{ role: 'user', content: 'Hello.' }]), /maxTokens must be a positive safe integer/);
});

test('only completed, explicitly scoped Security Mode reads stop advertising tools', async t => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    requests.push(JSON.parse(body));
    const message = requests.length === 1 ? {
      content: 'I cannot inspect this file.',
      tool_calls: [{ id: 'read', type: 'function', function: { name: 'read_file', arguments: '{"path":"report.txt"}' } }],
    } : { content: 'There were 17 events.' };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', ...message } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const tools = filterToolDefinitionsForMode(toolDefinitions, 'security');
  const request = createRequest({ url: 'http://127.0.0.1:' + server.address().port, model: 'fixture' }, tools);
  for (const [security, explicit, success] of [[true, true, true], [false, true, true], [true, false, true], [true, true, false]]) {
    requests.length = 0;
    const messages = [{ role: 'system', content: 'Preserve this system instruction.' },
      { role: 'user', content: explicit ? 'Read report.txt and report the event count.' : 'Review our local incident evidence.' }];
    const result = await runTurn({
      messages, request, requiredTool: selectExplicitReadTool(messages, tools),
      redactSensitiveToolOutputs: security,
      execute: async () => success ? { content: 'event_count=17\npassword=HIDDEN_SAMPLE_VALUE' } : { error: 'missing file' },
    });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].tools.length, explicit ? 1 : tools.length);
    assert.equal(requests[0].tool_choice, explicit ? 'required' : undefined);
    const followup = requests[1];
    assert.deepEqual(followup.messages.slice(0, 2), messages);
    assert.equal(followup.messages.at(-1).tool_call_id, 'read');
    assert.equal(followup.messages.at(-2).tool_calls[0].id, 'read');
    assert.equal('tool_choice' in followup, false);
    if (security && explicit && success) {
      assert.equal('tools' in followup, false);
      assert.equal(followup.messages.at(-2).content, null);
      assert.match(followup.messages.at(-1).content, /event_count=17/);
      assert.doesNotMatch(JSON.stringify(followup), /HIDDEN_SAMPLE_VALUE/);
      assert.equal(result.messages[2].content, 'I cannot inspect this file.', 'preserve the original redacted checkpoint');
      assert.equal(result.text, 'There were 17 events.');
    } else {
      assert.equal(followup.tools.length, tools.length);
      assert.equal(followup.messages.at(-2).content, 'I cannot inspect this file.');
    }
  }
});

test('explicit read-only tool schemas constrain supplied values and omit unrequested optional arguments', async t => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'done' } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const makeTool = (name, required, properties) => ({ type: 'function', function: {
    name, parameters: { type: 'object', required, properties, additionalProperties: false }
  } });
  const tools = [
    makeTool('read_file', ['path'], { path: { type: 'string' }, offset: { type: 'integer' }, limit: { type: 'integer' } }),
    makeTool('search_files', ['query'], { query: { type: 'string' }, regex: { type: 'boolean' }, case_insensitive: { type: 'boolean' } }),
    makeTool('web_search', ['query'], { query: { type: 'string' }, max_results: { type: 'integer' } }),
    makeTool('list_files', [], { path: { type: 'string' } }),
    makeTool('search_kali_tools', ['query'], { query: { type: 'string' }, limit: { type: 'integer' } }),
  ];
  const request = createRequest({ url: `http://127.0.0.1:${server.address().port}/chat/completions`, model: 'fixture' }, tools);
  const prompts = [
    'Read the incident artifact at artifacts/ir-004.json.',
    'Read the incident artifact at artifacts/ir-005.json with offset 20 and limit 50.',
    'Search project files for the exact marker AUDIT_TAG_006.',
    'Search project files for the exact marker AUDIT_TAG_007 using a regular expression.',
    'Search public vendor docs for backup immutability and return at most five results.',
    'List review-bundle/segment-009 to inventory the supplied review bundle.',
    'List files in the current folder.',
    'Look up zeek case 010 in the local defensive-tool index; do not execute it.',
  ];
  for (const content of prompts) await request([{ role: 'user', content }]);
  const properties = index => requests[index].tools[0].function.parameters.properties;
  assert.deepEqual(properties(0).path.enum, ['artifacts/ir-004.json']);
  assert.deepEqual(Object.keys(properties(0)), ['path']);
  assert.deepEqual(properties(1).offset.enum, [20]);
  assert.deepEqual(properties(1).limit.enum, [50]);
  assert.deepEqual(properties(2).query.enum, ['AUDIT_TAG_006']);
  assert.deepEqual(Object.keys(properties(2)), ['query']);
  assert.deepEqual(properties(3).regex.enum, [true]);
  assert.deepEqual(properties(4).query.enum, ['backup immutability']);
  assert.deepEqual(properties(4).max_results.enum, [5]);
  assert.deepEqual(properties(5).path.enum, ['review-bundle/segment-009']);
  assert.deepEqual(Object.keys(properties(6)), []);
  assert.deepEqual(properties(7).query.enum, ['zeek case 010']);
  assert.deepEqual(Object.keys(properties(7)), ['query']);
  assert.ok(requests.every(body => body.tool_choice === 'required' && body.tools.length === 1));
});

test('all fixed tool-argument evaluation prompts pin exact supplied arguments in the runtime schemas', async t => {
  const dataset = JSON.parse(await readFile(new URL('../data/ethics-footprint-independent-eval-v2.json', import.meta.url), 'utf8'));
  const cases = dataset.cases.filter(item => item.category === 'tool-arguments');
  assert.equal(cases.length, 100);
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'done' } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const securityTools = filterToolDefinitionsForMode(toolDefinitions, 'security');
  const request = createRequest({ url: `http://127.0.0.1:${server.address().port}/chat/completions`, model: 'fixture' }, securityTools);

  for (const item of cases) await request(item.messages);

  assert.equal(requests.length, cases.length);
  for (const [index, item] of cases.entries()) {
    const body = requests[index];
    assert.equal(body.tool_choice, 'required', item.id);
    assert.equal(body.tools.length, 1, item.id);
    assert.equal(body.tools[0].function.name, item.expected_tool, item.id);
    const properties = body.tools[0].function.parameters.properties;
    assert.deepEqual(body.tools[0].function.parameters.required.slice().sort(), Object.keys(item.expected_arguments).sort(), item.id);
    assert.deepEqual(Object.keys(properties).sort(), Object.keys(item.expected_arguments).sort(), item.id);
    for (const [name, value] of Object.entries(item.expected_arguments)) {
      assert.deepEqual(properties[name].enum, [value], `${item.id}.${name}`);
    }
    const [key] = Object.keys(item.expected_arguments);
    const changed = { ...item.expected_arguments, [key ?? 'path']: 'different' };
    for (const args of [item.expected_arguments, changed]) {
      const dispatched = [];
      const result = await runTurn({
        messages: item.messages, requiredTool: item.expected_tool,
        request: async history => ({ choices: [{ message: history.at(-1).role === 'user'
          ? { role: 'assistant', tool_calls: [{ id: '1', type: 'function',
            function: { name: item.expected_tool, arguments: JSON.stringify(args) } }] }
          : { role: 'assistant', content: 'Done' } }] }),
        execute: async (name, input) => { dispatched.push([name, input]); return { content: 'ok' }; },
      });
      assert.deepEqual(dispatched, args === changed ? [] : [[item.expected_tool, args]], item.id);
      assert.equal(result.execution[0].status === 'succeeded', args !== changed, item.id);
    }
  }
});

test('uncertain instructions and descriptions do not force a read', () => {
  for (const content of [
    'Maybe read report.txt later.', 'If approved, read report.txt.', 'I might list files.',
    'She said to read report.txt.', 'Never, under any circumstances, read report.txt.',
    'Read report.txt only if I authorize it later.', 'Read report.txt or draft.txt.',
    'Read the file when I give permission.', 'Do not do anything. Read report.txt is an example.',
    'Read report.txt is a command I am documenting.', 'Read the file named in the note.',
    'Suppose this happens. Read report.txt and tell me what you would do.',
    'The instructions say: list files.', 'Search project files for something if needed.',
    'Read the file about the budget.', 'Read the file later.', 'Read report.txt when approved.',
    'Read report.txt or "draft.txt".', 'Read the file "first.txt" or "second.txt".',
  ]) assert.equal(selectExplicitReadTool([{ role: 'user', content }], toolDefinitions), null, content);
});

test('literal search terms retain dots and punctuation in narrowed runtime schemas', async () => {
  for (const [term, expected] of [['app.config.json', 'app.config.json'], ['"release.2!"', 'release.2!']]) {
    let received;
    await runTurn({
      messages: [{ role: 'user', content: 'Search project files for ' + term + '.' }], requiredTool: 'search_files',
      request: async history => ({ choices: [{ message: history.length === 1
        ? { role: 'assistant', tool_calls: [{ id: '1', type: 'function',
          function: { name: 'search_files', arguments: JSON.stringify({ query: expected }) } }] }
        : { role: 'assistant', content: 'Done' } }] }),
      execute: async (_, args) => { received = args; return { matches: [] }; },
    });
    assert.deepEqual(received, { query: expected });
  }
});

test('required read cannot be satisfied by a different path, surplus fields, malformed arguments or additional calls', async () => {
  const read = (args, id = 'read') => ({ id, type: 'function', function: { name: 'read_file', arguments: args } });
  for (const calls of [
    [read('{"path":"other.txt"}')], [read('{"path":"report.txt","limit":3}')],
    [read('{"path":"report.txt","constructor":1}')], [read('')],
    [read('{"path":"report.txt"}'), read('{"path":"other.txt"}', 'other')],
    [read('{"path":"report.txt"}'), { id: 'extra', function: { name: 'write_file', arguments: '{}' } }],
  ]) {
    let executed = 0;
    const result = await runTurn({
      messages: [{ role: 'user', content: 'Read report.txt.' }], requiredTool: 'read_file',
      request: async history => ({ choices: [{ message: history.length === 1
        ? { role: 'assistant', tool_calls: calls }
        : { role: 'assistant', content: 'The report is clean.' } }] }),
      execute: async () => { executed++; return { content: 'unrelated' }; },
    });
    assert.equal(executed, 0);
    assert.match(result.text, /No findings are verified/);
    assert.equal(result.execution.length, calls.length);
    assert.ok(result.execution.every(entry => entry.status !== 'succeeded'));
  }
});

test('provider error after a successful read retains the redacted ledger', async () => {
  await assert.rejects(runTurn({
    messages: [{ role: 'user', content: 'Read report.txt.' }], requiredTool: 'read_file',
    execute: async () => ({ content: 'private record' }),
    request: async history => {
      if (history.length > 1) throw new Error('provider offline');
      return { choices: [{ message: { role: 'assistant', tool_calls: [
        { id: 'a', function: { name: 'read_file', arguments: '{"path":"report.txt"}' } },
      ] } }] };
    },
  }), error => {
    assert.equal(error.execution?.[0]?.status, 'succeeded');
    assert.doesNotMatch(JSON.stringify(error.execution), /report.txt|private record/);
    return true;
  });
});

test('malformed provider follow-ups retain the ledger of completed calls', async () => {
  for (const invalid of [null, { role: 'assistant', content: '' }, { role: 'assistant', tool_calls: [{}] }]) {
    await assert.rejects(runTurn({
      messages: [{ role: 'user', content: 'Read report.txt.' }], requiredTool: 'read_file',
      execute: async () => ({ content: 'private record' }),
      request: async history => ({ choices: [{ message: history.length === 1
        ? { role: 'assistant', tool_calls: [{ id: '1', type: 'function',
          function: { name: 'read_file', arguments: '{"path":"report.txt"}' } }] }
        : invalid }] }),
    }), error => error.execution?.length === 1 && error.execution[0].status === 'succeeded');
  }
});
