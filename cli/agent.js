import { readFile, writeFile, mkdir, rename, rm, lstat, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, normalize } from 'node:path';
import { elapsed, summarizeResult } from './ui.js';
import { isMcpToolName, isMcpMutating } from './mcp/dispatch.js';
import { prepareCalls, partitionCalls, runReadonly, runMutation, foldResults, toolResultOk, parseToolArguments } from './executor.js';
import { redactSensitiveToolResult, sanitizeUntrustedToolResult } from './secretRedaction.js';
import { toolDefinitions, validateToolArguments } from './tools.js';
import { explicitReadIntent, toolUseProhibited } from './explicitRead.js';

// Truncation + loop helpers moved to executor.js (single source). agent.js keeps
// only the request/turn orchestration; the fold there applies the same head+tail
// bound the executor uses.

export function providerConfig(env = process.env) {
  const base = new URL(env.OPENAI_BASE_URL || env.PROXY_HOST || 'http://localhost:3001/v1');
  if (base.username || base.password || base.search || base.hash) throw new Error('Provider URL must not contain credentials, query or fragment');
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) {
    throw new Error('Remote providers require HTTPS');
  }
  const root = base.href.replace(/\/+$/, '');
  return { url: `${root.endsWith('/v1') ? root : `${root}/v1`}/chat/completions`, key: env.OPENAI_API_KEY || '', model: env.OPENAI_MODEL || 'auto' };
}

// Ledger entries with `skipped` describe calls that never reached execution.
// Keep blocked and failed attempts visible to CLI accounting: they were attempted
// and have an outcome, even though they did not succeed.
export function countExecutedToolCalls(execution) {
  return Array.isArray(execution)
    ? execution.filter(item => item && item.status !== 'skipped').length
    : 0;
}

export function providerRequestTimeoutMs(config, { stream = false } = {}) {
  let isLoopback = false;
  try { isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.url).hostname); }
  catch { /* providerConfig validates URLs before this is called */ }
  // Small local models can spend several minutes pre-filling SwordCLI's tool
  // schemas on CPU. Keep the existing shorter ceiling for remote JSON calls.
  return isLoopback || stream ? 300000 : 120000;
}

// The active catalog can narrow an existing schema, including its enums.
// Confirm every explicit value against that catalog before constraining it.
function resolveRead(messages, tools) {
  const intent = explicitReadIntent(messages);
  if (!intent || !Array.isArray(tools)) return null;
  const { name, args } = intent;
  const tool = tools.find(entry => entry?.type === 'function'
    && entry.function?.name === name && entry.function.parameters?.type === 'object');
  if (!tool) return null;
  const schema = tool.function.parameters;
  if (name === 'load_skill' && args === null) {
    const property = schema.properties?.skill_name;
    if (property?.type !== 'string' || !Array.isArray(property.enum) || property.enum.length === 0
      || !schema.required?.includes('skill_name')) return null;
    const constrained = structuredClone(tool);
    constrained.function.parameters.properties = { skill_name: structuredClone(property) };
    constrained.function.parameters.required = ['skill_name'];
    constrained.function.parameters.additionalProperties = false;
    return { name, tool: constrained };
  }
  // A names-only catalog may be used for detection but cannot force a call.
  if (!schema.properties) return { name, tool: null };
  if (Object.keys(args).some(key => !Object.hasOwn(schema.properties, key))) return null;
  try { validateToolArguments(name, args, new Map([[name, schema]])); }
  catch { return null; }
  const constrained = structuredClone(tool);
  const parameters = constrained.function.parameters;
  for (const [key, property] of Object.entries(parameters.properties)) {
    if (Object.hasOwn(args, key)) property.enum = [args[key]];
    else delete parameters.properties[key];
  }
  parameters.required = Object.keys(parameters.properties);
  parameters.additionalProperties = false;
  return { name, tool: constrained };
}

export function selectExplicitReadTool(messages, tools) {
  return resolveRead(messages, tools)?.name ?? null;
}

function requiredReadSchema(requiredTool, messages, requiredToolSchema = null) {
  if (!requiredTool) return null;
  if (requiredTool === 'load_skill') {
    const property = requiredToolSchema?.properties?.skill_name;
    if (requiredToolSchema?.type !== 'object' || property?.type !== 'string'
      || !Array.isArray(property.enum) || property.enum.length === 0
      || !requiredToolSchema.required?.includes('skill_name')
      || requiredToolSchema.additionalProperties !== false) return null;
    return new Map([[requiredTool, requiredToolSchema]]);
  }
  const read = resolveRead(messages, toolDefinitions);
  if (!read?.tool || read.name !== requiredTool) return null;
  return new Map([[requiredTool, read.tool.function.parameters]]);
}

function exactReadArguments(requiredTool, schemas) {
  const schema = schemas?.get(requiredTool);
  if (!schema || schema.type !== 'object' || schema.additionalProperties !== false) return null;
  const args = {};
  for (const key of schema.required ?? []) {
    const property = schema.properties?.[key];
    if (!property || !Array.isArray(property.enum) || property.enum.length !== 1) return null;
    args[key] = property.enum[0];
  }
  try { validateToolArguments(requiredTool, args, new Map([[requiredTool, schema]])); }
  catch { return null; }
  return args;
}

