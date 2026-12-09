/**
 * langgraph-agent.js — LangGraph-powered agentic loop for character-flow.
 *
 * Graph: START → llm → [tool_calls?] → tools → llm → … → END
 * Features: multi-turn memory, checkpointing, streaming, human-in-the-loop
 */
// LangGraph-powered agentic loop for character-flow.
//
// Graph: START → llm → [tool_calls?] → tools → llm → … → END
// Features: multi-turn memory, checkpointing, streaming, human-in-the-loop
//
// Note: this module only works when a real OpenAI-compatible backend is available.
// When the CLI falls back to g4f (free providers), tools are unavailable, so the
// active agent entry points (cli/flow.js, cli/tui.js) use cli/agent.js + g4f
// instead of this LangGraph graph. This file stays so the web server (server.js)
// and any future LangGraph-native paths keep a real implementation to build on.

import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const _require = require;
const DEFAULT_OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'http://localhost:3001/v1').replace(/\/+$/, '').replace(/\/v1$/, '');
const DEFAULT_OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';

// ── LLM Node ──────────────────────────────────────────────────────────────────
async function llmNode(state, config) {
  const msgs = state.messages || [];
  const sysPrompt = config?.configurable?.system_prompt || '';
  const tools = config?.configurable?.tools || [];
  const modelName = config?.configurable?.model_name || 'auto';
  const maxTokens = config?.configurable?.max_tokens || 4096;
  const provider = config?.configurable?.provider;

  const allMessages = sysPrompt
    ? [new SystemMessage(sysPrompt), ...msgs]
    : [...msgs];

  const baseURL = provider?.url
    ? `${provider.url.replace(/\/+$/, '')}/v1`
    : `${DEFAULT_OPENAI_BASE_URL}/v1`;
  const apiKey = provider?.key || DEFAULT_OPENAI_API_KEY || undefined;

  const llm = new ChatOpenAI({
    modelName,
    configuration: {
      baseURL,
      apiKey,
    },
    temperature: 0.7,
    maxTokens,
    parallelToolCalls: false,
  });

  const invokeOpts = {};
  if (tools.length > 0) invokeOpts.tools = tools;

  const response = await llm.invoke(allMessages, invokeOpts);
  return { messages: [response] };
}

// ── Tool Execution Node ───────────────────────────────────────────────────────
async function toolNode(state, config) {
  const msgs = state.messages || [];
  const executor = config?.configurable?.tool_executor;
  const aiMsg = [...msgs].reverse().find(m => m instanceof AIMessage && m.tool_calls?.length);

  if (!aiMsg || !aiMsg.tool_calls?.length) {
    return { messages: [] };
  }

  const toolResults = [];
  for (const tc of aiMsg.tool_calls) {
    try {
      const args = typeof tc.args === 'string' ? JSON.parse(tc.args) : tc.args;
      let output;
      if (executor && typeof executor === 'function') {
        output = await executor(tc.name, args, {
          sessionId: config?.configurable?.thread_id,
          requestId: config?.configurable?.request_id,
          toolCallId: tc.id,
        });
      } else {
        output = JSON.stringify({ error: `No executor registered for tool: ${tc.name}` });
      }
      const content = typeof output === 'string' ? output : JSON.stringify(output);
      toolResults.push(new ToolMessage({ content, tool_call_id: tc.id, name: tc.name }));
    } catch (e) {
      toolResults.push(new ToolMessage({
        content: JSON.stringify({ error: e.message }),
        tool_call_id: tc.id,
        name: tc.name,
      }));
    }
  }

  return { messages: toolResults };
}

// ── Routing ───────────────────────────────────────────────────────────────────
function routeAfterLLM(state) {
  const msgs = state.messages || [];
  const last = msgs[msgs.length - 1];
  if (last?.tool_calls && last.tool_calls.length > 0) return 'tools';
  return END;
}

