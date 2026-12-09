import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approveTuiToolCall, requiresTuiToolApproval } from '../cli/tui-approvals.js';
import { isActiveToolDispatch } from '../cli/langgraph-agent.js';

const sessionId = 'char-ada';
const requestId = '123e4567-e89b-42d3-a456-426614174000';
const context = { sessionId, requestId, toolCallId: 'call-1' };

test('legacy TUI defaults unknown and mutating tools to per-call approval', () => {
  assert.equal(requiresTuiToolApproval('unknown_legacy_tool'), true);
  assert.equal(requiresTuiToolApproval('write_file'), true);
  assert.equal(requiresTuiToolApproval('list_files'), false);
});

test('legacy TUI executes an approved call only after an affirmative prompt', async () => {
  let prompt = '';
  const approved = await approveTuiToolCall({
    toolName: 'unknown_legacy_tool',
    args: { path: 'src/file.js' },
    context,
    sessionId,
    ask: async (message) => {
      prompt = message;
      return 'yes';
    },
  });

  assert.equal(approved, true);
  assert.match(prompt, /request 123e4567-e89b-42d3-a456-426614174000/);
  assert.match(prompt, /call call-1/);
});

test('legacy TUI rejects declined, absent, malformed, and cross-session approvals', async () => {
  let promptCount = 0;
  const ask = async () => {
    promptCount += 1;
    return 'no';
  };
  const base = {
    toolName: 'unknown_legacy_tool',
    args: {},
    context,
    sessionId,
    ask,
  };

  assert.equal(await approveTuiToolCall(base), false);
  assert.equal(await approveTuiToolCall({ ...base, context: undefined }), false);
  assert.equal(await approveTuiToolCall({
    ...base,
    context: { ...context, requestId: 'not-a-request-id' },
  }), false);
  assert.equal(await approveTuiToolCall({
    ...base,
    context: { ...context, sessionId: 'char-turing' },
  }), false);
  assert.equal(await approveTuiToolCall({ ...base, args: [] }), false);
  assert.equal(promptCount, 1);
});

test('LangGraph dispatch context is scoped to the active request and session', () => {
  const activeRequests = new Set([requestId]);

  assert.equal(isActiveToolDispatch(context, sessionId, activeRequests), true);
  assert.equal(isActiveToolDispatch(undefined, sessionId, activeRequests), false);
  assert.equal(isActiveToolDispatch(context, 'char-turing', activeRequests), false);
  assert.equal(isActiveToolDispatch({ ...context, requestId: '123e4567-e89b-42d3-a456-426614174001' }, sessionId, activeRequests), false);
  assert.equal(isActiveToolDispatch({ ...context, toolCallId: '' }, sessionId, activeRequests), false);
});