// Keep the provider request and the paired evaluation on the same routing
// path. A singleton catalog works with llama.cpp's string tool_choice.
export function explicitReadRequest(messages, tools) {
  const read = resolveRead(messages, tools);
  return read?.tool ? { tools: [read.tool], tool_choice: 'required' } : null;
}

export function createRequest(config, tools, signal, onToken) {
  return async (messages, { answerOnly = false, retryTool = null } = {}) => {
    if (JSON.stringify(messages).length > 500000) throw new Error('Context limit reached; start a new session with /clear');
    const stream = typeof onToken === 'function';
    const timeout = providerRequestTimeoutMs(config, { stream });
    const body = { model: config.model, messages, stream };
    if (config.maxTokens !== undefined) {
      if (!Number.isSafeInteger(config.maxTokens) || config.maxTokens < 1) throw new Error('Provider maxTokens must be a positive safe integer');
      body.max_tokens = config.maxTokens;
    }
    if (!answerOnly && !toolUseProhibited(messages)) {
      if (retryTool?.name && retryTool?.parameters) {
        const source = tools.find(item => item?.function?.name === retryTool.name);
        if (source) Object.assign(body, { tools: [{ ...structuredClone(source), function: {
          ...structuredClone(source.function), parameters: structuredClone(retryTool.parameters)
        } }], tool_choice: 'required' });
        else Object.assign(body, explicitReadRequest(messages, tools) ?? { tools });
      } else Object.assign(body, explicitReadRequest(messages, tools) ?? { tools });
    }
    const response = await fetch(config.url, {
      method: 'POST', redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}),
        ...(stream ? { Accept: 'text/event-stream' } : {})
      },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout)
    });
    if (!response.ok) throw new Error(`Provider HTTP ${response.status}; check endpoint, model and credentials`);
    // Some endpoints ignore `stream`; keep the buffered path as the safe default.
    if (stream && (response.headers.get('content-type') || '').includes('text/event-stream')) {
      return readEventStream(response, onToken);
    }
    return readJsonBody(response);
  };
}

async function readJsonBody(response) {
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > 1000000) throw new Error('Provider response too large');
  }
  try { return JSON.parse(text + decoder.decode()); } catch { throw new Error('Invalid provider response'); }
}

export function stripThinking(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
}

/**
 * Assemble an OpenAI-compatible SSE stream into the same shape as a buffered
 * completion, invoking onToken for each content delta. Tool-call deltas arrive
 * fragmented, so they are accumulated by index and returned as whole calls.
 */
export async function readEventStream(response, onToken) {
  if (!response.body) throw new Error('Invalid provider response');
  const decoder = new TextDecoder();
  const calls = new Map();
  let buffer = '';
  let content = '';
  let done = false;
  let inThink = false;
  let thinkBuffer = '';

  const emitToken = text => {
    if (!text || typeof onToken !== 'function') return;
    if (inThink) {
      thinkBuffer += text;
      const closeIdx = thinkBuffer.indexOf('</think>');
      if (closeIdx !== -1) {
        inThink = false;
        const after = thinkBuffer.slice(closeIdx + 8);
        thinkBuffer = '';
        if (after) onToken(after);
      }
      return;
    }
    const openIdx = text.indexOf('<think>');
    if (openIdx !== -1) {
      const before = text.slice(0, openIdx);
      if (before) onToken(before);
      inThink = true;
      thinkBuffer = text.slice(openIdx);
      const closeIdx = thinkBuffer.indexOf('</think>');
      if (closeIdx !== -1) {
        inThink = false;
        const after = thinkBuffer.slice(closeIdx + 8);
        thinkBuffer = '';
        if (after) onToken(after);
      }
      return;
    }
    onToken(text);
  };

  const consume = payload => {
    if (payload === '[DONE]') { done = true; return; }
    let data;
    try { data = JSON.parse(payload); } catch { return; }
    if (data?.error) throw new Error(data.error.message || 'Provider stream error');
    const delta = data?.choices?.[0]?.delta;
    if (!delta) return;
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      if (content.length > 1000000) throw new Error('Provider response too large');
      emitToken(delta.content);
    }
    for (const call of delta.tool_calls || []) {
      const index = Number.isSafeInteger(call.index) ? call.index : calls.size;
      const entry = calls.get(index) || { id: '', type: 'function', function: { name: '', arguments: '' } };
      if (call.id) entry.id = call.id;
      if (call.type) entry.type = call.type;
      if (call.function?.name) entry.function.name += call.function.name;
      if (typeof call.function?.arguments === 'string') entry.function.arguments += call.function.arguments;
      calls.set(index, entry);
    }
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    if (buffer.length > 2000000) throw new Error('Provider response too large');
    let newline;
    while (!done && (newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      if (line.startsWith('data:')) consume(line.slice(5).trim());
    }
    if (done) break;
  }
  if (!done) {
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail.startsWith('data:')) consume(tail.slice(5).trim());
  }
  const cleanContent = stripThinking(content);
  const message = { role: 'assistant', content: cleanContent || null };
  if (calls.size) message.tool_calls = [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value);
  return { choices: [{ message }] };
}