// ── Build graph factory ───────────────────────────────────────────────────────
export function buildAgent(config = {}) {
  const {
    systemPrompt = '',
    tools = [],
    modelName = 'auto',
    maxTokens = 4096,
    toolExecutor = null,
    provider = null,
  } = config;

  const graph = new StateGraph(MessagesAnnotation)
    .addNode('llm', (state, cfg) => llmNode(state, {
      ...cfg,
      configurable: { ...cfg?.configurable, system_prompt: systemPrompt, tools, model_name: modelName, max_tokens: maxTokens, tool_executor: toolExecutor, provider },
    }))
    .addNode('tools', (state, cfg) => toolNode(state, {
      ...cfg,
      configurable: { ...cfg?.configurable, tool_executor: toolExecutor },
    }))
    .addEdge(START, 'llm')
    .addConditionalEdges('llm', routeAfterLLM, ['tools', END])
    .addEdge('tools', 'llm');

  return graph.compile({ checkpointer: new MemorySaver(), maxIterations: 10 });
}

export function isActiveToolDispatch(context, sessionId, activeRequestIds) {
  return Boolean(
    context &&
    typeof context === 'object' &&
    !Array.isArray(context) &&
    context.sessionId === sessionId &&
    typeof context.requestId === 'string' &&
    activeRequestIds.has(context.requestId) &&
    typeof context.toolCallId === 'string' &&
    context.toolCallId.length > 0 &&
    context.toolCallId.length <= 256
  );
}

// ── Agent class ───────────────────────────────────────────────────────────────
export class LangGraphAgent {
  constructor(options = {}) {
    this.threadId = options.threadId || 'default';
    this.activeRequestIds = new Set();
    const toolExecutor = options.toolExecutor
      ? async (name, args, context) => {
          if (!isActiveToolDispatch(context, this.threadId, this.activeRequestIds)) {
            throw new Error('Tool execution denied: missing or invalid session approval context');
          }
          return options.toolExecutor(name, args, context);
        }
      : null;
    this.compiled = buildAgent({
      systemPrompt: options.systemPrompt || '',
      tools: options.tools || [],
      modelName: options.modelName || 'auto',
      maxTokens: options.maxTokens || 4096,
      toolExecutor,
      provider: options.provider || null,
    });
    this.characterName = options.characterName || 'agent';
    this.provider = options.provider || null;
  }

  getConfig() {
    return { configurable: { thread_id: this.threadId, provider: this.provider } };
  }

  /** Run one turn — blocks until final text response */
  async run(userInput) {
    const requestId = randomUUID();
    this.activeRequestIds.add(requestId);
    const config = this.getConfig();
    let result;
    try {
      result = await this.compiled.invoke(
        { messages: [new HumanMessage(userInput)] },
        { ...config, configurable: { ...config.configurable, request_id: requestId } }
      );
    } finally {
      this.activeRequestIds.delete(requestId);
    }
    const last = result.messages[result.messages.length - 1];
    return {
      response: last?.content || '(no response)',
      turns: result.messages.filter(m => m instanceof AIMessage).length,
      hasToolCalls: result.messages.some(m => m instanceof AIMessage && m.tool_calls?.length),
    };
  }

  /** Stream: yields { node, data } chunks as they arrive */
  async *stream(userInput) {
    const requestId = randomUUID();
    this.activeRequestIds.add(requestId);
    // LangGraph v1.x: stream() returns a Promise that resolves to an async iterator
    const config = this.getConfig();
    try {
      const streamObj = await this.compiled.stream(
        { messages: [new HumanMessage(userInput)] },
        { ...config, configurable: { ...config.configurable, request_id: requestId } }
      );
      for await (const chunk of streamObj) {
        yield chunk;
      }
    } finally {
      this.activeRequestIds.delete(requestId);
    }
  }

  /** Clear conversation (new thread) */
  clear() {
    this.threadId = `thread_${Date.now()}`;
  }

  /** Get message history */
  getHistory() {
    return this.compiled.getState(this.getConfig())?.messages || [];
  }
}
