import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb, getDb } from '../../db/index.js';
import {
  runAgentTurn, defaultLlmRunner, type LlmRunner, type LlmRunParams,
} from '../../agent/loop.js';
import { MAX_TOOL_RESULT_CHARS } from '../../agent/registry.js';
import { characterRoster } from '../../agent/characters.js';
import type { AgentSessionRow, AgentSseEvent } from '../../agent/types.js';
import type { AgentStreamEvent } from '../../agent/llm.js';
import type { ChatToolCall } from '@swordcli/shared/types.js';

function seedSession(id: string, workdir: string): AgentSessionRow {
  getDb().prepare(`
    INSERT INTO agent_sessions (id, title, workdir, model, system_prompt, max_turns, tool_allow, tool_deny, shell_timeout_ms)
    VALUES (?, 'seed', ?, NULL, NULL, 5, NULL, '[]', 5000)
  `).run(id, workdir);
  return getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(id) as AgentSessionRow;
}

function done(text: string, toolCalls: ChatToolCall[]): AgentStreamEvent {
  return {
    kind: 'done',
    result: { text, toolCalls, modelId: 'stub', platform: 'stub' },
  };
}

/** Stateful stub: each `llm()` call yields exactly one scripted terminal event
 *  and advances the script — mirroring how the real loop calls one LLM turn per
 *  iteration with growing history. */
function makeLlm(script: AgentStreamEvent[]): LlmRunner {
  let call = 0;
  return function* stateful(_params: LlmRunParams): AsyncGenerator<AgentStreamEvent> {
    const ev = script[call] ?? done('done', []);
    call += 1;
    yield ev;
  };
}