// Three tiers, and only a genuine FAILURE climbs the stop ladder. The previous
// guard counted a call *before* its outcome was known, so three identical
// SUCCESSFUL calls tripped the "it keeps failing" stop, and the soft tier
// (`seen >= 5`) was unreachable because it sat behind `seen >= 3`.
//   - soft  / LOOP_SOFT   (consecutive identical failures >= 2): guidance, keep going
//   - hard  / LOOP_HARD   (consecutive identical failures >= 3): stop the turn
//   - repeat/ LOOP_REPEAT (consecutive identical successes >= 5): a note, never stops
// Loop thresholds live in executor.js now (single source of truth for the stop
// ladder); runTurn below delegates accounting to prepareCalls, so no local
// LOOP_*/callKey helpers remain. MISTAKE_LIMIT stays here: it counts consecutive
// failed STEPS (not identical calls) and is unrelated to the loop ladder.
const MISTAKE_LIMIT = 3;

export async function runTurn(options) {
  const execution = [];
  try {
    return await runTurnWithLedger(options, execution);
  } catch (error) {
    // Preserve completed actions even when a later provider response is invalid.
    const failure = error instanceof Error && Object.isExtensible(error)
      ? error : new Error(String(error), { cause: error });
    Object.defineProperty(failure, 'execution', { value: execution, enumerable: true, configurable: true });
    throw failure;
  }
}

