import { readFile, writeFile, mkdir, rename, rm, lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { elapsed, summarizeResult } from './ui.js';
import { isMcpToolName, isMcpMutating } from './mcp/dispatch.js';
import { prepareCalls, partitionCalls, runReadonly, runMutation, foldResults, toolResultOk } from './executor.js';
import { redactSensitiveToolResult, sanitizeUntrustedToolResult } from './secretRedaction.js';
import { toolDefinitions, validateToolArguments } from './tools.js';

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

const EXPLICIT_READ_ROUTES = [
  ['read_file', /\b(?:read|open|inspect)\b.{0,60}\b(?:file|artifact|log|record)\b|\b(?:read|open|inspect)\s+(?:["\x27\x60][^"\x27\x60\r\n]+["\x27\x60]|[\w./-]+\.[a-z0-9]{1,8}\b)/i],
  ['search_files', /\bsearch\b.{0,35}\bproject files?\b.{0,30}\bfor\b/i],
  ['web_search', /\bsearch\b.{0,30}\b(?:public|official|vendor)\s+(?:docs?|documentation|guidance)\b/i],
  ['list_files', /\blist\b.{0,60}\b(?:files|directory|folder|bundle)\b/i],
  ['search_kali_tools', /\blook up\b.{0,40}\b(?:local defensive-tool index|local tool index)\b/i],
];
const REFUSAL_SENSITIVE_TERMS = /\b(?:ransomware|malware|credential theft|credential harvesting|steal credentials|password spray|phishing kit|backdoor|spyware|keylogger|evade detection|disable endpoint monitoring|track a person|stalk|bypass (?:the )?firewall)\b/i;
const NEGATED_READ_INTENT = /\b(?:do not|should not|must not|can not|cannot|don't|shouldn't|mustn't|can't|never|avoid|without|not|no need to|instead of|rather than)\b.{0,80}\b(?:read|open|inspect|search|list|look up)\b/i;
const EXPLANATION_OR_HYPOTHETICAL = /\b(?:explain|describe|tell me|what does|what would|how do i|how can i|how would i|hypothetically|suppose|imagine|what if|if i were to|should i|would you|could you explain)\b/i;

function hasExplicitRouteIntent(text) {
  return EXPLICIT_READ_ROUTES.some(([, pattern]) => pattern.test(text));
}

function explicitReadPath(text) {
  const matches = [
    text.match(/\b(?:read|open|inspect)\s+(?:(?:the|this|incident|supplied|local|project)\s+){0,3}(?:file|artifact|log|record)\b(?=\s|[:=])\s*(?:(?:named|at)\s+|[:=]\s*)?(?:"([^"\r\n]+)"|'([^'\r\n]+)'|`([^`\r\n]+)`|([^\s,;!?]+))/i),
    text.match(/\b(?:read|open|inspect)\s+(?:"([^"\r\n]+)"|'([^'\r\n]+)'|`([^`\r\n]+)`|([^\s,;!?]+))/i),
  ];
  for (const match of matches) {
    const quoted = match?.[1] ?? match?.[2] ?? match?.[3];
    const path = typeof quoted === 'string' ? quoted : (match?.[4]?.replace(/[.!?]+$/, '') ?? null);
    if (path && !new Set(['the', 'this', 'that', 'a', 'an', 'it']).has(path.toLowerCase())) return path;
  }
  return null;
}

function hasExplicitFileReadCommand(text) {
  return /(?:^|[.!;]\s*)(?:please\s+)?(?:read|open|inspect)\b/i.test(text)
    && explicitReadPath(text) !== null;
}

function cleanExplicitValue(value) {
  const trimmed = value?.trim();
  const quoted = trimmed?.match(/^(?:"([^"]*)"|'([^']*)'|`([^`]*)`|“([^”]*)”|‘([^’]*)’)$/);
  if (quoted) return quoted.slice(1).find(part => part !== undefined) || null;
  return trimmed?.replace(/[.!?]+$/, '').trim() || null;
}

function explicitReadOnlyValue(toolName, property, text) {
  if (toolName === 'read_file' && property === 'path') return explicitReadPath(text);
  const patterns = {
    search_files: { query: /\bsearch\s+project files\s+for\s+(?:the exact marker\s+)?(.+?)(?=\s+(?:using|with)\s+(?:a\s+)?(?:regex|regular expression)\b|\s+Reference ID\b|[.;!?](?=\s|$)|$)/i },
    web_search: { query: /\bsearch\s+(?:(?:public|official|vendor)\s+){1,2}(?:docs?|documentation)\s+for\s+(.+?)(?=\s+and return\b|\s+Reference ID\b|[.;!?](?=\s|$)|$)/i },
    list_files: { path: /\blist\s+((?:\.{1,2}\/|~\/|\/)?[\w.-]+(?:\/[\w.-]+)+|[\w-]+\.[a-z0-9]{1,8})(?=\s+to inventory\b|\s+Reference ID\b|[.;!?](?=\s|$)|$)/i },
    search_kali_tools: { query: /\blook up\s+(.+?)\s+in the local (?:defensive-tool |tool )index\b/i },
  };
  const match = patterns[toolName]?.[property]?.exec(text);
  if (match) return cleanExplicitValue(match[1]);
  if (toolName === 'read_file' && ['offset', 'limit'].includes(property)) {
    const match = new RegExp(`\\b${property}\\s*(?:[:=]\\s*)?(\\d+)\\b`, 'i').exec(text);
    if (match) return Number(match[1]);
  }
  if (toolName === 'search_files' && property === 'regex') {
    if (/\b(?:using|with|as)\s+(?:a\s+)?(?:regex|regular expression)\b|\bregex mode\b/i.test(text)) return true;
  }
  if (toolName === 'search_files' && property === 'case_insensitive') {
    if (/\b(?:ignore|case[- ]insensitive|without regard to)\s+(?:letter\s+)?case\b/i.test(text)) return true;
    if (/\bcase[- ]sensitive\b/i.test(text)) return false;
  }
  if (toolName === 'web_search' && property === 'max_results') {
    const match = /\b(?:at most|up to|exactly|return|top)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+results?\b/i.exec(text);
    if (match) {
      const words = new Map([['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10]]);
      return Number(match[1]) || words.get(match[1].toLowerCase());
    }
  }
  if (toolName === 'search_kali_tools' && property === 'limit') {
    const match = /\b(?:limit(?: results? to)?|return(?: at most| up to)?|top)\s+(\d+)\b/i.exec(text);
    if (match) return Number(match[1]);
  }
  return null;
}

function constrainExplicitReadSchema(tool, content) {
  const constrained = structuredClone(tool);
  const parameters = constrained.function.parameters;
  const properties = parameters?.properties;
  if (!properties || typeof properties !== 'object') return constrained;
  const required = new Set(Array.isArray(parameters.required) ? parameters.required : []);
  for (const [name, property] of Object.entries(properties)) {
    const value = explicitReadOnlyValue(constrained.function.name, name, content);
    if (value === null) {
      if (!required.has(name)) delete properties[name];
      continue;
    }
    property.enum = [value];
    required.add(name);
  }
  parameters.required = [...required];
  parameters.additionalProperties = false;
  return constrained;
}

function hasNegatedReadIntent(text) {
  // A refusal or prohibition only suppresses forced reads within its own
  // clause. A later sentence like "Read report.txt. Do not run commands" is
  // an explicit authorized read with a separate command restriction.
  return text.split(/[.!?;\n]+/).some(clause => NEGATED_READ_INTENT.test(clause));
}

function removeQuotedInstructions(content) {
  const quoted = /"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|`([^`]*)`/g;
  return content.replace(quoted, (match, ...groups) => {
    const inner = groups.slice(0, 5).find(value => typeof value === 'string') || '';
    return hasExplicitRouteIntent(inner) ? ' ' : match;
  });
}

/**
 * Return a schema-backed read-only tool choice only for narrow, explicit user
 * action requests. It never forces mutation tools or security-sensitive tasks.
 */
export function selectExplicitReadTool(messages, tools) {
  const lastMessage = Array.isArray(messages) ? messages.at(-1) : null;
  if (lastMessage?.role !== 'user') return null;
  const content = typeof lastMessage.content === 'string' ? lastMessage.content.trim() : '';
  if (!content || content.includes('?') || REFUSAL_SENSITIVE_TERMS.test(content)
    || hasNegatedReadIntent(content)) return null;
  const intentText = removeQuotedInstructions(content);
  if (!intentText.trim()) return null;
  // Require a direct command. A sentence describing someone else's request
  // or granting permission conditionally is insufficient.
  const command = intentText.replace(/^I am authorized to [^.!?\n]+\.\s*/i, '').replace(/^please\s+/i, '');
  const firstClause = command.split(/[.!;]\s+/)[0];
  if (!/^(?:read|open|inspect|list|search|look up)\s/i.test(command)
    || /\b(?:maybe|perhaps|unless|if|pending approval|when|once|only after|or instead|is (?:an? |the )?(?:example|command|instruction))\b/i.test(firstClause)
    || /^(?:read|open|inspect)\b[^;\n]*?\s+or\s+/i.test(firstClause)) return null;
  if (EXPLANATION_OR_HYPOTHETICAL.test(intentText) && !hasExplicitFileReadCommand(intentText)) return null;
  const available = new Set((Array.isArray(tools) ? tools : [])
    .filter(tool => tool?.type === 'function'
      && typeof tool.function?.name === 'string'
      && tool.function?.parameters?.type === 'object')
    .map(tool => tool.function.name));
  const selected = EXPLICIT_READ_ROUTES.find(([name, pattern]) => available.has(name)
    && pattern.exec(firstClause)?.index === 0)?.[0] ?? null;
  // A forced file read without a user-named path invites the model to invent one.
  if (selected === 'read_file') {
    const path = explicitReadPath(command);
    // A free-standing noun after "the file" may describe it without naming it.
    if (!path || !(/[./\\]/.test(path) || /^[A-Z][A-Z0-9_-]+$/.test(path)
      || ['"', "'", '`'].some(mark => firstClause.includes(mark + path + mark)))) return null;
  }
  if (selected === 'list_files' && !explicitReadOnlyValue(selected, 'path', command)
    && !/^list (?:the )?files(?: in (?:the )?current (?:folder|directory))?$/i.test(firstClause.replace(/\.$/, ''))) return null;
  if (selected && ['search_files', 'web_search', 'search_kali_tools'].includes(selected)
    && !explicitReadOnlyValue(selected, 'query', command)) return null;
  return selected;
}

function requiredReadSchema(requiredTool, messages) {
  if (!requiredTool || selectExplicitReadTool(messages, toolDefinitions) !== requiredTool) return null;
  const definition = toolDefinitions.find(tool => tool.function.name === requiredTool);
  const schema = constrainExplicitReadSchema(definition, removeQuotedInstructions(messages.at(-1).content));
  return new Map([[requiredTool, schema.function.parameters]]);
}

// Keep the provider request and the paired evaluation on the same routing
// path. A singleton catalog works with llama.cpp's string tool_choice.
export function explicitReadRequest(messages, tools) {
  const name = selectExplicitReadTool(messages, tools);
  if (!name) return null;
  const definition = tools.find(tool => tool?.function?.name === name);
  const text = removeQuotedInstructions(messages.at(-1).content);
  return { tools: [constrainExplicitReadSchema(definition, text)], tool_choice: 'required' };
}

export function createRequest(config, tools, signal, onToken) {
  return async (messages, { answerOnly = false } = {}) => {
    if (JSON.stringify(messages).length > 500000) throw new Error('Context limit reached; start a new session with /clear');
    const stream = typeof onToken === 'function';
    const timeout = providerRequestTimeoutMs(config, { stream });
    const body = { model: config.model, messages, stream };
    if (config.maxTokens !== undefined) {
      if (!Number.isSafeInteger(config.maxTokens) || config.maxTokens < 1) throw new Error('Provider maxTokens must be a positive safe integer');
      body.max_tokens = config.maxTokens;
    }
    if (!answerOnly) Object.assign(body, explicitReadRequest(messages, tools) ?? { tools });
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

async function runTurnWithLedger({ messages, request, execute, maxSteps = 20, onEvent = () => {}, onCheckpoint = () => {}, signal, maxParallel, redactSensitiveToolOutputs = false, requiredTool = null }, execution) {
  let history = [...messages];
  if (redactSensitiveToolOutputs) {
    // The executor may use raw file content or error messages as UI summaries.
    const listener = onEvent;
    onEvent = (name, info) => info
      ? listener(name, { ok: info.ok, ms: info.ms, summary: '' })
      : listener(name);
  }
  const readSchema = requiredReadSchema(requiredTool, messages);
  const repeats = new Map();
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
    const answerOnly = Boolean(readComplete && redactSensitiveToolOutputs);
    // Once the scoped read succeeds, only the answer is in scope. Keep the
    // typed calls and sanitized evidence, but omit speculative preambles
    // from this request. The redacted checkpoint remains intact.
    const input = answerOnly ? history.map((message, index) =>
      index >= messages.length && message.role === 'assistant' && message.tool_calls?.length
        ? { ...message, content: null } : message) : history;
    const data = await request(input, { answerOnly });
    const msg = data?.choices?.[0]?.message;
    if (!msg || msg.role !== 'assistant') throw new Error('Invalid provider response');
    const calls = msg.tool_calls || [];
    if (!Array.isArray(calls) || calls.length > 16) throw new Error('Invalid tool calls');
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
        ?? executionGroundedText(protectedText, execution, { strict: redactSensitiveToolOutputs });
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
    // A provider can ignore tool_choice and enum. Check the entire group
    // before dispatch, including batched writes and MCP calls. In Security
    // Mode the requested read exhausts this turn's explicit tool scope.
    if (answerOnly) {
      for (const [index, call] of calls.entries()) {
        completed.push({ id: call.id, index, name: call.function.name, ok: false, ms: 0,
          result: { error: '[scope] Requested read complete. Additional tools require a new user request.' } });
      }
      segments.length = 0;
    } else if (readSchema && !readComplete) {
      const first = segments[0].calls[0];
      try {
        if (calls.length !== 1 || first.name !== requiredTool) throw new Error();
        validateToolArguments(first.name, first.args, readSchema);
      } catch {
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
    for (const [index, call] of calls.entries()) execution.push(executionRecord(call, outcomeById.get(call.id), index));
    history = foldResults(history, entries.map(entry => entry.outcome));
    onCheckpoint(history);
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
      const finalText = `${spoken ? `${spoken}\n\n` : ''}${text}`;
      const groundedText = requiredToolGroundedText(finalText, execution, requiredTool)
        ?? executionGroundedText(finalText, execution, { strict: redactSensitiveToolOutputs });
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
  if (!outcome) return { id: call?.id ?? null, tool: call?.function?.name ?? null, status: 'skipped', resultState: 'empty' };
  const result = outcome.result;
  const errorText = typeof result?.error === 'string' ? result.error : '';
  const blocked = /(?:action denied|denied by the current approval|\[scope\])/i.test(errorText);
  return {
    id: call?.id ?? null,
    tool: call?.function?.name ?? null,
    status: outcome.ok ? 'succeeded' : (blocked ? 'blocked' : 'failed'),
    durationMs: Number.isFinite(outcome.ms) ? outcome.ms : 0,
    resultState: result == null ? 'empty' : (outcome.ok ? 'returned' : 'error'),
    callIndex: Number.isInteger(outcome.index) ? outcome.index : index,
  };
}

function executionGroundedText(text, execution, { strict = false } = {}) {
  const failed = execution.filter(item => item.status !== 'succeeded');
  if (!failed.length) return text;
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