function toolCall(id: string, name: string, args: Record<string, unknown>): ChatToolCall {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

describe('agent loop (stub LLM)', () => {
  let workdir: string;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-loop-'));
  });

  it('uses the persona and configured voice for every companion character', async () => {
    const roster = characterRoster();
    expect(roster).toHaveLength(10);
    for (const [index, character] of roster.entries()) {
      const session = seedSession(`loop-character-${index}`, workdir);
      getDb().prepare('UPDATE agent_sessions SET character = ?, voice = ? WHERE id = ?')
        .run(character.id, '', session.id);
      const llm: LlmRunner = async function* (params) {
        const prompt = String(params.messages[0]?.content);
      expect(prompt).toContain('kali-defensive-toolkit');
        expect(prompt).toContain(`Character: ${character.name} — ${character.hint}`);
        expect(prompt).toContain(`- Voice: ${character.voice} (use the speak tool`);
        if (character.systemPrompt) expect(prompt).toContain(character.systemPrompt.slice(0, 8000));
        yield done('character ready', []);
      };
      const result = await runAgentTurn({
        session, userMessage: 'Check persona wiring', signal: new AbortController().signal,
        includeMcp: false, onEvent: () => {}, llm,
      });
      expect(result?.text).toBe('character ready');
    }
  });

  it('exposes installed engineering skills to a shared agent and loads one', async () => {
    const session = seedSession('loop-engineering-skill', workdir);
    let firstPrompt = '';
    let loadedContent = '';
    let calls = 0;
    const llm: LlmRunner = async function* (params) {
      calls++;
      if (calls === 1) {
        firstPrompt = String(params.messages[0]?.content);
        expect(params.tools.some(tool => tool.function.name === 'load_engineering_skill')).toBe(true);
        yield done('', [toolCall('eng-1', 'load_engineering_skill', { name: 'mechatronics-robotics-engineering-suite' })]);
      } else {
        loadedContent = String(params.messages.find(message => message.role === 'tool')?.content);
        yield done('done', []);
      }
    };
    const result = await runAgentTurn({ session, userMessage: 'Design a robot', signal: new AbortController().signal,
      onEvent: () => {}, includeMcp: false, llm });
    expect(result?.text).toBe('done');
    expect(firstPrompt).toContain('mechatronics-robotics-engineering-suite');
    expect(loadedContent).toContain('Mechatronics');
    expect(loadedContent).toContain('directory');
  });

  it('does not advertise engineering skills when their tool is denied', async () => {
    const session = seedSession('loop-engineering-denied', workdir);
    getDb().prepare('UPDATE agent_sessions SET tool_deny = ? WHERE id = ?').run(JSON.stringify(['load_engineering_skill']), session.id);
    let prompt = '';
    const llm: LlmRunner = async function* (params) {
      prompt = String(params.messages[0]?.content);
      expect(params.tools.some(tool => tool.function.name === 'load_engineering_skill')).toBe(false);
      yield done('done', []);
    };
    await runAgentTurn({ session, userMessage: 'hi', signal: new AbortController().signal,
      onEvent: () => {}, includeMcp: false, llm });
    expect(prompt).not.toContain('## Engineering skills');
  });

  it('runs a tool call then produces the final answer, persisting everything', async () => {
    const sessionId = 'loop-1';
    seedSession(sessionId, workdir);
    const session = getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId) as AgentSessionRow;

    const llm = makeLlm([
      done('I will create the file.', [toolCall('call_1', 'write_file', { path: 'out.txt', content: 'from-agent' })]),
      done('Done. Created out.txt.', []),
    ]);

    const events: AgentSseEvent[] = [];
    const summary = await runAgentTurn({
      session,
      userMessage: 'make out.txt',
      signal: new AbortController().signal,
      onEvent: (ev) => events.push(ev),
      approveTool: async () => true,
      includeMcp: false,
      llm,
    });

    expect(summary).not.toBeNull();
    expect(summary!.text).toBe('Done. Created out.txt.');
    expect(summary!.turns).toBe(2);
    expect(summary!.toolCalls).toBe(1);

    // The file was actually written into the sandbox
    expect(fs.readFileSync(path.join(workdir, 'out.txt'), 'utf8')).toBe('from-agent');

    // Event order: start -> tool_call -> tool_result -> start -> done
    const types = events.map((e) => e.type);
    expect(types[0]).toBe('start');
    expect(types).toContain('tool_call');
    expect(types).toContain('tool_result');
    expect(types[types.length - 1]).toBe('done');

    // Persisted history: user first, a tool message present, assistant last
    const db = getDb();
    const rows = db.prepare('SELECT role FROM agent_messages WHERE session_id = ? ORDER BY seq ASC').all(sessionId) as { role: string }[];
    const roles = rows.map((r) => r.role);
    expect(roles[0]).toBe('user');
    expect(roles).toContain('tool');
    expect(roles[roles.length - 1]).toBe('assistant');
  });

  it('stops at max_turns without a final answer', async () => {
    const sessionId = 'loop-2';
    seedSession(sessionId, workdir);
    getDb().prepare('UPDATE agent_sessions SET max_turns = 3 WHERE id = ?').run(sessionId);
    const session = getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId) as AgentSessionRow;

    // Every turn keeps asking for a tool call — never a final answer.
    const llm = makeLlm([
      done('working…', [toolCall('c0', 'list_dir', {})]),
      done('working…', [toolCall('c1', 'list_dir', {})]),
      done('working…', [toolCall('c2', 'list_dir', {})]),
    ]);

    const events: AgentSseEvent[] = [];
    const summary = await runAgentTurn({
      session, userMessage: 'loop', signal: new AbortController().signal,
      onEvent: (ev) => events.push(ev), includeMcp: false, llm,
      approveTool: async () => true,
    });

    expect(summary).not.toBeNull();
    expect(summary!.text).toContain('Reached the maximum of 3');
    expect(summary!.turns).toBe(3);
    expect(events[events.length - 1].type).toBe('done');
  });

  it('feeds tool failures back to the model (recoverable, not a crash)', async () => {
    const sessionId = 'loop-3';
    seedSession(sessionId, workdir);
    const session = getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId) as AgentSessionRow;

    const llm = makeLlm([
      done('', [toolCall('call_esc', 'write_file', { path: '../../escape.txt', content: 'x' })]),
      done('Could not write outside workdir.', []),
    ]);

    const events: AgentSseEvent[] = [];
    const summary = await runAgentTurn({
      session, userMessage: 'try to escape', signal: new AbortController().signal,
      onEvent: (ev) => events.push(ev), includeMcp: false, llm,
      approveTool: async () => true,
    });

    expect(summary).not.toBeNull();
    const toolResult = events.find((e) => e.type === 'tool_result') as { ok: boolean } | undefined;
    expect(toolResult).toBeDefined();
    expect(toolResult!.ok).toBe(false);
    // No escape file was written outside the sandbox
    expect(fs.existsSync(path.join(path.dirname(workdir), 'escape.txt'))).toBe(false);
  });

  it('persists assistant tool_calls JSON so history can be re-hydrated', async () => {
    const sessionId = 'loop-4';
    seedSession(sessionId, workdir);
    const session = getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId) as AgentSessionRow;

    const llm = makeLlm([
      done('', [toolCall('c1', 'list_dir', {})]),
      done('ok', []),
    ]);
    await runAgentTurn({
      session, userMessage: 'x', signal: new AbortController().signal,
      onEvent: () => {}, includeMcp: false, llm,
    });

    const row = getDb().prepare(
      "SELECT * FROM agent_messages WHERE session_id = ? AND role = 'assistant' AND tool_calls IS NOT NULL",
    ).get(sessionId) as { tool_calls: string } | undefined;
    expect(row).toBeDefined();
    const parsed = JSON.parse(row!.tool_calls);
    expect(parsed[0].function.name).toBe('list_dir');
  });

  it('does not execute a mutating tool unless the approval callback grants it', async () => {
    const sessionId = 'loop-approval-denied';
    seedSession(sessionId, workdir);
    const session = getDb().prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId) as AgentSessionRow;
    const target = path.join(workdir, 'denied.txt');
    const events: AgentSseEvent[] = [];

    await runAgentTurn({
      session,
      userMessage: 'write denied.txt',
      signal: new AbortController().signal,
      onEvent: (ev) => events.push(ev),
      approveTool: async () => false,
      includeMcp: false,
      llm: makeLlm([
        done('', [toolCall('denied_call', 'write_file', { path: 'denied.txt', content: 'must not exist' })]),
        done('The write was denied.', []),
      ]),
    });

    expect(fs.existsSync(target)).toBe(false);
    const result = events.find((event) => event.type === 'tool_result');
    expect(result).toMatchObject({ type: 'tool_result', ok: false });
  });

  it('exposes defaultLlmRunner as the router-backed delegation', () => {
    expect(typeof defaultLlmRunner).toBe('function');
    void MAX_TOOL_RESULT_CHARS;
  });
});