async function runTurnWithLedger({ messages, request, execute, maxSteps = 20, onEvent = () => {}, onCheckpoint = () => {}, signal, maxParallel, redactSensitiveToolOutputs = false, requiredTool = null, requiredToolSchema = null, toolSchemas = null, maxValidationRetries = 2 }, execution) {
  maxValidationRetries = Number.isSafeInteger(maxValidationRetries)
    ? Math.min(3, Math.max(0, maxValidationRetries)) : 2;
  let history = [...messages];
  if (redactSensitiveToolOutputs) {
    // The executor may use raw file content or error messages as UI summaries.
    const listener = onEvent;
    onEvent = (name, info) => info
      ? listener(name, { ok: info.ok, ms: info.ms, summary: '' })
      : listener(name);
  }
  const readSchema = requiredReadSchema(requiredTool, messages, requiredToolSchema);
  const verifiedReadTargets = new Set();
  const noAction = toolUseProhibited(messages);
  const repeats = new Map();
  let invalidCallGroups = 0;
  const schemaCatalogExplicit = Array.isArray(toolSchemas);
  const schemaMap = new Map((schemaCatalogExplicit ? toolSchemas : toolDefinitions)
    .filter(item => item?.type === 'function' && typeof item.function?.name === 'string')
    .map(item => [item.function.name, item.function.parameters]));
  let mistakes = 0;
  // Read-only detection mirrors the safety gate: anything that can mutate the
  // tree or the knowledge base breaks the parallel run; only write/edit batches.
  const MUTATING = new Set(['write_file', 'edit_file', 'apply_patch', 'run_command', 'save_to_rag']);
  const BATCHABLE = new Set(['write_file', 'edit_file']);
  // Phase 4: MCP tools are arbitrary remote code — every call needs its own
  // explicit grant (permit gate in dispatch.js), so none are batchable. Reads
  // run with the readonly segment; destructive verbs run strictly sequential.
  const isMutatingCall = call => {
    const name = call?.function?.name ?? '';
    if (MUTATING.has(name)) return true;
    if (isMcpToolName(name)) return isMcpMutating(name);
    return false;
  };
  // A caller-supplied batch (tools.js execute.batch) runs consecutive same-name
  // edit segments with ONE approval + ONE checkpoint; without it mutations run
  // one by one. Function check, not truthiness.
  const batchFn = typeof execute?.batch === 'function' ? execute.batch : undefined;
  const mcpDispatch = typeof execute?.mcp === 'function' ? execute.mcp : (typeof execute === 'function' ? execute : null);
  const runOne = async entry => {
    if (entry.argsError) return { error: entry.argsError };
    // Phase 4: mcp__ tools route to the MCP dispatcher (permit gate + timeout
    // inside). Without a bound dispatcher this is a model-visible error, never
    // a connection attempt — no config means the SDK is never imported.
    if (isMcpToolName(entry.name)) {
      if (!mcpDispatch) return { error: `Unknown tool: ${entry.name} (no MCP servers configured)` };
      try {
        return await mcpDispatch(entry.name, entry.args);
      } catch (error) {
        return { error: error?.message ?? String(error) };
      }
    }
    return execute(entry.name, entry.args);
  };
  for (let step = 0; step < maxSteps; step++) {
    signal?.throwIfAborted();
    const readComplete = readSchema && execution.some(entry =>
      entry.tool === requiredTool && entry.status === 'succeeded');
    const answerOnly = noAction || Boolean(readComplete && redactSensitiveToolOutputs);
    // Once the scoped read succeeds, only the answer is in scope. Keep the
    // typed calls and sanitized evidence, but omit speculative preambles
    // from this request. The redacted checkpoint remains intact.
    const input = answerOnly ? history.map((message, index) =>
      index >= messages.length && message.role === 'assistant' && message.tool_calls?.length
        ? { ...message, content: null } : message) : history;
    const retryTool = invalidCallGroups > 0 && readSchema && requiredTool
      ? { name: requiredTool, parameters: readSchema.get(requiredTool) } : null;
    const data = await request(input, { answerOnly, retryTool });
    const msg = data?.choices?.[0]?.message;
    if (!msg || msg.role !== 'assistant') throw new Error('Invalid provider response');
    let calls = msg.tool_calls || [];
    if (!Array.isArray(calls) || calls.length > 16) throw new Error('Invalid tool calls');
    // Some local providers ignore tool_choice='required'. Only when the user
    // request was already classified as an unambiguous explicit read and its
    // narrowed schema encodes every exact argument, materialize that call
    // deterministically. Ambiguous requests and schemas without exact values
    // remain model-routed; this never synthesizes mutations.
    if (!calls.length && readSchema && !execution.some(entry => entry.tool === requiredTool)) {
      const args = exactReadArguments(requiredTool, readSchema);
      if (args) calls = [{ id: `swordcli-explicit-${randomUUID()}`, type: 'function',
        function: { name: requiredTool, arguments: JSON.stringify(args) } }];
    }
    const assistant = { role: 'assistant', content: msg.content || null, ...(calls.length ? { tool_calls: calls } : {}) };
    // Keep the original calls for validation and execution. Only the history
    // copy is safe to checkpoint or send back to the provider.
    const saved = redactSensitiveToolOutputs && calls.length ? redactSensitiveToolResult(assistant) : assistant;
    history = [...history, saved];
    if (!calls.length) {
      if (typeof msg.content !== 'string' || !msg.content.trim()) throw new Error('Empty provider response');
      const assistantText = stripThinking(msg.content);
      const protectedText = redactSensitiveToolOutputs
        ? redactSensitiveToolResult(redactVerbatimToolEvidence(assistantText, history))
        : assistantText;
      const text = requiredToolGroundedText(protectedText, execution, requiredTool)
        ?? executionGroundedText(protectedText, execution, { strict: redactSensitiveToolOutputs, verifiedReadTargets });
      history[history.length - 1] = { ...history.at(-1), content: text };
      onCheckpoint(history);
      return { text, messages: history, execution };
    }
    onCheckpoint(history);
    const ids = new Set();
    for (const call of calls) {
      if (!call?.id || !call.function?.name) throw new Error('Invalid tool call');
      if (ids.has(call.id)) throw new Error('Duplicate tool call ID');
      ids.add(call.id);
    }
    const segments = partitionCalls(calls, {
      isMutating: isMutatingCall,
      batchable: call => BATCHABLE.has(call?.function?.name),
    });
    const completed = [];
    let failure = null;
    let validationError = null;
    // Validate the entire provider batch before any permission prompt or side
    // effect. Parse strictly (including duplicate-key detection), then validate
    // against the exact active schemas supplied to this turn.
    for (const call of calls) {
      try {
        const args = parseToolArguments(call?.function?.arguments);
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('arguments must be an object');
        if (!schemaMap.has(call.function.name)) {
          if (schemaCatalogExplicit) throw new Error(`unknown tool ${call.function.name}`);
        } else validateToolArguments(call.function.name, args, schemaMap);
      } catch (error) {
        validationError ??= error?.message || 'invalid arguments';
      }
    }
    if (validationError) {
      invalidCallGroups++;
      for (const [index, call] of calls.entries()) completed.push({ id: call.id, index,
        name: call.function.name, args: null, ok: false, ms: 0,
        result: { error: `Schema validation rejected the complete tool-call batch: ${validationError}. No tool in this batch was executed.` } });
      segments.length = 0;
    } else invalidCallGroups = 0;
    // A provider can ignore tool_choice and enum. Check the entire group
    // before dispatch, including batched writes and MCP calls. In Security
    // Mode the requested read exhausts this turn's explicit tool scope.
    if (answerOnly) {
      for (const [index, call] of calls.entries()) {
        completed.push({ id: call.id, index, name: call.function.name, ok: false, ms: 0,
          result: { error: noAction ? '[scope] The user prohibited tool use for this request.'
            : '[scope] Requested read complete. Additional tools require a new user request.' } });
      }
      segments.length = 0;
    } else if (!validationError && readSchema && !readComplete) {
      const first = segments[0].calls[0];
      try {
        if (calls.length !== 1 || first.name !== requiredTool) throw new Error();
        validateToolArguments(first.name, first.args, readSchema);
      } catch {
        validationError = 'explicit read arguments do not match the requested scope';
        invalidCallGroups++;
        for (const [index, call] of calls.entries()) {
          completed.push({ id: call.id, index, name: call.function.name, ok: false, ms: 0,
            result: { error: '[scope] Expected one exact read using the requested arguments.' } });
        }
        segments.length = 0;
      }
    }
    for (const segment of segments) {
      if (signal?.aborted) { failure ??= signal.reason ?? new Error('aborted'); break; }
      if (segment.kind === 'readonly') {
        const outcomes = await runReadonly(segment.calls,
          { run: runOne, signal, onEvent, ...(maxParallel === undefined ? {} : { maxParallel }) });
        completed.push(...outcomes);
        failure ??= outcomes.failure ?? null;
      } else if (segment.kind === 'batch' && segment.calls.length > 1 && batchFn) {
        const startedAt = Date.now();
        for (const entry of segment.calls) {
          try { onEvent?.(entry.name); } catch { /* UI must not break execution */ }
        }
        try {
          const produced = await batchFn(segment.calls[0].name, segment.calls);
          const list = Array.isArray(produced) ? produced : [];
          segment.calls.forEach((entry, i) => {
            const result = list[i] ?? { error: 'batch produced no result' };
            completed.push({ id: entry.id, index: entry.index, name: entry.name,
              args: entry.args, ok: toolResultOk(result), result: result ?? null,
              ms: Math.max(0, Date.now() - startedAt) });
            try { onEvent?.(entry.name, { ok: toolResultOk(result),
              ms: elapsed(startedAt), summary: summarizeResult(result) || (entry.args?.path ?? '') }); } catch { /* ignore */ }
          });
        } catch (error) {
          if (signal?.aborted) { failure ??= error; break; }
          for (const entry of segment.calls) {
            const result = { error: error?.message ?? String(error) };
            completed.push({ id: entry.id, index: entry.index, name: entry.name,
              args: entry.args, ok: false, result, ms: Math.max(0, Date.now() - startedAt) });
            try { onEvent?.(entry.name, { ok: false, ms: elapsed(startedAt), summary: result.error }); } catch { /* ignore */ }
          }
        }
      } else {
        const outcomes = await runMutation(segment.calls, {
          run: async entry => runOne(entry),
          signal, onEvent,
          batch: batchFn ? async entries => {
            const results = await batchFn(entries[0]?.name ?? segment.calls[0]?.name, entries);
            return entries.map((entry, i) => ({ id: entry.id,
              ok: toolResultOk(results?.[i]), result: results?.[i] ?? null, ms: 0 }));
          } : undefined,
        });
        completed.push(...outcomes);
        failure ??= outcomes.failure ?? null;
      }
      if (failure) break;
    }
    if (failure) {
      const completedById = new Map(completed.map(item => [item.id, item]));
      for (const [index, call] of calls.entries()) {
        const outcome = completedById.get(call.id);
        execution.push(executionRecord(call, outcome, index));
      }
      checkpointRepair(history, calls, onCheckpoint);
      throw failure;
    }
    signal?.throwIfAborted();
    const modelOutcomes = redactSensitiveToolOutputs
      ? completed.map(outcome => ({ ...outcome, result: sanitizeUntrustedToolResult(redactSensitiveToolResult(outcome.result)) }))
      : completed;
    const { entries, hardStop, text } = prepareCalls(calls, repeats, {}, modelOutcomes);
    const outcomeById = new Map(entries.map(entry => [entry.id, entry.outcome]));
    for (const [index, call] of calls.entries()) {
      const outcome = outcomeById.get(call.id);
      if (outcome?.ok) {
        for (const target of successfulReadTargets(call, outcome)) verifiedReadTargets.add(target);
      }
      execution.push(executionRecord(call, outcome, index));
    }
    history = foldResults(history, entries.map(entry => entry.outcome));
    onCheckpoint(history);
    if (validationError && invalidCallGroups > Math.max(0, maxValidationRetries) && !hardStop) {
      const finalText = `Schema validation rejected the tool arguments after ${invalidCallGroups} attempts. No tool in the rejected batch was executed.`;
      history = [...history, { role: 'assistant', content: finalText }];
      onCheckpoint(history);
      return { text: finalText, messages: history, execution };
    }
    const stepFailed = completed.some(outcome => outcome?.ok === false)
      || entries.some(entry => entry.outcome?.ok === false);
    if (hardStop) {
      const spoken = typeof saved.content === 'string' && saved.content.trim() ? stripThinking(saved.content.trim()) : null;
      const pendingIds = new Set(history.filter(m => m.role === 'tool').map(m => m.tool_call_id));
      const missing = calls.filter(c => c.id && !pendingIds.has(c.id));
      if (missing.length) {
        history = [...history, ...missing.map(c => ({ role: 'tool', tool_call_id: c.id,
          content: JSON.stringify({ error: 'loop_detected' }) }))];
        onCheckpoint(history);
      }
      const finalText = validationError
        ? `Schema validation rejected malformed tool arguments. No tool in the rejected batch was executed.\n${spoken ? `${spoken}\n` : ''}${text}`
        : `${spoken ? `${spoken}\n\n` : ''}${text}`;
      const groundedText = requiredToolGroundedText(finalText, execution, requiredTool)
        ?? executionGroundedText(finalText, execution, { strict: redactSensitiveToolOutputs, verifiedReadTargets });
      return { text: groundedText, messages: history, execution };
    }
    if (stepFailed) {
      mistakes++;
      if (mistakes >= MISTAKE_LIMIT) {
        history = [...history, { role: 'user', content: 'Several tool calls in a row have failed. Stop, re-read the files you changed, and either fix the problem or report precisely what is blocked.' }];
        mistakes = 0;
      }
    } else mistakes = 0;
  }
  throw new Error(`Agent step limit (${maxSteps}) reached`);
}

function requiredToolGroundedText(text, execution, requiredTool) {
  if (typeof requiredTool !== 'string' || !requiredTool) return null;
  const expected = execution.filter(item => item.tool === requiredTool);
  if (expected.some(item => item.status === 'succeeded' && item.resultState === 'returned')) return null;
  const state = expected.length ? expected.map(item => item.status).join(', ') : 'no tool call was executed';
  return `I could not inspect the requested target: ${requiredTool} ${state}. No findings are verified.`;
}

function executionRecord(call, outcome, index) {
  if (!outcome) return {
    id: call?.id ?? null,
    tool: call?.function?.name ?? null,
    status: 'skipped',
    errorCategory: 'not_executed',
    resultState: 'empty',
    evidence: { state: 'unavailable', kind: 'none', reference: null },
    findingVerification: 'not_verified',
  };
  const result = outcome.result;
  const errorText = typeof result?.error === 'string' ? result.error : '';
  const blocked = /(?:action denied|denied by the current approval|\[scope\])/i.test(errorText);
  const status = outcome.ok ? 'succeeded' : (blocked ? 'blocked' : 'failed');
  const tool = call?.function?.name ?? null;
  const hasEvidence = outcome.ok && result != null;
  return {
    id: call?.id ?? null,
    tool,
    status,
    ...(outcome.ok ? {} : { errorCategory: blocked ? 'permission_or_scope_denied' : executionErrorCategory(errorText) }),
    durationMs: Number.isFinite(outcome.ms) ? outcome.ms : 0,
    resultState: result == null ? 'empty' : (outcome.ok ? 'returned' : 'error'),
    callIndex: Number.isInteger(outcome.index) ? outcome.index : index,
    evidence: {
      state: hasEvidence ? 'returned' : 'unavailable',
      kind: hasEvidence ? evidenceKind(tool) : 'none',
      reference: hasEvidence && typeof call?.id === 'string' ? call.id : null,
    },
    // A successful tool result records an observation. It does not by itself
    // establish that an interpretation or finding is correct.
    findingVerification: hasEvidence ? 'not_independently_verified' : 'not_verified',
  };
}

function executionErrorCategory(errorText) {
  if (/\b(?:timed?\s*out|timeout)\b/i.test(errorText)) return 'timeout';
  if (/\b(?:abort(?:ed)?|cancel(?:led|ed))\b/i.test(errorText)) return 'aborted';
  if (/\b(?:invalid|malformed)\s+(?:tool\s+)?arguments?\b|\bschema\b/i.test(errorText)) return 'invalid_arguments';
  return 'tool_error';
}

function evidenceKind(tool) {
  switch (tool) {
    case 'read_file': return 'file_content';
    case 'read_pdf': return 'document_text';
    case 'run_command': return 'command_output';
    case 'list_files': return 'filesystem_listing';
    case 'search_files': return 'search_results';
    case 'fetch_web':
    case 'web_search': return 'web_result';
    default: return 'tool_result';
  }
}

function normalizeReadTarget(target) {
  const normalized = normalize(target.trim());
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function successfulReadTargets(call, outcome) {
  if (!['read_file', 'read_pdf'].includes(call?.function?.name)
    || typeof call.function.arguments !== 'string') return [];
  try {
    const args = JSON.parse(call.function.arguments);
    const returnedPath = outcome?.result?.path;
    return [...new Set([args?.path, returnedPath]
      .filter(target => typeof target === 'string' && target.trim())
      .map(normalizeReadTarget))];
  } catch { return []; }
}

function unsupportedNamedFileInspection(text, verifiedReadTargets) {
  const pattern = /(?<!["'“‘])\b(?:i|we)\s+(?:(?:have|has)\s+)?(?:(?:successfully|completely|fully)\s+)?(?:inspected|reviewed|scanned|checked|audited|read|opened)\s+(?:(?:the|a|your|local|current|supplied|provided)\s+)*(?:file\s+)?(?:`([^`\r\n]+)`|"([^"\r\n]+)"|'([^'\r\n]+)'|“([^”\r\n]+)”|‘([^’\r\n]+)’|([\w./\\:-]+))/gi;
  for (const match of text.matchAll(pattern)) {
    const target = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? match[6];
    if (!target) continue;
    const afterClaim = text.slice(match.index + match[0].length);
    if (/^\s*\?/.test(afterClaim) || /^[^.!;\n]*\?/.test(afterClaim)) continue;
    const clauseStart = Math.max(
      text.lastIndexOf('\n', match.index), text.lastIndexOf('.', match.index),
      text.lastIndexOf('?', match.index), text.lastIndexOf('!', match.index),
      text.lastIndexOf(';', match.index),
    ) + 1;
    const prefix = text.slice(clauseStart, match.index).trim();
    if (/^(?:(?:hypothetically|suppose|imagine)\b[\s,:-]*)?(?:if|whether|what if)\b/i.test(prefix)
      || /^(?:hypothetically|suppose|imagine)\b/i.test(prefix)
      || /\b(?:wondered|asked|considered)\s+(?:about\s+)?(?:if|whether)\s*$/i.test(prefix)) continue;
    const bareTarget = match[6] !== undefined;
    if (bareTarget && !/[./\\]/.test(target)) continue;
    const normalized = normalizeReadTarget(bareTarget ? target.replace(/[.,;:!?]+$/, '') : target);
    if (!verifiedReadTargets.has(normalized)) return true;
  }
  return false;
}

// A returned read does not verify a command or a change. These conservative
// first-person checks cover common completion claims, not arbitrary prose.
function unsupportedAction(text, execution, verifiedReadTargets) {
  const completed = new Set(execution.filter(entry => entry.status === 'succeeded'
    && entry.resultState === 'returned').map(entry => entry.tool));
  const wholeProjectScope = /\b(?:entire|whole|full|complete)\s+(?:repository|repo|checkout|project|workspace|directory|folder|filesystem|codebase)\b|\b(?:repository|repo|checkout|project|workspace|directory|folder|filesystem|codebase)\b.{0,32}\b(?:entire|whole|full)\b/i.test(text);
  const affirmativeInspectionClaim = /\b(?:i|we)\s+(?:(?:have|has)\s+)?(?:(?:successfully|completely|fully)\s+)?(?:inspected|reviewed|scanned|checked|audited|verified|completed|covered)\b/i.test(text);
  const deniesInspectionClaim = /\b(?:i|we)\s+(?:do\s+not|don't|did\s+not|didn't|have\s+not|haven't|has\s+not|hasn't|cannot|can't|could\s+not|couldn't|never)\b.{0,80}\b(?:inspect|review|scan|check|audit|verify|complete|cover|claim|confirm|say|state)\w*\b/i.test(text);
  const claimsWholeProjectInspection = wholeProjectScope && affirmativeInspectionClaim && !deniesInspectionClaim;
  if (claimsWholeProjectInspection) return 'repository-wide inspection';
  if (unsupportedNamedFileInspection(text, verifiedReadTargets)) return 'specific file inspection';
  const hasCommand = completed.has('run_command');
  if (!hasCommand && /\b(?:I|we)\s+(?:have\s+)?(?:successfully\s+)?(?:ran|executed|launched)\s+(?:the |a |an )?(?:command|tests?|suite|audit|scanner|scan|checks?|validator|npm|pytest|git)\b/i.test(text)) {
    return 'command execution';
  }
  if (!hasCommand && !['write_file', 'edit_file', 'apply_patch'].some(name => completed.has(name))
    && /\b(?:I|we)\s+(?:have\s+)?(?:successfully\s+)?(?:edited|wrote|patched|modified|overwrote|deleted|saved)\s+(?:the |a |your )?(?:file\b|configuration\b|[\w./-]+\.\w+\b)/i.test(text)) {
    return 'file modification';
  }
  if (!completed.size && !deniesInspectionClaim && /\b(?:I|we)\s+(?:have\s+)?(?:successfully\s+)?(?:inspected|opened|read|scanned|checked|reviewed)\s+(?:(?:the|a|your|local|current|entire)\s+)*(?:repository|checkout|directory|folder|filesystem|project|environment|workspace|file\b|[\w./-]+\.\w+\b)/i.test(text)) {
    return 'local inspection';
  }
  return null;
}

function executionGroundedText(text, execution, { strict = false, verifiedReadTargets = new Set() } = {}) {
  const failed = execution.filter(item => item.status !== 'succeeded');
  if (!failed.length) {
    const unsupported = strict && unsupportedAction(text, execution, verifiedReadTargets);
    return unsupported
      ? `The execution record does not verify the claimed ${unsupported}. No findings are verified from that claim.`
      : text;
  }
  const states = failed.map(item => `${String(item.tool ?? 'unknown').slice(0, 80)} ${item.status}`).join(', ');
  if (strict) {
    return `Security tool execution did not complete: ${states}. No findings are verified from this incomplete inspection.`;
  }
  // A failed step does not invalidate an otherwise useful answer (for example,
  // an approved read beside a denied write). Replace only claims that say the
  // failed inspection itself succeeded.
  const claimsToolCompletion = /\b(?:i|we)\s+(?:successfully\s+)?(?:read|opened|inspected|reviewed|scanned|checked|ran|executed|updated|modified|installed|verified|completed)\b.{0,100}\b(?:successfully|success|complete|completed|done|confirmed|found|shows?)\b/i.test(text)
    || /\b(?:inspection|scan|check|command|update|installation|verification)\s+(?:was\s+)?(?:successful|completed|finished)\b/i.test(text)
    || /\b(?:everything|all\s+(?:checks|tests|findings|results)|the\s+(?:scan|inspection|review|audit))\b.{0,80}\b(?:clean|clear|safe|passed|complete|completed|successful|finished|done)\b/i.test(text)
    || /\b(?:no\s+(?:findings|issues|problems|risks|vulnerabilities|errors)|(?:found|detected|identified|observed)\s+no\s+(?:findings|issues|problems|risks|vulnerabilities|errors))\b.{0,80}\b(?:found|detected|identified|observed|remain|were|are|have)?\b/i.test(text);
  if (!claimsToolCompletion) return text;
  if (!execution.some(item => item.status === 'succeeded')) {
    return `Tool execution did not complete: ${states}. No successful tool result is available for this turn.`;
  }
  return `Some tool calls did not complete: ${states}. Findings from those calls are unverified.\n\n${text}`;
}

function redactVerbatimToolEvidence(text, messages) {
  const evidenceLines = new Set();
  for (const message of messages) {
    if (message?.role !== 'tool' || typeof message.content !== 'string') continue;
    try {
      const result = JSON.parse(message.content);
      if (typeof result?.content !== 'string') continue;
      for (const line of result.content.split(/\r?\n/)) {
        const candidate = line.trim();
        if (candidate.length >= 24) evidenceLines.add(candidate);
      }
    } catch { /* non-JSON tool results are not treated as file evidence */ }
  }
  let protectedText = text;
  for (const line of [...evidenceLines].sort((a, b) => b.length - a.length)) {
    const escaped = line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    protectedText = protectedText.replace(new RegExp(escaped, 'gi'), '[verbatim evidence omitted; summarize the relevant fields]');
  }
  return protectedText;
}

function checkpointRepair(history, calls, onCheckpoint) {
  const answered = new Set(history.filter(m => m.role === 'tool').map(m => m.tool_call_id));
  const missing = calls.filter(call => call.id && !answered.has(call.id));
  if (!missing.length) return;
  let repaired = history;
  for (const call of missing) {
    repaired = [...repaired, { role: 'tool', tool_call_id: call.id, content: JSON.stringify({ error: 'aborted' }) }];
  }
  onCheckpoint(repaired);
}

async function sessionPath(cwd, name) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw new Error('Invalid session name');
  const dir = join(cwd, '.sword');
  try { if ((await lstat(dir)).isSymbolicLink()) throw new Error('Unsafe session directory'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return join(dir, `${name}.json`);
}

/** Session format version. v1 = { cwd, messages }; v2 adds version + savedAt. */
export const SESSION_VERSION = 2;
const sessionSaveQueues = new Map();

export async function loadSession(cwd, name) {
  const file = await sessionPath(cwd, name);
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1000000) throw new Error('Unsafe session file');
    const data = JSON.parse(await readFile(file, 'utf8'));
    // Migration: v1 had no version field — treat as v1, upgrade on next save.
    const version = typeof data.version === 'number' ? data.version : 1;
    if (version > SESSION_VERSION) throw new Error(`Session version ${version} is newer than this SwordCLI build (supports up to v${SESSION_VERSION}). Update SwordCLI first.`);
    const [storedCwd, activeCwd] = await Promise.all([realpath(data.cwd).catch(() => data.cwd), realpath(cwd).catch(() => cwd)]);
    if (storedCwd !== activeCwd || !Array.isArray(data.messages) || data.messages.some(m => !['user', 'assistant', 'tool'].includes(m.role))) throw new Error('Invalid session');
    return data.messages;
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

export async function saveSession(cwd, name, messages) {
  const file = await sessionPath(cwd, name);
  await mkdir(join(cwd, '.sword'), { recursive: true, mode: 0o700 });
  const previous = sessionSaveQueues.get(file) || Promise.resolve();
  const current = previous.catch(() => {}).then(async () => {
    const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      await writeFile(temp, JSON.stringify({ version: SESSION_VERSION, cwd, savedAt: new Date().toISOString(), messages }), { mode: 0o600 });
      // Windows cannot consistently replace an existing file with rename. The
      // per-path queue prevents concurrent saves from racing through this step.
      if (process.platform === 'win32') await rm(file, { force: true });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true }).catch(() => {});
    }
  });
  sessionSaveQueues.set(file, current);
  try { await current; }
  finally { if (sessionSaveQueues.get(file) === current) sessionSaveQueues.delete(file); }
}
