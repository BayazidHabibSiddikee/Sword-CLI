#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { realpath, stat, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { createInterface } from 'node:readline/promises';
import chalk from 'chalk';
import { providerConfig, createRequest, runTurn, loadSession, saveSession, stripThinking } from './agent.js';
import { attemptFallback, fallbackNotice } from './providerFallback.js';
import { createTools, toolDefinitions } from './tools.js';
import { buildSystemPrompt, buildMemoryBlock, g4fDegradedNotice, subagentPrompt, testCommandBlock, KNOWN_PERSONAS } from './prompts.js';
import { detectTestCommand } from './testCommand.js';
import { discoverSkills, buildCompactIndex } from './externalSkills.js';
import { configureSwordBackend, readLocalUnifiedKey } from './backend.js';
import { createSharedClient, recentContext } from './shared.js';
import { resolveModel, listModels } from './model.js';
import { checkFreeModels, getBestFreeModel } from './freeModels.js';
import { RagEngine } from './brain/rag.js';
import { sessions } from './skills/sessions.js';
import { loadMcpConfig } from './mcpConfig.js';
import { runMcpCommand } from './mcpManage.js';
import { runRoutineCommand, loadRoutines } from './routines.js';
import { closeMcpClients, collectMcpDefinitions } from './mcp/dispatch.js';
import { listInstalledSkills } from './skills/store.js';
import { aggregateVotes, formatTeamSummary, parseTeamRounds, TEAM_ROUNDS_DEFAULT } from './team.js';
import * as checkpoints from './checkpoint.js';
import { listProviders } from './providers.js';
import { archiveMessages, archiveHint, parseArchivedCount, HISTORY_THRESHOLD } from './historyArchive.js';
import { projectRequest, degrade, contextBudgetEvent, DEFAULT_BUDGET_TOKENS } from './budget.js';
import { sessionDiff, formatSessionDiff } from './sessionDiff.js';
import { withRetry, classifyError, providerHealth, circuitOpenError } from './providerRetry.js';
import { degradedTurn } from './capability.js';
import { createUsageTracker, estimateTokens } from './usage.js';
import { G4F } from 'g4f';
import {
  cancelMessage, timeoutMessage, toolLine, friendlyError,
  approvePrompt, statusLine, markdownLite, closestCommand,
  banner, safe, thinkingIndicator, initBottomBar, setBottomBar, buildBarText, copyToTerminalClipboard
} from './ui.js';
import { FindingsStore } from './audit/findings.js';
import { scanCodebase } from './audit/codeScanner.js';
import { exportJson } from './audit/export_json.js';
import { exportSarif } from './audit/export_sarif.js';
import { exportMarkdown } from './audit/export_markdown.js';
import { createCommand, registerCommand, findCommand, getCommand, hasCommand, listCommands, formatDescriptionWithSource } from './commands.js';
import { themedBox, themedText, toolCallStart, toolCallResult, spinner, statusBlock, commandList } from './ux.js';
import { selectPersona, selectTeam, loadPersonaPrompt, PERSONA_DOMAINS, rankedDomains } from './persona-router.js';

// ── Register built-in slash commands (OpenClaude command registry pattern) ──
// Each command is registered once at module load. Persona modules register
// their own commands via the same registerCommand() entry point.

registerCommand(createCommand('help', {
  description: 'Show this help menu',
  handler: () => {
    console.log(commandList(listCommands()));
  },
}));
let _replCtx = null;

registerCommand(createCommand('status', {
  description: 'Show session, model, cwd, history count',
  handler: async () => {
    if (!_replCtx) return;
    const { usage, history, values, provider, cwd, shared, grants, getActiveCharacter, projectRequest, toolDefs, contextBudgetTokens } = _replCtx;
    const spend = usage.session();
    const turns = spend.turns || history.filter(m => m.role === 'user').length;
    void turns;
    const projected = projectRequest({ messages: history, tools: toolDefs });
    const percent = Math.min(100, Math.round((projected.tokens / contextBudgetTokens) * 100));
    console.error(statusBlock({
      mode: values.mode,
      model: provider.model,
      cwd,
      session: shared ? shared.id : values.session,
      historyCount: history.length,
      approvals: grants.tools.size,
      persona: getActiveCharacter() || values.persona,
    }));
    console.error(`  context:   ${projected.tokens} / ${contextBudgetTokens} tokens (${percent}%)`);
    try {
      const { sessionDiff, formatSessionDiff } = await import('./sessionDiff.js');
      const diff = await sessionDiff({ cwd, history });
      const formatted = formatSessionDiff(diff);
      if (formatted) console.error(formatted);
    } catch { /* ignore */ }
    console.error('');
  },
}));
registerCommand(createCommand('brain', {
  description: 'Current character info',
  handler: () => {
    if (!_replCtx) return;
    const { history, values, getActiveCharacter, projectRequest, toolDefs, contextBudgetTokens } = _replCtx;
    const projected = projectRequest({ messages: history, tools: toolDefs });
    const percent = Math.min(100, Math.round((projected.tokens / contextBudgetTokens) * 100));
    console.error(`\nWorking Memory & Brain Status:\n  Persona:       ${getActiveCharacter() || values.persona || 'default (coding assistant)'}\n  Mode:          ${values.mode}\n  Context:       ${projected.tokens} / ${contextBudgetTokens} tokens (${percent}%)\n  Memory:        ${history.length} message(s) active\n  Tools/Skills:  ${toolDefs.length} tool(s) in context\n`);
  },
}));
registerCommand(createCommand('audit-export', {
  description: 'Export session findings (authorized-use only)',
  authorizedUseOnly: true,
  domain: 'pentest',
  handler: async (args) => {
    const parts = args.split(/\s+/);
    const fmt = parts.slice(0, 1).join(' ').trim().toLowerCase();
    const outfile = parts.slice(1).join(' ').trim() || null;
    const findings = findingsStore.list();
    let out;
    if (fmt === 'json') out = exportJson(findings, { session: values.session });
    else if (fmt === 'sarif') out = exportSarif(findings, { scope: values.session });
    else if (fmt === 'md' || fmt === 'markdown') out = exportMarkdown(findings, { session: values.session });
    else {
      console.error('\nUsage: /audit-export <json|sarif|md> [outfile]\n');
      return;
    }
    if (!findings.length) {
      console.error('\nNo findings recorded in this session yet.');
      console.error('Starting a workflow does not create a finding; only verified evidence should be recorded.\n');
      return;
    }
    if (outfile) {
      try {
        await mkdir(join(cwd, '.sword'), { recursive: true, mode: 0o700 });
        const fp = join(cwd, '.sword', outfile);
        await writeFile(fp, out, { mode: 0o600 });
        console.error(`\nAudit report written to ${fp} (${Buffer.byteLength(out, 'utf8')} bytes)\n`);
      } catch (e) {
        console.error(`\nFailed to write ${outfile}: ${e instanceof Error ? e.message : e}\n`);
        console.error(out + '\n');
      }
    } else {
      console.error(`\n${out}\n`);
    }
  },
}));
registerCommand(createCommand('pentest', {
  description: 'Authorized penetration test engagement (recon -> scan -> findings -> report)',
  authorizedUseOnly: true,
  domain: 'pentest',
  handler: async (args) => {
    const target = args.trim();
    if (!target) {
      console.error('\nUsage: /pentest <target>\n');
      console.error('Authorized-use only: written permission + defined scope required.');
      return;
    }
    console.error(chalk.red.bold('[authorized-use] ') +
      `Penetration test target: ${target}\n` +
      `  Requires: explicit written permission + defined scope (rules of engagement).\n` +
      `  Confirm you own this target or hold written authorization before proceeding.\n`);
    console.error('No test was run and no finding was recorded. Create a security engagement with written authorization, explicit targets, exclusions, permitted techniques, and a time window before connecting an execution adapter.');
  },
}));
registerCommand(createCommand('recon', {
  description: 'Authorized reconnaissance and attack-surface mapping',
  authorizedUseOnly: true,
  domain: 'pentest',
  handler: async (args) => {
    const target = args.trim();
    if (!target) {
      console.error('\nUsage: /recon <target>\n');
      console.error('Authorized-use only: written permission + defined scope required.');
      return;
    }
    console.error(chalk.red.bold('[authorized-use] ') +
      `Reconnaissance target: ${target}\n` +
      `  Requires: explicit written permission + defined scope.\n` +
      `  Passive recon only unless explicit active-testing authorization is granted.\n`);
    console.error('No reconnaissance was run and no finding was recorded. Reconnaissance adapters must validate an active engagement before execution.');
  },
}));
registerCommand(createCommand('scan', {
  description: 'Authorized vulnerability scan; records findings to session',
  authorizedUseOnly: true,
  domain: 'pentest',
  handler: async (args) => {
    const target = args.trim();
    if (!target) {
      console.error('\nUsage: /scan <target>\n');
      console.error('Authorized-use only: written permission + defined scope required.');
      return;
    }
    console.error(chalk.red.bold('[authorized-use] ') +
      `Vulnerability scan target: ${target}\n` +
      `  Requires: explicit written permission + defined scope + rate limits.\n` +
      `  Scan only targets you own or are contracted to test.\n`);
    console.error('No vulnerability scan was run and no finding was recorded. Scanning is not implemented by this command yet; do not treat this as a completed assessment.');
  },
}));

registerCommand(createCommand('code-audit', {
  description: 'Run a local, read-only source-code security audit',
  handler: async (args = '') => {
    const baseCwd = _replCtx?.cwd;
    if (!baseCwd) {
      console.error('Code audit is available after the SwordCLI session has initialized.');
      return;
    }
    const tokens = String(args).match(/"[^"]*"|'[^']*'|\\S+/g) || [];
    let outputName = null;
    const targetParts = [];
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      if (token === '--out') {
        outputName = tokens[++index] || null;
      } else if (token.startsWith('--out=')) {
        outputName = token.slice(6);
      } else {
        targetParts.push(token.replace(/^["']|["']$/g, ''));
      }
    }
    const targetPath = targetParts.join(' ').trim() || '.';
    try {
      const report = await scanCodebase(resolve(baseCwd, targetPath));
      console.log(chalk.bold('\nSwordCLI Local Code Audit'));
      console.log(`  Files scanned: ${report.scannedFiles} / ${report.visitedFiles} candidate files`);
      console.log(`  Findings: ${report.summary.findings}  |  Critical: ${report.summary.bySeverity.critical}  High: ${report.summary.bySeverity.high}  Medium: ${report.summary.bySeverity.medium}  Low: ${report.summary.bySeverity.low}`);
      if (!report.findings.length) {
        console.log(chalk.green('  No configured heuristic patterns matched.'));
      } else {
        for (const item of report.findings.slice(0, 60)) {
          const severity = item.severity.toUpperCase().padEnd(8);
          const line = `  [${severity}] ${item.id} ${item.file}:${item.line} — ${item.title}`;
          console.log(item.severity === 'critical' || item.severity === 'high'
            ? chalk.red(line)
            : item.severity === 'medium' ? chalk.yellow(line) : chalk.gray(line));
          console.log(`           ${item.evidence}`);
        }
        if (report.findings.length > 60) console.log(`  ... ${report.findings.length - 60} additional finding(s) omitted from terminal output.`);
      }
      if (outputName) {
        const safeName = basename(outputName).replace(/[^a-zA-Z0-9._-]/g, '_');
        if (!safeName || safeName === '.' || safeName === '..') throw new Error('Invalid report filename');
        const directory = join(baseCwd, '.sword');
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const reportPath = join(directory, safeName.endsWith('.json') ? safeName : safeName + '.json');
        await writeFile(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });
        console.log(chalk.green(`\n  Report saved: ${reportPath}`));
      }
      console.log(chalk.gray('\n  Heuristic review only. Verify findings manually; this is not a penetration test.'));
      console.log(chalk.gray(`  Skipped: ${JSON.stringify(report.skipped)}\n`));
    } catch (error) {
      console.error(chalk.red(`Code audit failed: ${error instanceof Error ? error.message : String(error)}`));
    }
  },
}));


// ── RAG + Session singletons ───────────────────────────────────────────────────
const __dirname = import.meta.dirname; // Node ≥20.6; safe in this project
const ragDbPath = join(__dirname, 'brain', 'rag.db');
const ragDb = new RagEngine(ragDbPath);
let localSessionHistory = [];   // messages loaded from --session file at startup

// ── Context budget ────────────────────────────────────────────────────────────
// Every provider request is measured with the deterministic chars/4 estimate from
// cli/budget.js and, when it does not fit, degraded — oldest whole turns dropped
// first, tool pairs kept together, the current input pinned — instead of hitting
// the old fixed-size cliff and dying. SWORD_BUDGET_TOKENS (a positive integer)
// overrides the default ceiling, mainly so tests can drive the degrade path.
const contextBudgetTokens = (() => {
  const fromEnv = Number(process.env.SWORD_BUDGET_TOKENS);
  return Number.isSafeInteger(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_BUDGET_TOKENS;
})();
// Prepended as a system message to any request that had to be degraded, so the
// model knows context went missing instead of assuming the session just started.
// It is request-local only: loadSession() rejects any role outside
// user/assistant/tool, so writing it into the persisted history would make the
// session unloadable on resume.
const CONTEXT_NOTICE = '[Context limit reached — oldest turns dropped. Use /status to see the current budget.]';

/**
 * Replace a live array's CONTENT without rebinding it. `history` is a const on
 * purpose: aliases such as `prior` inside turn() and the shared session's message
 * list observe the same array, so every history update must mutate in place.
 */
function replaceAll(target, next) {
  if (next === target) return; // already the same live array (shared-session alias)
  const items = Array.isArray(next) ? next : [];
  target.length = 0;
  for (const item of items) target.push(item);
}

// ── External-skill index (module-level cache, invalidated on cwd change) ──────
let _skillCache = null;
let _skillCacheCwd = '';
let _skillBlock = '';
async function ensureSkillBlock(cwd) {
  if (_skillCache && _skillCacheCwd === cwd) return;
  _skillCacheCwd = cwd;
  try {
    const skills = await discoverSkills();
    _skillBlock = buildCompactIndex(skills) || '';
    _skillCache = skills;
  } catch { _skillBlock = ''; _skillCache = []; }
}

// ── Custom providers ───────────────────────────────────────────────────────────
// A custom provider is opt-in only. It is used when the caller explicitly names one
// of its models via --model; with no (or an unknown) model hint we deliberately return
// null so the configured local backend stays in charge. Falling back to "the last
// provider in the file" would silently hijack every default run — e.g. a stale
// .sword/providers.json entry would send all traffic to a dead URL and force g4f.
export async function resolveCustomProvider(modelHint, fallbackOnly) {
  if (fallbackOnly) return null;
  if (!modelHint) return null;
  const custom = listProviders();
  if (!custom.length) return null;
  const hint = String(modelHint).toLowerCase();
  let match = custom.find(
    p => p.model && p.model.toLowerCase() === hint
      || p.name && p.name.toLowerCase() === hint
      || p.id && p.id.toLowerCase() === hint
  );
  if (!match) {
    if (hint.includes(':free') || hint.startsWith('meta-llama/') || hint.startsWith('qwen/') || hint.startsWith('deepseek/')) {
      match = custom.find(p => p.name?.toLowerCase() === 'openrouter' || p.baseUrl?.includes('openrouter.ai'));
    } else if (hint.startsWith('agnes-') || hint.includes('bynara')) {
      match = custom.find(p => p.name?.toLowerCase() === 'bynara' || p.baseUrl?.includes('bynara.id'));
    } else if (hint.startsWith('gemini-')) {
      match = custom.find(p => p.name?.toLowerCase() === 'google' || p.baseUrl?.includes('generativelanguage.googleapis.com'));
    } else if (hint.includes('groq') || hint.startsWith('llama-3.3-70b-versatile')) {
      match = custom.find(p => p.name?.toLowerCase() === 'groq' || p.baseUrl?.includes('groq.com'));
    } else if (hint.includes('cerebras') || hint.startsWith('llama3.3-70b')) {
      match = custom.find(p => p.name?.toLowerCase() === 'cerebras' || p.baseUrl?.includes('cerebras.ai'));
    } else if (hint.includes('mistral')) {
      match = custom.find(p => p.name?.toLowerCase() === 'mistral' || p.baseUrl?.includes('mistral.ai'));
    } else if (hint.includes('freemodel') || hint.startsWith('claude-')) {
      match = custom.find(p => p.name?.toLowerCase() === 'freemodel' || p.baseUrl?.includes('freemodel.dev'));
    }
  }
  if (!match) return null;
  return { url: match.baseUrl, key: match.apiKey, model: modelHint || match.model || 'auto' };
}

// ── g4f direct request (no backend needed) ────────────────────────────────────
let g4fClient = null;
function createG4fRequest(tools, signal, onToken) {
  g4fClient ??= new G4F();
  return async messages => {
    // g4f doesn't support tools, so strip tool_calls and convert to plain text
    const plainMessages = messages.map(m => ({
      role: m.role === 'tool' ? 'assistant' : m.role,
      content: m.content || (m.tool_calls ? '[Tool call results omitted]' : '')
    })).filter(m => m.content);
    const result = await g4fClient.chatCompletion(plainMessages, {
      model: 'gpt-4o-mini',
    });
    const text = typeof result === 'string' ? result : result?.content ?? result?.text ?? result?.message?.content ?? '';
    return { choices: [{ message: { role: 'assistant', content: text || 'No response from g4f' } }] };
  };
}

// Character brain modules for team-mode round-robin
const TEAM_CHARACTERS = ['bayazid', 'preta', 'shafiqul', 'himel', 'sarim', 'selim', 'rishad', 'mohammad', 'apurbo', 'kiam', 'sabbir', 'salif', 'ratul', 'abdullah', 'limon'];
const WRITER_CHARACTERS = ['bayazid', 'preta', 'abdullah'];
// Three character ids do not match their module filenames, so resolve by prefix
// instead of guessing `${char}.js` — the old guess silently imported nothing and
// `catch {}` swallowed it, making --team a no-op that still cost 13 LLM calls.
async function brainPrompt(charName) {
  const dir = join(__dirname, 'brain');
  let entries = [];
  try { entries = await readdir(dir); } catch { return null; }
  const stem = charName.replace(/_.*$/, '');
  const file = entries.find(name => name.endsWith('.js') && (name === `${charName}.js` || name.startsWith(`${stem}_`) || name.startsWith(`${charName}_`)));
  if (!file) return null;
  const mod = await import(join(dir, file));
  return mod.SYSTEM_PROMPT || null;
}

/** Dynamically resolve character names from characters/ directories, falling back to TEAM_CHARACTERS */
export function resolveCharacterNames(cwd = process.cwd()) {
  const names = new Set(TEAM_CHARACTERS);
  const searchDirs = [
    join(cwd, 'characters'),
    join(cwd, '.sword', 'characters'),
    join(__dirname, '..', 'characters')
  ];
  for (const dir of searchDirs) {
    try {
      if (existsSync(dir)) {
        const entries = readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isFile()) {
            const base = entry.name.replace(/\.[^.]+$/, '');
            if (base) names.add(base);
          } else if (entry.isDirectory()) {
            names.add(entry.name);
          }
        }
      }
    } catch { }
  }
  return Array.from(names);
}

/** Build autocompletion entries for readline tab-completion */
export function buildCompletions(cwd = process.cwd()) {
  const completions = new Set();
  // Slash commands
  const slashCommands = [
    'help', 'clear', 'status', 'team', 'models', 'provider',
    'rag', 'web', 'download', 'scrape', 'undo', 'session',
    'history', 'brain', 'model', 'character', 'exit', 'quit',
    'routine', 'tasks'
  ];
  for (const cmd of slashCommands) completions.add(`/${cmd}`);
  
  // Routine subcommands
  const routineSubs = ['add', 'list', 'remove', 'schedule', 'run', 'help'];
  for (const sub of routineSubs) completions.add(`/routine ${sub}`);
  
  // Team subcommands
  const teamSubs = ['list', 'add', 'remove'];
  for (const sub of teamSubs) completions.add(`/team ${sub}`);
  
  // Character switching: dynamically resolve character names from characters/
  try {
    const chars = resolveCharacterNames(cwd);
    for (const char of chars) {
      const name = typeof char === 'string' ? char : char?.name;
      if (name) completions.add(`/character ${name}`);
    }
  } catch { }
  
  // Routine names
  try {
    const routines = loadRoutines({ cwd });
    for (const r of routines.routines) {
      completions.add(`/routine run ${r.name}`);
      completions.add(`/routine schedule ${r.name}`);
      completions.add(`/routine remove ${r.name}`);
    }
  } catch { }
  
  // Model names
  try {
    const models = typeof listModels === 'function' ? listModels() : [];
    for (const m of models) {
      const name = typeof m === 'string' ? m : (m?.id || m?.name);
      if (name) completions.add(`/model ${name}`);
    }
  } catch { }
  
  return Array.from(completions).sort();
}

/** Complete local filesystem paths for readline tab-completion */
export function resolvePathCompletions(line, cwd = process.cwd()) {
  const match = line.match(/(?:^|\s)([\.\/~][^\s]*)$/);
  if (!match) return null;
  const token = match[1];
  const linePrefix = line.slice(0, line.length - token.length);

  const isHome = token.startsWith('~');
  const homedir = process.env.HOME || '/';
  const expandedToken = isHome ? join(homedir, token.slice(1)) : token;

  let searchDir;
  let partialBase;
  if (token.endsWith('/') || token.endsWith('\\')) {
    searchDir = resolve(cwd, expandedToken);
    partialBase = '';
  } else {
    searchDir = resolve(cwd, dirname(expandedToken));
    partialBase = basename(expandedToken);
  }

  try {
    if (!existsSync(searchDir)) return null;
    const entries = readdirSync(searchDir, { withFileTypes: true });
    const hits = [];
    const dirPrefix = token.slice(0, token.length - partialBase.length);
    for (const e of entries) {
      if (partialBase && !e.name.startsWith(partialBase)) continue;
      const suffix = e.isDirectory() ? '/' : '';
      hits.push(linePrefix + dirPrefix + e.name + suffix);
    }
    return hits.length ? hits.sort() : null;
  } catch {
    return null;
  }
}

const HELP = `SwordCLI — engineering & cybersecurity command center
Usage: sword [OPTIONS] | sword SUBCOMMAND

OPTIONS
  --prompt, -p TEXT   Run one task non-interactively
  --cwd DIR           Project directory (default: current dir)
  --session NAME      Save/resume a local session in .sword/NAME.json
  --continue, -c      Import/resume most recently modified local session
  --mode MODE         Domain mode — sets active skills + system context:
                        dev        coding, git, code-security (default)
                        security   network-recon, web-security, forensics, exploit-dev
                        sysadmin   Linux admin, docker, kubectl, ansible
                        embedded   ESP32/STM32, kicad-engineer, mechatronics
                        robotics   ROS2, kinematics, Gazebo, mechatronics
                        design     kicad-engineer, mechanical-design-dfm, FreeCAD
                        iot        MQTT, BLE, serial, ESP32/ESP-IDF
                        marketing-video  scripts, storyboards
                      Aliases: pentest=security · devops=sysadmin · esp32=embedded
                               ros=robotics · pcb=design · wireless=iot
  --persona NAME      Character persona (bayazid, preta, rishad, …)
  --model NAME        Pin a model (default: strongest available)
  --free              Auto-select best free model
  --team              Enable round-robin team mode (all agents deliberate)
  --team-rounds N     Deliberation rounds 1–5 (default 1)
  --shared            Force a backend session (local backend is shared by default)
  --shared-session ID Resume an existing web/TUI agent session by ID
  --local             Force a local-only session (no web sync)
  --json              One-shot JSON output (requires --prompt)
  --version, -v       Print version
  --help, -h          Show this help

SUBCOMMANDS
  sword doctor                 Diagnose local stack; prints exact fix steps
  sword up / down / status     Start/stop/check the local backend stack
  sword tui                    Character Flow multi-agent TUI (no stack needed)
  sword mcp add|remove|list|test|show   Manage MCP server connections
  sword routine add|list|run|schedule   Schedule recurring agent tasks
  sword web                    Start the web UI (:3366)
  sword logs                   Tail backend logs
  sword --help                 Show this text

INTERACTIVE COMMANDS (type inside sword> prompt)
  /mode [name]        Show all modes / switch mode live
  /model [name]       Show models / switch model
  /team [on|off|list|add|remove|auto]  Team mode management
  /copy [last|session|TEXT]  Copy last reply / session id / text to clipboard
  /web                Open web UI (starts it if not running)
  /status             Session, model, context budget, MCP, skills
  /clear              Clear conversation history
  /undo               Roll back last turn's file changes
  /provider [add|remove|list]  Manage custom providers
  /session / /history / /brain  Session info, message log, persona info
  /character [name]   Switch character persona
  /routine …          Manage scheduled tasks
  /pentest /recon /scan /audit-export  Security workflow (authorized use only)
  /freemodels / /freemodel  Browse and switch free models
  /exit / /quit       Exit (also Ctrl+D)

POWER TOOLS (use naturally in prompts — each requires approval)
  write_file / edit_file / apply_patch   File operations
  run_command                            Shell execution
  web_search        PixelRAG → Chromium → DuckDuckGo (no key needed)
  pixelrag_capture  Screenshot a URL as tiles (requires PixelRAG)
  task              Spawn a parallel read-only sub-agent
  save_to_rag       Add content to the knowledge base
  read_pdf          Extract text from PDF

SKILLS (auto-loaded from cli/skills/ — load with /mode or via prompt)
  code-security          semgrep · gitleaks · trivy · shellcheck · gh-audit · ansible-audit
  network-recon          nmap · whois · dig · traceroute · arp-scan
  web-security           nikto · httpx · sslscan · ffuf · WhatWeb
  forensics-ir           exiftool · binwalk · yara · sha256sum · strings
  reverse-engineering    ghidra/r2 · checksec · objdump · nm
  exploit-dev            GDB · pwntools · cyclic · searchsploit · ROPgadget
  sysadmin               systemctl · journalctl · ss · lsof · strace
  devops-cloud           docker · compose · kubectl · gh · ansible
  iot-wireless           MQTT · bluetoothctl · serial/minicom · Wi-Fi
  embedded-stm32-esp32   PlatformIO · esptool · OpenOCD · avrdude · serial
  kicad-engineer         KiCad PCB · schematic · DRC/ERC · Gerbers · BOM · STEP
  mechatronics-robotics  PID · DH kinematics · ROS2 · URDF · Gazebo
  mechanical-design-dfm  FreeCAD CAD · DFMA · tolerances · 3D print · STEP/STL
  documentation-architect  READMEs · ADRs · runbooks
  unslop-anything        UI/UX review and fix (mobile + web)

CONFIGURATION
  OPENAI_BASE_URL / OPENAI_API_KEY / OPENAI_MODEL
  SWORDCLI_BASE_URL / SWORDCLI_TOKEN
  SWORD_MODEL          Pin a model for all sessions
  SWORD_PERSONA        Default persona (same as --persona)
  PIXELRAG_SEARCH_URL  PixelRAG search endpoint (default :30001)
  PIXELRAG_DIR         PixelRAG install path
  SWORD_CHROMIUM       Override chromium binary path

Every file edit and command requires approval (y once · a always · A all · N deny).
Commands are NOT sandboxed. Project content is sent to your chosen provider.
`;

async function main() {
  // `doctor` and `mcp` subcommands dispatch before parseArgs so they never
  // require a prompt or spin up the agent.
  //
  // `doctor` diagnoses the LOCAL STACK (ports, DB tokens, model catalog) which the
  // launcher owns, so flow.js forwards to `sword.mjs doctor` — identical behaviour
  // to `sword doctor` without re-implementing the stack checks in the agent.
  const argv = process.argv.slice(2);
  if (argv[0] === 'doctor') {
    const { spawnSync } = await import('node:child_process');
    const launcher = join(__dirname, '..', 'sword.mjs');
    const res = spawnSync(process.execPath, [launcher, 'doctor'], { stdio: 'inherit' });
    process.exitCode = res.status ?? (res.error ? 1 : 0);
    return;
  }
  // `mcp` manages and connects MCP servers without launching the agent (or the
  // stack). It parses its own argv and returns an exit code, so a pure `sword mcp ...`
  // never spins up ollama/api/backend/web or needs a TTY.
  if (argv[0] === 'mcp') {
    const code = await runMcpCommand(argv);
    if (code !== 0) process.exitCode = code;
    return;
  }
  // `routine` manages standing, scheduled tasks (definitions, scheduling, and
  // headless runs). Pure management subcommands need no TTY; `run` is a
  // headless, read-only one-shot turn.
  if (argv[0] === 'routine') {
    const code = await runRoutineCommand(argv);
    if (code !== 0) process.exitCode = code;
    return;
  }
  if (argv[0] === 'help') {
    console.log(HELP);
    return;
  }
  if (argv[0] === 'version') {
    try {
      const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
      console.log(pkg.version || '1.0.0');
    } catch {
      console.log('1.0.0');
    }
    return;
  }
  const { values } = parseArgs({ options: {
    prompt: { type: 'string', short: 'p' }, cwd: { type: 'string' },
    model: { type: 'string' }, session: { type: 'string' }, mode: { type: 'string', default: 'coding' },
    persona: { type: 'string' },
    free: { type: 'boolean' },
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'v' },
    shared: { type: 'boolean' }, local: { type: 'boolean' }, 'shared-session': { type: 'string' }, 'import-session': { type: 'string' },
    team: { type: 'boolean' }, 'team-rounds': { type: 'string', default: '1' },
    continue: { type: 'boolean', short: 'c' },
  } });

  // -c / --continue: resume the most recently modified session in .sword/
  // Use process.cwd() here — `cwd` (the realpath-resolved version) is declared later.
  if (values.continue && !values.session) {
    const swordDir = join(values.cwd ? values.cwd : process.cwd(), '.sword');
    try {
      const files = readdirSync(swordDir)
        .filter(f => f.endsWith('.json') && !f.startsWith('.') && f !== 'providers.json' && f !== 'mcp.json')
        .map(f => ({ name: f.replace(/\.json$/, ''), mtime: statSync(join(swordDir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      if (files.length) {
        values.session = files[0].name;
        console.error(chalk.dim(`  resuming session: ${values.session}`));
      } else {
        console.error(chalk.dim('  no saved sessions found — starting fresh'));
      }
    } catch { /* .sword dir doesn't exist yet, start fresh */ }
  }
  if (values.help) { console.log(HELP); return; }
  if (values.version) {
    try {
      const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
      console.log(pkg.version || '1.0.0');
    } catch {
      console.log('1.0.0');
    }
    return;
  }
  if (values.json && !values.prompt) throw new Error('--json requires --prompt');
  if (values.prompt !== undefined && !values.prompt.trim()) throw new Error('Prompt must not be empty');

  // ── Domain modes (from architecture diagram) ─────────────────────────────
  const MODE_ALIASES = {
    // security / hacking / pentest
    security: 'security', cyber: 'security', pentest: 'security', hacking: 'security', hack: 'security', ctf: 'security',
    // sysadmin / devops / ops
    sysadmin: 'sysadmin', linux: 'sysadmin', devops: 'sysadmin', ops: 'sysadmin', admin: 'sysadmin', server: 'sysadmin',
    // dev / coding
    dev: 'dev', development: 'dev', code: 'dev', coding: 'dev', software: 'dev', programming: 'dev',
    // embedded / firmware / hardware
    embedded: 'embedded', firmware: 'embedded', arduino: 'embedded', esp32: 'embedded', stm32: 'embedded', mcu: 'embedded',
    // robotics / ros
    robotics: 'robotics', ros: 'robotics', robot: 'robotics', ros2: 'robotics', mechatronics: 'robotics',
    // design / electronics / kicad / freecad / cad
    design: 'design', electronics: 'design', kicad: 'design', pcb: 'design', freecad: 'design', cad: 'design', mechanical: 'design', hardware: 'design',
    // iot / wireless / mqtt / ble
    iot: 'iot', wireless: 'iot', mqtt: 'iot', ble: 'iot', bluetooth: 'iot', radio: 'iot',
    // marketing-video
    'marketing-video': 'marketing-video', video: 'marketing-video', marketing: 'marketing-video',
  };

  const DOMAIN_MODES = {
    security: {
      skillDomains: ['pentest'],
      banner: '🛡  Security — network-recon · web-security · forensics-ir · code-security · exploit-dev · reverse-engineering',
      systemExtra: 'You are in Security Mode. Load and apply these skills first: network-recon (nmap/whois/dig), web-security (nikto/httpx/sslscan/ffuf), forensics-ir (exiftool/binwalk/yara), code-security (semgrep/gitleaks/trivy), exploit-dev (GDB/pwntools/searchsploit), reverse-engineering (ghidra/r2/checksec). Every active/offensive action requires explicit written authorization from the target owner. For passive recon (whois, DNS lookups) no special auth is required. Always explain findings clearly.',
    },
    sysadmin: {
      skillDomains: ['linux'],
      banner: '🐧  SysAdmin — sysadmin · devops-cloud · docker · kubectl · ansible · systemctl · journalctl',
      systemExtra: 'You are in SysAdmin/DevOps Mode. Apply skills: sysadmin (systemctl/journalctl/ss/lsof/strace), devops-cloud (docker/compose/kubectl/gh/ansible). Focus on Linux administration, service management, container orchestration, CI/CD, infrastructure automation, and log analysis.',
    },
    dev: {
      skillDomains: ['general'],
      banner: '💻  Dev — coding · git · code-security · documentation-architect · unslop-anything · web-design-craft',
      systemExtra: 'You are in Development Mode. Apply skills: code-security (semgrep/gitleaks/trivy), documentation-architect (READMEs/ADRs/runbooks), unslop-anything (UI review/fix). Focus on code quality, architecture, debugging, testing, security review, and clean documentation.',
    },
    embedded: {
      skillDomains: ['embedded', 'mechatronics'],
      banner: '🔧  Embedded — embedded-stm32-esp32 · mechatronics-robotics · kicad-engineer · iot-wireless · serial',
      systemExtra: 'You are in Embedded Systems Mode. Apply skills: embedded-stm32-esp32-firmware-architect (STM32/ESP32/Arduino/PlatformIO/esptool), kicad-engineer (PCB/schematic/DRC/ERC/Gerbers), mechatronics-robotics-engineering-suite (PID/kinematics/ROS2), iot-wireless (MQTT/BLE/serial/minicom). For hardware files: generate real KiCad S-expressions (.kicad_pcb/.kicad_sch), real FreeCAD Python scripts (.FCStd), and real STEP exports. Never generate stub placeholder files.',
    },
    robotics: {
      skillDomains: ['embedded', 'mechatronics'],
      banner: '🤖  Robotics — mechatronics-robotics · ROS2 · Gazebo · kinematics · sensors · iot-wireless',
      systemExtra: 'You are in Robotics Mode. Apply skills: mechatronics-robotics-engineering-suite (ROS2/URDF/kinematics/Gazebo/colcon/MoveIt2), iot-wireless (sensors/MQTT/BLE), embedded-stm32-esp32-firmware-architect (embedded integration). Focus on ROS 2 node architecture, URDF models, motion planning, sensor integration, PID control, and real robot debugging.',
    },
    design: {
      skillDomains: ['embedded', 'mechatronics'],
      banner: '📐  Design — kicad-engineer · mechanical-design-dfm · freecad · pcb-layout · 3d-print · step-export',
      systemExtra: 'You are in Design/Electronics Mode. Apply skills: kicad-engineer (full PCB workflow: schematic → layout → DRC/ERC → Gerbers → BOM → STEP 3D model), mechanical-design-dfm (FreeCAD parametric CAD, DFMA tolerances, snap-fits, 3D printing). Generate real, openable files: KiCad files must use valid S-expression format, FreeCAD files must use the Python scripting API or FreeCAD document format. For 3D models produce real STEP/STL/FCStd files using FreeCAD headless Python.',
    },
    iot: {
      skillDomains: ['embedded'],
      banner: '📡  IoT — iot-wireless · MQTT · BLE · serial · embedded-stm32-esp32 · sensors',
      systemExtra: 'You are in IoT/Wireless Mode. Apply skills: iot-wireless (MQTT/mosquitto/bluetoothctl/serial/minicom/tio/Wi-Fi), embedded-stm32-esp32-firmware-architect (ESP32/ESP8266/ESP-IDF/MicroPython). Focus on IoT device communication, wireless protocols, sensor integration, serial debugging, and MQTT broker configuration. Only test devices and networks you own.',
    },
    'marketing-video': {
      skillDomains: [],
      banner: '🎬  Marketing Video — scripts · storyboards · production planning',
      systemExtra: 'You are in Marketing Video Mode. Focus on video scripts, storyboards, shot lists, production timelines, and audience engagement strategy.',
    },
  };

  const resolvedMode = MODE_ALIASES[values.mode?.toLowerCase()] ?? values.mode ?? 'dev';
  const domainConfig = DOMAIN_MODES[resolvedMode];
  if (!domainConfig && !['coding', 'dev', 'marketing-video'].includes(resolvedMode)) {
    throw new Error(`Unknown mode: ${values.mode}. Available: ${Object.keys(MODE_ALIASES).filter(k => MODE_ALIASES[k] === k).join(', ')}`);
  }
  // Normalise values.mode so the rest of the code (session mode, banner) uses canonical name
  values.mode = resolvedMode === 'dev' ? 'coding' : resolvedMode; // keep 'coding' for legacy compat
  if (domainConfig?.banner && process.stderr.isTTY) {
    console.error(chalk.dim(`  ${domainConfig.banner}`));
  }
  // Only `bayazid` has a persona prompt; anything else is not silent — warn and fall
  // back to the neutral default so `--persona salif` can't masquerade as working.
  if (values.persona && !KNOWN_PERSONAS.includes(values.persona.toLowerCase())) {
    console.error(`[sword] unknown persona "${values.persona}" — available: ${KNOWN_PERSONAS.join(', ')}. Using the neutral default.`);
    values.persona = undefined;
  }
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
  // initBottomBar is called AFTER the banner animation finishes (see below)
  // so the scroll region reservation doesn't interfere with the animation.
  if (!values.prompt && !interactive) throw new Error('Non-interactive usage requires --prompt TEXT');
  if (values.prompt !== undefined && !values.prompt.trim()) throw new Error('Prompt must not be empty');
  const cwd = await realpath(values.cwd || process.cwd());
  if (!(await stat(cwd)).isDirectory()) throw new Error('--cwd must be a directory');
  if (values.local && (values['shared-session'] || values['import-session'])) throw new Error('--local cannot be combined with shared-session or import-session');
  if (values.local && values.shared) throw new Error('--local and --shared are mutually exclusive; choose one session mode');
  let swordEnv;
  let useG4f = false;
  // Session-scoped approval grants. Approving once per write made a single task cost
  // ~20 keystrokes, which trained people to type blind. Never persisted to disk.
  const grants = { tools: new Set(), deniedTools: new Set() };
  const grantTool = tool => { if (tool) grants.tools.add(tool); };
  const grantAll = () => { for (const t of ['write_file', 'edit_file', 'run_command', 'save_to_rag']) grants.tools.add(t); };
  // Kept so /undo can reach the checkpoint of the most recent turn.
  let lastExecute = null;
  // Session-scoped team consensus, surfaced by /status. Declared here (not inside
  // turn()) because /status reads it from a different scope; without this binding
  // the assignment inside turn() throws a ReferenceError in ESM strict mode and the
  // whole turn silently degrades to the offline fallback.
  let lastTeamAggregate = null;
  // Bind cwd once: the checkpoint module keeps `cwd` explicit (so it stays testable
  // outside a repo) while the tool layer wants a bare `create(label)` callback.
  const checkpointApi = {
    create: label => checkpoints.create(cwd, label),
    restore: snap => checkpoints.restore(cwd, snap)
  };
  try {
    swordEnv = await configureSwordBackend(process.env, readLocalUnifiedKey, { allowSilentFallback: true });
    useG4f = swordEnv._swordG4fFallback === true;
  } catch (err) {
    if (!interactive) throw err;
    useG4f = true;
    swordEnv = { ...process.env, _swordG4fFallback: true, _swordG4fReason: err?.message ?? String(err) };
  }
  if (useG4f && interactive) {
    const reason = swordEnv?._swordG4fReason ? ` (${swordEnv._swordG4fReason})` : '';
    console.error(`[SwordCLI] No Sword backend detected${reason} — using g4f (free) as provider.\n`);
  }
  const teamRounds = parseTeamRounds(values['team-rounds']);
  if (values.free && !values.model) {
    try {
      const freeModel = await getBestFreeModel();
      if (freeModel) values.model = freeModel;
    } catch {}
  }
  const customProvider = await resolveCustomProvider(values.model, useG4f);
  const config = useG4f ? { url: '', key: '', model: 'auto' } : (customProvider || providerConfig(swordEnv));
  // Session persistence is independent of the model provider. A local agent API
  // can store the transcript even when the TUI temporarily uses the free fallback.
  const explicitSessionBase = swordEnv.SWORDCLI_SESSION_BASE_URL || process.env.SWORDCLI_SESSION_BASE_URL;
  const sessionBaseUrl = explicitSessionBase || swordEnv.SWORDCLI_BASE_URL || process.env.SWORDCLI_BASE_URL
    || `http://127.0.0.1:${process.env.SWORD_BACKEND_PORT || process.env.SWORD_WEB_PORT || '3553'}/v1`;
  const sessionConfig = {
    url: sessionBaseUrl,
    key: process.env.SWORDCLI_SESSION_TOKEN || swordEnv.SWORDCLI_TOKEN || process.env.SWORDCLI_TOKEN || '',
  };
  let localAgentBackend = false;
  try {
    const backendUrl = new URL(sessionConfig.url);
    localAgentBackend = backendUrl.protocol === 'http:'
      && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(backendUrl.hostname)
      && (Boolean(explicitSessionBase) || ['3553', '3101', String(process.env.SWORD_BACKEND_PORT || '3553')].includes(backendUrl.port));
  } catch { /* no valid shared-session backend configured */ }
  let useShared = !values.local && (values.shared || Boolean(values['shared-session']) || (localAgentBackend && (!values.session || values.continue) && (!values['import-session'] || values.continue)));
  if (useShared && values.continue && values.session && !values['shared-session']) {
    values['import-session'] = values.session;
    values.session = undefined;
  }
  if ((useShared && values.session) || (values['import-session'] && ((!values.shared && !values.continue) || values['shared-session']))) {
    throw new Error('Use --import-session NAME with --shared to copy a local session, not --session');
  }
  // Prefer a strong tool-capable model over the backend's balanced auto-routing.
  const selectedModel = useG4f ? 'auto' : await resolveModel(config, values.model);
  let client = useShared ? createSharedClient(sessionConfig) : null;
  let shared = null;
  if (client) {
    // A backend that is down, restarted without the shared routes or holding a
    // stale token must not kill the session at startup: degrade to a local one.
    try {
      shared = values['shared-session'] ? await client.getSession(values['shared-session']) :
        await client.createSession({ title: values['import-session'] || 'SwordCLI session', workdir: cwd, mode: values.mode, model: selectedModel });
      if (shared && shared.workdir !== cwd) throw new Error(`Shared session belongs to another workspace. Restart with --cwd ${safe(shared.workdir)}`);
      if (shared && values['import-session']) shared = await client.saveMessages(shared.id, await loadSession(cwd, values['import-session']), shared.revision);
    } catch (error) {
      if (values['shared-session']) throw error;
      if (values['import-session']) {
        values.session = values['import-session'];
        values['import-session'] = undefined;
      }
      console.error(`[sword] Shared session unavailable (${safe(error?.message ?? error)}) — continuing locally.`);
      shared = null;
      client = null;
      useShared = false;
    }
  }
  await ensureSkillBlock(cwd);
  // G5: tell the model the project's real test command so it verifies with evidence.
  const detectedTests = detectTestCommand(cwd);
  const domainExtra = domainConfig?.systemExtra ? `\n\n${domainConfig.systemExtra}` : '';
  const systemExtras = [
    _skillBlock ? `\n\n${_skillBlock}` : '',
    archiveHint(0),
    detectedTests ? `\n\n${testCommandBlock(detectedTests.raw)}` : '',
    useG4f ? `\n\n${g4fDegradedNotice()}` : '',
    domainExtra,
  ].join('');
  const requestedPersona = values.persona || process.env.SWORD_PERSONA || null;
  // ── Auto persona selection ───────────────────────────────────────────────
  // If --persona auto (or no persona + SWORD_PERSONA=auto) and we have a task
  // prompt, pick the best-fit persona by matching task keywords to skill domains.
  let autoPersonaNote = '';
  let effectivePersona = requestedPersona;
  if (effectivePersona === 'auto' || effectivePersona === null) {
    const taskText = values.prompt || '';
    const selection = selectPersona(taskText);
    if (selection.persona) {
      effectivePersona = selection.persona;
      autoPersonaNote = ` [auto-selected: ${effectivePersona} — ${selection.reason}]`;
    } else {
      effectivePersona = null;
      autoPersonaNote = ' [auto: no domain match; neutral default]';
    }
  }
  const initialPersonaPrompt = effectivePersona && effectivePersona !== 'bayazid' ? await brainPrompt(effectivePersona) : null;
  const system = { role: 'system', content: buildSystemPrompt(cwd, shared?.mode || values.mode, effectivePersona || null, initialPersonaPrompt) + systemExtras };
  let activeCharacter = effectivePersona || 'default';
  if (autoPersonaNote) console.error(chalk.cyan(autoPersonaNote));
  let teamMembers = [...TEAM_CHARACTERS];
  const provider = { ...config, model: values.model || shared?.model || selectedModel };
  // ── MCP remote tools (Phase 4) ─────────────────────────────────────────────
  // Load config, connect to each enabled server ONCE to enumerate its tools, and
  // merge those definitions with the built-ins so the model can actually call
  // them. No config file ⇒ mcpServers stays empty and toolDefs === toolDefinitions
  // (the SDK is never imported — the "zero-cost default" invariant). A config
  // whose servers fail to connect just yields zero MCP defs; the session still
  // works with the built-ins, so a flaky remote can never wedge a turn.
  let mcpServers = [];
  let mcpDefinitions = [];
  try {
    const mcpConfig = loadMcpConfig({ cwd, secrets: true });
    if (mcpConfig?.servers?.length) {
      mcpServers = mcpConfig.servers;
      mcpDefinitions = await collectMcpDefinitions(mcpServers);
      if (interactive) {
        const note = mcpDefinitions.length
          ? `${mcpServers.length} server(s), ${mcpDefinitions.length} remote tool(s) loaded`
          : `${mcpServers.length} configured, 0 tools reachable (SDK missing or server unreachable)`;
        console.error(`[sword] MCP: ${note}`);
      }
    }
  } catch { mcpServers = []; mcpDefinitions = []; }
  const allToolDefs = mcpDefinitions.length ? [...toolDefinitions, ...mcpDefinitions] : toolDefinitions;
  const toolDefs = [...allToolDefs];
  function sharedToolList(value) {
    if (Array.isArray(value)) return value.filter(v => typeof v === 'string');
    if (typeof value !== 'string') return [];
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.filter(v => typeof v === 'string') : []; }
    catch { return []; }
  }
  function sharedToolAllowed(name) {
    if (!shared) return true;
    const normalized = String(name).startsWith('mcp__')
      ? String(name).replace(/^mcp__/, 'mcp.').replace(/__/g, '.')
      : String(name);
    const aliases = { list_files: ['list_dir'], search_files: ['search_file'], run_command: ['run_shell'] };
    const candidates = [normalized, ...(aliases[normalized] ?? [])];
    const matches = list => candidates.some(candidate =>
      list.includes(candidate) || (candidate.startsWith('mcp.') && list.includes('mcp.' + candidate.split('.')[1]))
    );
    const denied = sharedToolList(shared.tool_deny);
    if (matches(denied)) return false;
    if (shared.tool_allow !== null && shared.tool_allow !== undefined) {
      return matches(sharedToolList(shared.tool_allow));
    }
    return true;
  }
  function applySharedToolPolicy() {
    const visible = allToolDefs.filter(def => sharedToolAllowed(def.function.name));
    toolDefs.splice(0, toolDefs.length, ...visible);
  }
  if (shared) applySharedToolPolicy();
  // Local, append-only usage accounting (.sword/usage.jsonl, mode 0600). Best-effort:
  // a failed accounting write must never break a turn, so recordTurn is fire-and-forget.
  const usage = createUsageTracker({ cwd, provider: useG4f ? 'g4f' : 'openai-compatible' });
  // ── Session-scoped findings store (REDCELL-style audit findings) ─────────────
  // Loaded with the session, saved alongside it. Authorized-use only.
  let findingsStore = new FindingsStore();
  const FINDINGS_FILE_SUFFIX = '.findings.json';
  async function loadFindings(cwd, name) {
    const file = join(cwd, '.sword', `${name}${FINDINGS_FILE_SUFFIX}`);
    try { findingsStore.fromJSON(JSON.parse(await readFile(file, 'utf8'))); } catch { /* start clean */ }
  }
  async function saveFindings(cwd, name) {
    try {
      await mkdir(join(cwd, '.sword'), { recursive: true, mode: 0o700 });
      const file = join(cwd, '.sword', `${name}${FINDINGS_FILE_SUFFIX}`);
      await writeFile(file, JSON.stringify(findingsStore.toJSON(), null, 2), { mode: 0o600 });
    } catch { /* best-effort; don't break the session */ }
  }
  // Load session with crash resilience against corrupt, oversized (>1MB), or invalid files.
  let sessionMessages = [];
  if (values.session) {
    try {
      sessionMessages = await loadSession(cwd, values.session);
    } catch (err) {
      console.error(`[sword] Warning: Failed to load session "${values.session}" (${err?.message || err}). Starting a clean session.`);
      sessionMessages = [];
    }
  }
  // Load saved findings for this session (authorized-use audit store).
  if (values.session) await loadFindings(cwd, values.session);
  // `history` is a const binding: every update below mutates the array in place
  // (replaceAll / splice / push) so live aliases keep observing the same array.
  const history = shared ? shared.messages : sessionMessages;
  _replCtx = {
    usage,
    history,
    values,
    provider,
    cwd,
    shared,
    grants,
    getActiveCharacter: () => activeCharacter,
    projectRequest,
    toolDefs,
    contextBudgetTokens,
  };
  // Merge local --session history into shared backend messages if both are present.
  // Deduplicate by (role, content) so shared backend messages don't double-appear.
  if (values.session && shared && sessionMessages.length > 0) {
    const key = m => `${m.role}:${(m.content || '').slice(0, 120)}`;
    const existing = new Set(history.map(key));
    for (const m of sessionMessages) {
      if (!existing.has(key(m))) { history.push(m); existing.add(key(m)); }
    }
  }
  if (shared) console.error(`Shared session: ${shared.id} (available in SwordCLI web)`);
  let indicator = null;
  let active;
  let teamMode = Boolean(values.team);
  let archivedCount = parseArchivedCount(history);
  // Highest retry attempt seen in the current turn, reset at each turn start so the
  // capability_lost event reports THIS turn's retries, not a session-running total.
  let lastRetryAttempts = 0;
  // ── Session lifetime ────────────────────────────────────────────────────────
  // The prompt only ends on an explicit request: /exit, /quit, Ctrl+D or a
  // confirmed Ctrl+C. Nothing else — a failing command, a closed stdin, an
  // unexpected readline close, a stray async error — may end the session.
  let exitRequested = false;
  let ctrlCArmed = false;
  let ctrlCTimer = null;
  const armCtrlC = () => {
    ctrlCArmed = true;
    if (ctrlCTimer) clearTimeout(ctrlCTimer);
    ctrlCTimer = setTimeout(() => { ctrlCArmed = false; ctrlCTimer = null; }, 3000);
    if (typeof ctrlCTimer?.unref === 'function') ctrlCTimer.unref();
  };
  const disarmCtrlC = () => {
    ctrlCArmed = false;
    if (ctrlCTimer) { clearTimeout(ctrlCTimer); ctrlCTimer = null; }
  };
  let stdinLossNotified = false;
  let lastQuestionError = null;
  const quit = () => { exitRequested = true; try { rl?.close(); } catch { /* already closed */ } };
  const stdinUsable = () => !process.stdin.destroyed && !process.stdin.readableEnded;
  const ctrlDError = /Ctrl\+D/i;
  let rl = null;
  const cancel = () => {
    if (active) {
      // A turn is in flight: abort it and keep the session; a second Ctrl+C exits.
      armCtrlC();
      active.abort();
      return;
    }
    const iface = rl;
    if (iface && !iface.closed && iface.line) {
      // Mid-line: clear what was typed first, exactly like a plain readline prompt.
      armCtrlC();
      try { iface.write(null, { ctrl: true, name: 'u' }); } catch { /* closed meanwhile */ }
      console.error('\n(To exit, press Ctrl+C again or Ctrl+D)');
      return;
    }
    if (ctrlCArmed) { console.error('\nSession closed by Ctrl+C.'); quit(); return; }
    armCtrlC();
    console.error('\n(To exit, press Ctrl+C again or Ctrl+D)');
  };
  const makeInterface = () => {
    const iface = createInterface({
      input: process.stdin,
      output: process.stderr,
      completer: (line) => {
        const pathHits = resolvePathCompletions(line, cwd);
        if (pathHits && pathHits.length > 0) return [pathHits, line];
        const hits = buildCompletions(cwd).filter(c => c.startsWith(line));
        return [hits.length ? hits : [], line];
      }
    });
    iface.on('SIGINT', cancel);
    iface.on('error', error => console.error(`\nReadline error: ${error?.message ?? error}`));
    return iface;
  };
  if (interactive) rl = makeInterface();
  process.on('SIGINT', cancel);
  // ── Provider resilience ────────────────────────────────────────────────────
  // Every provider call runs through withRetry + the shared circuit breaker: 429/5xx
  // and network failures are retried with backoff+jitter, an auth/404/capability
  // failure is surfaced immediately, and a genuinely-down provider opens the breaker
  // so repeated turns fail fast instead of hammering it. A user cancel is never
  // retried. Retry happens at the REQUEST level only — runTurn already folded the
  // previous tool round into history — so a retried step cannot double-execute tools.
  function resilient(rawRequest) {
    return messages => withRetry(
      async () => {
        if (!providerHealth.allow()) throw circuitOpenError();
        try {
          const response = await rawRequest(messages);
          providerHealth.onSuccess();
          return response;
        } catch (error) {
          providerHealth.onFailure(classifyError(error));
          throw error;
        }
      },
      {
        signal: active?.signal,
        onRetry: info => {
          lastRetryAttempts = Math.max(lastRetryAttempts, info.attempt);
          console.error(`[sword] provider ${info.kind} failure — retry ${info.attempt} in ${info.delayMs}ms`);
        }
      }
    );
  }
  // ── Context budget: project EVERY provider call, degrade honestly ──────────
  // Wrapping the request function (rather than the message list once per turn)
  // means runTurn's tool loop is covered too: each step's grown message list is
  // projected with projectRequest() and, over budget, degraded BEFORE the
  // network call. Degradation is request-local — `history` and the persisted
  // session keep every message; only what travels on the wire is trimmed.
  function budgeted(rawRequest, { report = true } = {}) {
    const request = resilient(rawRequest);
    return async messages => {
      const projected = projectRequest({ messages, tools: toolDefs });
      if (projected.tokens <= contextBudgetTokens) return request(messages);
      // Over budget: degrade in the documented order. This throws only when
      // system + tools + current input alone exceed the budget — the genuinely
      // irreducible case — and that error surfaces instead of a silent over-send.
      const outcome = degrade({ messages, tools: toolDefs, budgetTokens: contextBudgetTokens });
      // Observable `context_budget` event on stderr (JSON line): budget pressure
      // is a first-class session signal, alongside the human-readable notice.
      const budgetEvent = contextBudgetEvent({ projectedTokens: projected.tokens, budgetTokens: contextBudgetTokens, events: outcome.events });
      if (report) {
        console.error(`[sword] context_budget ${JSON.stringify(budgetEvent)}`);
        const dropped = outcome.events.filter(event => event.type === 'drop-turns').reduce((sum, event) => sum + event.messages, 0);
        const shrunk = outcome.events.filter(event => event.type === 'shrink-tool-result').length;
        const how = [dropped ? `dropped ${dropped} old message(s)` : '', shrunk ? `truncated ${shrunk} tool result(s)` : '']
          .filter(Boolean).join('; ');
        console.error(`[sword] Context over budget (${projected.tokens} > ${contextBudgetTokens} tokens): ${how || 'degraded'}; the current input was kept.`);
      }
      // Honest notice + optional archive hint, prepended as a system message.
      // degrade() pinned the system prompt and the current input, so neither is
      // touched here; the notice itself is deliberately not persisted to history.
      const notice = archivedCount > 0 ? `${CONTEXT_NOTICE}${archiveHint(archivedCount)}` : CONTEXT_NOTICE;
      return request([{ role: 'system', content: notice }, ...outcome.messages]);
    };
  }
  // G4: a read-only sub-agent spawned by the `task` tool. It shares cwd/grants/
  // checkpoint with the session but gets NO mutation/command tools and a hard step
  // cap, so a fanned-out worker can investigate (and report) without damaging the
  // tree or bypassing approval. It reuses the session's provider and is recursion-
  // guarded: the sub-agent's tool surface excludes `task` itself.
  const READONLY_TOOLS = new Set(['list_files', 'read_file', 'search_files', 'read_pdf', 'fetch_web', 'fetch_web_rendered', 'web_search', 'load_skill']);
  const taskRunner = async ({ prompt, description, tools, maxSteps, signal: taskSignal }) => {
    const sig = taskSignal ?? active?.signal;
    const requested = Array.isArray(tools) && tools.length ? tools : null;
    const allowed = requested ? requested.filter(n => READONLY_TOOLS.has(n)) : [...READONLY_TOOLS];
    if (!allowed.length) return { summary: '', steps: 0, error: 'task: no read-only tools selected' };
    const subDefs = toolDefinitions.filter(d => allowed.includes(d.function.name) && (!shared || sharedToolAllowed(d.function.name)));
    const subExecute = createTools({ cwd, approve: async () => false, signal: sig, timeout: 60000, grants, ragDb, checkpoint: checkpointApi, mcpServers: [], toolPolicy: shared ? sharedToolAllowed : null });
    const safeExecute = async (toolName, args) => READONLY_TOOLS.has(toolName)
      ? subExecute(toolName, args)
      : { error: `task sub-agent is read-only; ${toolName} is not permitted` };
    const subRequest = useG4f
      ? createG4fRequest(subDefs, sig, undefined)
      : createRequest(provider, subDefs, sig, undefined);
    const seed = [
      { role: 'system', content: subagentPrompt(description) },
      { role: 'user', content: String(prompt) },
    ];
    const steps = Math.max(1, Math.min(10, Number.isFinite(maxSteps) ? Number(maxSteps) : 6));
    try {
      const out = await runTurn({ messages: seed, request: subRequest, execute: safeExecute, maxSteps: steps, signal: sig, onEvent: () => {} });
      return { summary: out.text ?? '', steps };
    } catch (error) {
      return { summary: '', steps: 0, error: `task sub-agent failed: ${error?.message ?? error}` };
    }
  };
  async function turn(prompt) {
    active = new AbortController();
    let completed = null;
    let streamed = false;
    const turnStartedAt = Date.now();
    lastRetryAttempts = 0;
    if (interactive) {
      // A plain "Thinking…" line: ora's TTY spinner loops forever when the
      // terminal reports 0 columns and puts stdin in raw mode behind readline.
      indicator = thinkingIndicator().start(` Thinking... | ${activeCharacter || values.persona || 'default'} | ${values.model || 'auto'} `);
    }
    const approve = async proposal => {
      if (!rl) return false;
      console.error(`\n`);
      console.error(approvePrompt(proposal));
      try {
        const answer = (await rl.question('Allow? [y] once  [a] always allow this tool  [A] allow all writes/commands  [N] deny\n> ', { signal: active.signal })).trim();
        const choice = answer.toLowerCase();
        if (choice === 'a' || choice === 'always') { grantTool(proposal.tool); return true; }
        if (choice === 'A') { grantAll(); return true; }
        return choice === 'y' || choice === 'yes';
      } catch { return false; }
    };
    try {
      if (shared) {
        shared = await client.getSession(shared.id);
        replaceAll(history, shared.messages); // refresh in place; never rebind `history`
        applySharedToolPolicy();
        provider.model = shared.model || selectedModel;
      }
      const context = shared ? await client.context(shared.id, prompt) : '';
      const prior = shared ? recentContext(history) : history;

      // ── Fix A: Local RAG retrieval before every LLM turn ────────────────────
      let ragBlock = '';
      try {
        const ragResults = await ragDb.search(prompt, 5);
        if (ragResults.length > 0) {
          const ragText = ragResults.map(r =>
            `[${r.category}] ${r.title} (score: ${r.score}): ${r.content}`
          ).join('\n\n');
          ragBlock = buildMemoryBlock(ragText);
        }
      } catch { /* RAG is optional; continue without retrieved context */ }

      // Retrieved memory belongs in the system message: as a user turn it could be
      // mistaken for the current request (a leftover prompt hijacked earlier turns).
      const turnSystem = context
        ? { role: 'system', content: `${system.content}\n\n${buildMemoryBlock(context)}` }
        : system;
      const inputs = ragBlock
        ? [{ ...turnSystem, content: `${turnSystem.content}\n\n${ragBlock}` }, ...prior, { role: 'user', content: prompt }]
        : [turnSystem, ...prior, { role: 'user', content: prompt }];

      // ── Fix C: Team mode round-robin ────────────────────────────────────────
      // teamRounds re-runs the roster; each round after the first sees the vote
      // tally so far, and the writer receives the aggregateVotes() consensus.
      let result;
      let lastAggregate = null;
      // lastTeamAggregate is session-scoped so /status can report consensus.
      lastTeamAggregate = null;
      if (teamMode) {
        if (!values.json && interactive) console.error(chalk.dim(`\n[Team] Round-robin discussion starting (${teamRounds} round(s))...\n`));
        const execute = createTools({ cwd, approve, signal: active.signal, timeout: 120000, grants, ragDb, checkpoint: checkpointApi, mcpServers, task: taskRunner, toolPolicy: shared ? sharedToolAllowed : null });
        lastExecute = execute;
        const discussion = [];
        let teamHistory = [...inputs];
        const maxPerAgent = 1500;
        for (let round = 0; round < teamRounds; round++) {
        // Cycle through registered character agents
        for (let i = 0; i < teamMembers.length; i++) {
          const charName = teamMembers[i];
          try {
            const charPrompt = await brainPrompt(charName) || `You are ${charName}. Contribute your perspective concisely.`;
            const tallyNote = lastAggregate ? `\n\nCurrent vote tally after round ${round}: ${formatTeamSummary(lastAggregate)}.` : '';
            const agentInputs = [
              { role: 'system', content: `${charPrompt}\n\nYou are one of 10 agents discussing this request. Be specific and actionable. Max ${maxPerAgent} chars.${tallyNote}` },
              ...teamHistory.slice(1),   // skip system for brevity
              { role: 'user', content: prompt }
            ];
            const agentResult = await runTurn({
              messages: agentInputs,
              // Team sub-calls degrade like any other request; they stay silent so
              // one over-budget turn doesn't print the notice ten times.
              request: budgeted(useG4f ? createG4fRequest(toolDefinitions, active.signal, undefined) : createRequest(provider, toolDefs, active.signal, undefined), { report: false }),
              execute,
              signal: active.signal,
              maxSteps: 3,
              onEvent: () => {},
              onCheckpoint: () => {}
            });
            const reply = (agentResult.text || '').slice(0, maxPerAgent);
            discussion.push({ character: charName, response: reply, round });
            teamHistory = [...teamHistory, { role: 'assistant', content: `[${charName}]: ${reply}` }];
          } catch { /* skip unavailable agents */ }
        }
        lastAggregate = aggregateVotes(discussion);
        lastTeamAggregate = lastAggregate;
        } // end rounds loop
        // Writer agent synthesizes the discussion into a final response
        const writerName = WRITER_CHARACTERS[0];
        try {
          const writerPrompt = await brainPrompt(writerName) || `You are ${writerName}. Synthesize team discussions into clear final responses.`;
          const consensus = lastAggregate?.winner ? `\n\nTeam consensus after ${lastAggregate.rounds} round(s): winner ${lastAggregate.winner} — ${formatTeamSummary(lastAggregate)}.` : '';
          const writerInputs = [
            { role: 'system', content: `${writerPrompt}\n\nYou are the designated writer. Review the team discussion below and produce a single coherent final response that addresses the user's request. Do not reference the team discussion process.${consensus}\n\nTEAM DISCUSSION TRANSCRIPT:\n` +
              discussion.map(d => `[${d.character}]: ${d.response}`).join('\n\n') },
            { role: 'user', content: prompt }
          ];
          const writerResult = await runTurn({
            messages: writerInputs,
            request: budgeted(useG4f ? createG4fRequest(toolDefinitions, active.signal, values.json ? undefined : onToken) : createRequest(provider, toolDefs, active.signal, values.json ? undefined : onToken)),
            execute,
            signal: active.signal,
            onEvent: (name, info) => { if (info === undefined) console.error(`  ${toolLine(name)}`); else console.error(`  ${toolLine(name, info)}`); },
            onCheckpoint: () => {}
          });
          result = { text: writerResult.text, messages: writerResult.messages };
        } catch (err) {
          console.error(chalk.red(`\n[Team] Writer failed to synthesize: ${err.message}`));
          result = { text: discussion.map(d => `[${d.character}]: ${d.response}`).join('\n\n'), messages: [] };
        }
      } else {
        // Journal approved actions as they complete, so a mid-turn provider
        // failure cannot make already-executed commands disappear from history.
        // Local named sessions get the same durability as shared ones.
        const checkpoint = shared
          ? messages => { completed = [...history, { role: 'user', content: prompt }, ...messages.slice(inputs.length)]; }
          : values.session ? messages => { completed = messages.slice(1); } : () => {};
        const execute = createTools({ cwd, approve, signal: active.signal, timeout: 120000, grants, ragDb, checkpoint: checkpointApi, mcpServers, task: taskRunner, toolPolicy: shared ? sharedToolAllowed : null });
        lastExecute = execute;
        // Stream tokens to stderr only for a human at a terminal, so --json output and
        // piped stdout stay clean. The first token retires the indicator.
        const onToken = interactive && !values.json
          ? chunk => {
              if (!streamed) { streamed = true; indicator?.stop(); indicator = null; }
              process.stderr.write(safe(chunk));
            }
          : undefined;
        result = await runTurn({
          messages: inputs,
          request: budgeted(useG4f ? createG4fRequest(toolDefinitions, active.signal, onToken) : createRequest(provider, toolDefs, active.signal, onToken)), execute, signal: active.signal,
          onEvent: (name, info) => {
            if (info === undefined) { console.error(`  ${toolLine(name)}`); }
            else { console.error(`  ${toolLine(name, info)}`); }
          }, onCheckpoint: checkpoint
        });
      }
      // Team mode: persist only user + final writer response.
      // Normal mode: strip the system message from result.messages.
      const nextHistory = teamMode
        ? [...history, { role: 'user', content: prompt }, { role: 'assistant', content: result.text }]
        : [...history, { role: 'user', content: prompt }, ...result.messages.slice(inputs.length)];
      if (shared) {
        try { shared = await client.saveMessages(shared.id, nextHistory, shared.revision); }
        catch (error) {
          const recovery = `recovery_${Date.now()}`;
          await saveSession(cwd, recovery, nextHistory);
          throw new Error(`${error.message}. Completed turn saved locally as ${recovery}; do not repeat tool actions blindly.`);
        }
      }
      replaceAll(history, nextHistory); // in place: the binding is const and aliases must see the update
      // Archive messages that exceed the retention window so they stop consuming
      // context while staying searchable in the RAG engine.
      if (!shared && history.length > HISTORY_THRESHOLD) {
        try {
          // Use `kept` — NOT a re-slice of `history`: kept carries the single
          // placeholder stub, and re-slicing would drop it, making a resumed
          // session pretend the conversation had just started. Passing
          // archivedCount keeps the stub's tally honest across archive passes.
          const { archived, kept } = await archiveMessages(history, HISTORY_THRESHOLD, archivedCount);
          if (archived > 0) {
            archivedCount += archived;
            replaceAll(history, kept);
            console.error(`[sword] Archived ${archived} turn(s) into knowledge library; kept ${history.length} recent messages.`);
          }
        } catch { /* best-effort; don't break the session */ }
      }
      if (values.session) await saveSession(cwd, values.session, history);
      if (values.session) await saveFindings(cwd, values.session);
      indicator?.stop();
      indicator = null;
      // Usage accounting is best-effort and never awaited: the turn is already
      // complete, and a failed .sword/usage.jsonl write must not surface as an error.
      usage.recordTurn({
        model: provider.model,
        provider: useG4f ? 'g4f' : 'openai-compatible',
        promptTokens: estimateTokens(JSON.stringify(inputs)),
        completionTokens: estimateTokens(result.text || ''),
        estimated: true,
        durationMs: Date.now() - turnStartedAt,
      }).catch(() => {});
      // Count tool messages in this turn's new messages (after inputs) to surface
      // an accurate `toolsRan` count. Without this, `toolsUsed` only appeared in
      // the degraded path, leaving the successful path ambiguous — a tool turn and
      // a chat-only turn looked identical in --json mode.
      const turnMessages = result.messages.slice(inputs.length);
      const toolsRan = turnMessages.filter(m => m.role === 'tool').length;
      const cleanResponse = stripThinking(result.text || '');
      if (values.json) { console.log(JSON.stringify({ response: cleanResponse, toolsUsed: toolsRan > 0, toolsRan })); }
      else if (streamed) process.stderr.write('\n');
      else if (interactive) console.log(markdownLite(cleanResponse, true));
      else console.log(safe(cleanResponse));
    } catch (error) {
      // The finally below clears `active` before the REPL catch sees this error, so
      // read the abort fact now. A Ctrl+C anywhere in a turn — including on an
      // approval prompt, where the permission error is what surfaces — is a
      // cancellation: never a provider failure, never the offline fallback.
      const cancelled = active.signal.aborted || error?.name === 'AbortError';
      if (cancelled && error && typeof error === 'object') error.abortedByUser = true;
      if (completed && completed.length > history.length) {
        try {
          const recovery = `recovery_${Date.now()}`;
          await saveSession(cwd, recovery, completed);
          console.error(`Completed actions before the failure were saved locally as ${recovery}; do not repeat tool actions blindly.`);
        } catch { /* best effort; surface the original error */ }
      }
      indicator?.stop();
      indicator = null;
      if (!cancelled) {
        // A coding turn that ends in fallback prose has produced nothing useful, but
        // recovery_<ts> sessions were already written above — point the user at them
        // instead of letting the chat-only reply look like the whole result.
        const saved = completed && completed.length > history.length;
        // Structured, machine-readable fact that THIS turn lost its tools: the legacy
        // notice string is kept, and the same fact is emitted as a capability_lost
        // event so a caller (or --json consumer) is never left guessing from prose.
        const lost = degradedTurn({
          retryAttempts: lastRetryAttempts,
          lost: [{ capability: 'tools', provider: provider.model, reason: safe(error?.message ?? error) }],
        });
        console.error(`[sword] ${JSON.stringify(lost)}`);
        try {
          console.error(`\n${fallbackNotice()}`);
          const res = await attemptFallback(prompt);
          if (values.json) { console.log(JSON.stringify({ response: res, degraded: true, toolsUsed: false, sessionSaved: saved, retryAttempts: lost.retryAttempts, capability_lost: lost })); }
          else if (interactive) { console.log(markdownLite(res, true)); console.error(saved ? '\nActions completed before the failure are in the saved recovery session.' : ''); }
          else console.log(safe(res));
          return;
        } catch { throw error; }
      }
      throw error;
    } finally { active = undefined; }
  }
  // ── One parsed input line ────────────────────────────────────────────────────
  // Every command runs inside the caller's try/catch: a dead shared backend, a
  // malformed /provider argument or a missing import must never end the session.
  async function handleLine(line) {
    // ── OpenClaude-style command registry dispatch ─────────────────────────
    // If the command is registered in the registry (incl. persona commands like
    // /pentest, /recon, /audit-export), route through its handler. Otherwise
    // fall through to the existing if/else chain below.
    if (line.startsWith('/')) {
      const parts = line.trim().slice(1).split(/\s+/);
      const cmdName = parts[0].toLowerCase();
      const cmdArgs = parts.slice(1).join(' ');
      const cmd = findCommand(cmdName);
      if (cmd) {
        if (cmd.authorizedUseOnly) {
          console.error(chalk.red.bold('[authorized-use] ') + `Command /${cmd.name} requires written permission + defined scope. Confirm before proceeding.`);
        }
        try {
          const result = cmd.handler ? await cmd.handler(cmdArgs) : undefined;
          if (result === undefined || result === null) return; // handler already printed output
          console.error(String(result));
          return;
        } catch (err) {
          console.error(`Command /${cmd.name} failed: ${err instanceof Error ? err.message : err}`);
          return;
        }
      }
    }

    if (line === '/help') { console.error(HELP + `\n/status  Show session, model, cwd and history.\n/team    Toggle round-robin team discussion mode (10 agents + writer)`); return; }
    if (line === '/status') {
      // Compute everything BEFORE printing anything: readline drops lines that
      // arrive while no question() is pending, so an await between the first and
      // last output line (sessionDiff runs git) would swallow the user's next
      // input. After the prints below this handler returns synchronously.
      // Tokens the next request would spend (history + tool schemas) vs. the ceiling.
      const projected = projectRequest({ messages: history, tools: toolDefs });
      const percent = Math.min(100, Math.round((projected.tokens / contextBudgetTokens) * 100));
      // Workspace state comes from git, so it stays correct even after archiving
      // trimmed the message log down to the placeholder stub. No session-start
      // snapshot exists yet, so `snapshot` is null and sessionDiff falls back to
      // the oldest surviving checkpoint (or reports unavailable outside a repo).
      const diff = await sessionDiff({ cwd, snapshot: null, history, archivedCount });
      const block = formatSessionDiff(diff);
      if (shared) {
        console.error(statusLine({ mode: values.mode, model: provider.model, cwd, session: shared.id, revision: shared.revision, historyCount: history.length, approval: 'required for all edits and commands', extra: teamMode ? 'team: ON' : undefined }));
      } else if (values.session) {
        console.error(statusLine({ mode: values.mode, model: provider.model, cwd, session: values.session, historyCount: history.length, approval: 'required for all edits and commands', extra: teamMode ? 'team: ON' : undefined }));
      } else {
        console.error(statusLine({ mode: values.mode, model: provider.model, cwd, historyCount: history.length, approval: 'required for all edits and commands', extra: teamMode ? 'team: ON' : undefined }));
      }
      console.error(`  ${chalk.dim('context:')}   ${projected.tokens} / ${contextBudgetTokens} tokens (${percent}%)`);
      // Session usage so far: from the in-memory tracker (the jsonl on disk is the
      // durable history; this is the running total for the live session).
      const spend = usage.session();
      if (spend.turns > 0) {
        const cost = spend.cost_usd ? `, $${spend.cost_usd.toFixed(4)}` : '';
        console.error(`  ${chalk.dim('usage:')}     ${spend.turns} turn(s), ${spend.tokens_in} in / ${spend.tokens_out} out tokens${cost} → ${usage.file}`);
      }
      if (archivedCount > 0) console.error(`  ${chalk.dim('archived:')}  ${archivedCount} turn(s) live in the knowledge library`);
      if (block) console.error(`\n${block}`);
      // Phase 4 ecosystem state: MCP servers (loaded + connected at startup),
      // verified project skills, and the team vote consensus. All read-only and
      // best-effort — /status must never fail because an optional subsystem did.
      try {
        if (!mcpServers.length) console.error(`  ${chalk.dim('mcp:')}       no config (.sword/mcp.json)`);
        else console.error(`  ${chalk.dim('mcp:')}       ${mcpServers.length} server(s), ${mcpDefinitions.length} remote tool(s) loaded`);
      } catch { /* optional subsystem; never break /status */ }
      try {
        const installed = listInstalledSkills({ cwd });
        console.error(`  ${chalk.dim('skills:')}    ${installed.length ? installed.map(s => s.name).join(', ') : 'no verified project skills'}`);
      } catch { /* optional subsystem; never break /status */ }
      if (teamMode) {
        console.error(`  ${chalk.dim('team:')}      ON (${teamMembers.length} agents, ${teamRounds} round(s))${lastTeamAggregate?.winner ? `; consensus: ${lastTeamAggregate.winner}` : ''}`);
      }
      return;
    }
    if (line.startsWith('/team')) {
      const parts = line.split(/\s+/);
      const sub = parts[1]?.toLowerCase();
      if (!sub) {
        teamMode = !teamMode;
        console.error(chalk.cyan(`[System] Team mode is now ${teamMode ? 'ON' : 'OFF'}`));
        return;
      }
      if (sub === 'list' || sub === 'ls') {
        console.error(`\nTeam configuration:`);
        console.error(`  Mode:    ${teamMode ? 'ON' : 'OFF'}`);
        console.error(`  Rounds:  ${teamRounds}`);
        console.error(`  Members (${teamMembers.length}):`);
        for (const m of teamMembers) console.error(`    - ${m}`);
        if (lastTeamAggregate?.winner) {
          console.error(`  Consensus winner: ${lastTeamAggregate.winner}`);
        }
        console.error('');
        return;
      }
      if (sub === 'add') {
        const char = parts[2]?.toLowerCase()?.trim();
        if (!char) { console.error('Usage: /team add <character>'); return; }
        if (teamMembers.includes(char)) {
          console.error(`Character "${char}" is already in the team.`);
        } else {
          teamMembers.push(char);
          console.error(`Added "${char}" to team (${teamMembers.length} agents).`);
        }
        return;
      }
      if (sub === 'auto') {
        const task = parts.slice(2).join(' ').trim();
        if (!task && !values.mode) { console.error('Usage: /team auto <task description>'); return; }
        const roster = selectTeam(task || values.mode, { maxMembers: 5, mode: values.mode });
        teamMembers = roster.map(r => r.persona);
        teamMode = true;
        console.error(chalk.cyan(`\n[Team] Auto-assembled team for: "${task}"`));
        console.error(`  Mode:    ON`);
        console.error(`  Rounds:  ${teamRounds}`);
        console.error(`  Members (${teamMembers.length}):`);
        for (const r of roster) console.error(`    - ${r.persona}  (domain: ${r.domain})`);
        console.error(`\nRun your task now — each team member will deliberate in round-robin.\n`);
        return;
      }
      if (sub === 'remove' || sub === 'rm') {
        const char = parts[2]?.toLowerCase()?.trim();
        if (!char) { console.error('Usage: /team remove <character>'); return; }
        const idx = teamMembers.indexOf(char);
        if (idx === -1) {
          console.error(`Character "${char}" is not in the team.`);
        } else {
          teamMembers.splice(idx, 1);
          console.error(`Removed "${char}" from team (${teamMembers.length} agents).`);
        }
        return;
      }
      console.error('Usage: /team [list | add <character> | remove <character>]');
      return;
    }
    if (line === '/clear') {
      if (shared) shared = await client.saveMessages(shared.id, [], shared.revision);
      history.length = 0; // in place; the binding is const
      if (values.session) await saveSession(cwd, values.session, history);
      console.error('Conversation cleared.');
      return;
    }
    if (line.startsWith('/providers') || line.startsWith('/provider')) {
      const parts = line.split(/\s+/);
      const sub = parts[1] || '';
      const { listProviders, addProvider, removeProvider } = await import('./providers.js');
      if (!sub || sub === 'list' || sub === 'ls') {
        const custom = listProviders();
        console.error(`\nProviders:\n  local   ${config.url || 'http://127.0.0.1:3101/v1'}\n  g4f     anonymous fallback\n  remote  SWORDCLI_BASE_URL / OPENAI_BASE_URL`);
        if (custom.length) {
          for (const p of custom) console.error(`  custom  [${p.id || p.name}] ${p.name} -> ${p.baseUrl} (model: ${p.model || 'default'})`);
        }
        console.error(`\nModels:\n  current: ${provider.model}\n  config: --model, SWORD_MODEL, or backend auto-routing\n\nUsage: /provider add <name> <baseUrl> <apiKey> <model>\n       /provider remove <id>\n`);
      } else if (sub === 'add' && parts[2] && parts[3] && parts[4]) {
        const name = parts[2];
        const baseUrl = parts[3];
        const apiKey = parts[4];
        const model = parts[5] || '';
        addProvider({ name, baseUrl, apiKey, model });
        console.error(`Provider added: ${name}`);
      } else if (sub === 'remove' && parts[2]) {
        const target = parts[2];
        const existing = listProviders();
        const found = existing.find(p => p.id === target || p.name === target);
        removeProvider(found ? found.id : target);
        console.error(`Provider removed`);
      } else {
        console.error('Usage: /provider list | add <name> <baseUrl> <apiKey> <model> | remove <id>');
      }
      return;
    }
    if (line === '/models' || line.startsWith('/model')) {
      const parts = line.split(/\s+/);
      const targetModel = line === '/models' ? '' : parts.slice(1).join(' ').trim();
      if (targetModel) {
        const custom = await resolveCustomProvider(targetModel, useG4f);
        if (custom) {
          provider.url = custom.url;
          provider.key = custom.key;
        }
        provider.model = targetModel;
        if (shared) {
          try { shared = await client.updateSession(shared.id, { model: targetModel }); }
          catch (error) { console.error(`[sword] Model switch is active in this TUI but could not be synced to the web session: ${safe(error?.message ?? error)}`); }
        }
        console.error(`Active model switched to: ${targetModel}`);
      } else {
        console.error(`\nModels:`);
        console.error(`  current: ${provider.model}`);
        console.error(`  config:  --model, SWORD_MODEL, or backend auto-routing`);
        const custom = listProviders();
        if (custom.length) {
          console.error(`  custom providers:`);
          for (const p of custom) {
            if (p.model) console.error(`    - ${p.model} (${p.name})`);
          }
        }
        console.error(`  available options:`);
        console.error(`    - ${provider.model} (current)`);
        console.error(`    - qwen2.5:1.5b\n    - qwen2.5-coder:7b\n    - gpt-4o\n    - claude-3-5-sonnet`);
        console.error(`\nUsage: /model <name>\n`);
      }
      return;
    }
    if (line === '/freemodels' || line.startsWith('/freemodel')) {
      const parts = line.split(/\s+/);
      const targetModel = line === '/freemodels' ? '' : parts.slice(1).join(' ').trim();
      if (!targetModel || targetModel === 'list' || targetModel === 'ls') {
        console.error(chalk.cyan('\n[Free Models] Scanning configured providers for free models...'));
        const freeList = await checkFreeModels();
        console.error(chalk.bold(`\nFree Models Available (${freeList.length}):`));
        for (const m of freeList) {
          const currentMarker = m.id === provider.model ? chalk.green(' (current)') : '';
          const prov = m.providerName ? chalk.dim(` [${m.providerName}]`) : '';
          console.error(`  - ${chalk.yellow(m.id)}${prov}${currentMarker} ${chalk.dim(m.name || '')}`);
        }
        console.error(`\nUsage: /freemodel <id>    (switch to specific free model)`);
        console.error(`       /freemodel auto    (auto-select best available free model)\n`);
        return;
      }
      if (targetModel === 'auto' || targetModel === 'best') {
        const best = await getBestFreeModel();
        const custom = await resolveCustomProvider(best, useG4f);
        if (custom) {
          provider.url = custom.url;
          provider.key = custom.key;
        }
        provider.model = best;
        if (shared) shared.model = best;
        console.error(chalk.green(`Auto-selected best free model: ${best}`));
        return;
      }
      const custom = await resolveCustomProvider(targetModel, useG4f);
      if (custom) {
        provider.url = custom.url;
        provider.key = custom.key;
      }
      provider.model = targetModel;
      if (shared) shared.model = targetModel;
      console.error(chalk.green(`Active model switched to free model: ${targetModel}`));
      return;
    }
    if (line.startsWith('/rag ')) {
      const sub = line.split(/\s+/)[1];
      if (sub === 'add' || sub === 'search') {
        console.error(`RAG ${sub} is available via tool approval in turns. Use a normal prompt and approve the tool call.`);
      } else {
        console.error('Usage: /rag add|search <query-or-path>');
      }
      return;
    }
    if (line === '/web') {
      const port = process.env.SWORD_WEB_PORT || '3366';
      const url = process.env.SWORD_WEB_URL || `http://localhost:${port}`;
      // Check if the web server is already up (plain TCP probe — fast).
      try {
        const net = await import('node:net');
        const webUp = await new Promise(resolve => {
          const socket = net.default.createConnection(Number(port), '127.0.0.1');
          socket.setTimeout(500);
          socket.once('connect', () => { socket.destroy(); resolve(true); });
          socket.once('error', () => resolve(false));
          socket.once('timeout', () => { socket.destroy(); resolve(false); });
        });
        if (!webUp) {
          console.error(`[web] UI not running — starting it on :${port}…`);
          const { spawn: sp } = await import('node:child_process');
          const { fileURLToPath } = await import('node:url');
          const { dirname: dn, join: jn } = await import('node:path');
          const root = dn(dn(fileURLToPath(import.meta.url)));
          const launcher = jn(root, 'sword.mjs');
          const webChild = sp(process.execPath, [launcher, 'web'], {
            stdio: 'ignore', detached: true, cwd: root,
          });
          webChild.unref();
          // Give Vite ~1.5 s to bind before opening the browser.
          await new Promise(r => setTimeout(r, 1500));
        }
      } catch { /* network probe failed — open anyway */ }
      console.error(`Opening web UI: ${url}`);
      try {
        const { spawn } = await import('node:child_process');
        const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
        const args = process.platform === 'win32' ? ['/c', 'start', url] : [url];
        await new Promise(resolve => {
          const child = spawn(opener, args, { stdio: 'ignore', detached: true });
          child.on('error', () => resolve());
          child.unref();
          setTimeout(resolve, 800);
        });
      } catch {
        console.error(`Open it manually: ${url}`);
      }
      return;
    }
    if (line.startsWith('/download ') || line.startsWith('/scrape ')) {
      const target = line.split(/\s+/)[1];
      if (!target) { console.error('Usage: /download|/scrape <url>'); return; }
      try {
        const { fetchWebRendered } = await import('./webFetch.js');
        const payload = await fetchWebRendered(target, { maxChars: 12000 });
        console.error(`\n[web] ${payload.title || target} (${payload.chars} chars)\n${payload.markdown.slice(0, 2000)}\n`);
      } catch (e) {
        console.error(`Web fetch failed: ${e instanceof Error ? e.message : e}`);
      }
      return;
    }

    if (line.startsWith('/audit-export')) {
      const parts = line.split(/\s+/);
      const fmt = parts.slice(1, 2).join(' ').trim().toLowerCase();
      const outfile = parts.slice(2).join(' ').trim() || null;
      const findings = findingsStore.list();
      let out;
      if (fmt === 'json') out = exportJson(findings, { session: values.session });
      else if (fmt === 'sarif') out = exportSarif(findings, { scope: values.session });
      else if (fmt === 'md' || fmt === 'markdown') out = exportMarkdown(findings, { session: values.session });
      else {
        console.error('\nUsage: /audit-export <json|sarif|md> [outfile]\n');
        return;
      }
      if (!findings.length) {
        console.error('\nNo findings recorded in this session yet.');
        console.error('Record findings via /pentest, /recon, or /scan (authorized targets only).\n');
        return;
      }
      if (outfile) {
        try {
          await mkdir(join(cwd, '.sword'), { recursive: true, mode: 0o700 });
          const fp = join(cwd, '.sword', outfile);
          await writeFile(fp, out, { mode: 0o600 });
          console.error(`\nAudit report written to ${fp} (${Buffer.byteLength(out, 'utf8')} bytes)\n`);
        } catch (e) {
          console.error(`\nFailed to write ${outfile}: ${e instanceof Error ? e.message : e}\n`);
          console.error(out + '\n');
        }
      } else {
        console.error(`\n${out}\n`);
      }
      return;
    }

    if (line === '/') {
      console.log('\nAvailable commands:\n' +
        '  /help           Show this help\n' +
        '  /clear          Clear conversation history\n' +
        '  /status         Show session, model, cwd, history count\n' +
        '  /team           Toggle team collaboration mode\n' +
        '  /team list      Show team members\n' +
        '  /team add <char>    Add character to team\n' +
        '  /team remove <char> Remove character from team\n' +
        '  /models         List available models\n' +
        '  /freemodels     List/switch free models across providers\n' +
        '  /provider       List/configure custom providers\n' +
        '  /rag add <path|url>  Add to knowledge base\n' +
        '  /rag search <query>  Search knowledge base\n' +
        '  /web <url>      Fetch web page\n' +
        '  /download <url>   Download file\n' +
        '  /scrape <url>    Fetch JS-rendered page\n' +
        '  /audit-export <json|sarif|md> [outfile]  Export session findings (authorized)\n' +
        '  /undo          Roll back every file change made in the last turn\n' +
        '  /session        Session info\n' +
        '  /history        Conversation history\n' +
        '  /brain          Current character info\n' +
        '  /model <name>     Set model\n' +
        '  /character <name> Switch character\n' +
        '  /exit, /quit      Exit SwordCLI\n');
      return;
    }

    if (line === '/undo') {
      const ctrl = lastExecute?.checkpoint;
      if (!ctrl?.pending) {
        console.error('Nothing to roll back: the last turn changed no approved files.');
        return;
      }
      const changed = await checkpoints.changedSince(cwd, ctrl.snapshot);
      const result = await ctrl.undo();
      if (!result.ok) { console.error(`Rollback failed: ${result.reason}`); return; }
      const removed = result.removed?.length ? `, removed ${result.removed.length} new file(s)` : '';
      console.error(`Rolled back the last turn${removed}.` +
        (changed?.total ? ` Reverted ${changed.tracked} modified, ${changed.untracked} added.` : ''));
      // The agent's view of the tree is now stale, so drop its history rather than
      // let it reason about files that no longer exist.
      history.length = 0; // in place; the binding is const
      console.error('Conversation history cleared; the agent must re-read the project.');
      return;
    }

    if (line.startsWith('/session')) {
      const activeId = shared ? shared.id : values.session ? values.session : '(default in-memory)';
      const spend = usage.session();
      const turns = spend.turns || history.filter(m => m.role === 'user').length;
      const tokens = `${spend.tokens_in} in / ${spend.tokens_out} out`;
      const cost = spend.cost_usd ? `, $${spend.cost_usd.toFixed(4)}` : '';
      let saved = [];
      try {
        const dir = join(cwd, '.sword');
        const entries = await readdir(dir).catch(() => []);
        for (const e of entries) {
          if (e.endsWith('.json') && e !== 'providers.json') {
            saved.push(e.replace(/\.json$/, ''));
          }
        }
      } catch {}
      console.error(`\nSession Information:`);
      console.error(`  Active Session: ${activeId}`);
      console.error(`  Turn Count:     ${turns} turn(s) (${history.length} messages)`);
      console.error(`  Token Usage:    ${tokens}${cost}`);
      if (saved.length > 0) {
        console.error(`  Saved Sessions: ${saved.join(', ')}`);
      } else {
        console.error(`  Saved Sessions: (none)`);
      }
      console.error('');
      return;
    }

    if (line.startsWith('/history')) {
      if (!history.length) {
        console.error('No conversation history in current session.');
        return;
      }
      const maxToShow = 20;
      const startIdx = Math.max(0, history.length - maxToShow);
      console.error(`\nConversation History (showing last ${history.length - startIdx} of ${history.length} messages):`);
      for (let i = startIdx; i < history.length; i++) {
        const m = history[i];
        const roleLabel = m.role === 'user' ? chalk.cyan('[User]') : m.role === 'assistant' ? chalk.green('[Assistant]') : chalk.yellow(`[${m.role}]`);
        const text = (m.content || '').trim();
        const preview = text.length > 300 ? text.slice(0, 300) + '...' : text;
        console.error(`  ${roleLabel} ${preview.replace(/\n/g, '\n    ')}`);
      }
      console.error('');
      return;
    }

    if (line.startsWith('/brain')) {
      const projected = projectRequest({ messages: history, tools: toolDefs });
      const percent = Math.min(100, Math.round((projected.tokens / contextBudgetTokens) * 100));
      let ragStats = null;
      try { ragStats = ragDb.getStats(); } catch {}
      console.error(`\nWorking Memory & Brain Status:`);
      console.error(`  Persona:       ${activeCharacter || values.persona || 'default (coding assistant)'}`);
      console.error(`  Mode:          ${values.mode}`);
      console.error(`  Context:       ${projected.tokens} / ${contextBudgetTokens} tokens (${percent}%)`);
      console.error(`  Memory:        ${history.length} message(s) active, ${archivedCount} turn(s) archived`);
      if (ragStats) {
        console.error(`  Knowledge Base:${ragStats.k} knowledge items, ${ragStats.q} wisdom quotes`);
      }
      console.error(`  Tools/Skills:  ${toolDefs.length} tool(s) in context`);
      console.error('');
      return;
    }

    if (line.startsWith('/character') || line.startsWith('/char')) {
      const parts = line.split(/\s+/);
      const targetChar = parts.slice(1).join(' ').trim().toLowerCase();
      if (!targetChar) {
        console.error(`\nActive character: ${activeCharacter || values.persona || 'default'}`);
        console.error(`Available characters:`);
        console.error(`  - default (neutral coding assistant)`);
        for (const c of TEAM_CHARACTERS) console.error(`  - ${c}`);
        console.error(`\nUsage: /character <name>\n`);
        return;
      }
      if (targetChar === 'default' || targetChar === 'none' || targetChar === 'sword') {
        activeCharacter = 'default';
        system.content = buildSystemPrompt(cwd, shared?.mode || values.mode, null) + systemExtras;
        console.error('Active character switched to: default (neutral coding assistant)');
        return;
      }
      if (TEAM_CHARACTERS.includes(targetChar) || KNOWN_PERSONAS.includes(targetChar)) {
        activeCharacter = targetChar;
        const charPrompt = await brainPrompt(targetChar);
        if (charPrompt) {
          system.content = buildSystemPrompt(cwd, shared?.mode || values.mode, targetChar, charPrompt) + systemExtras;
        } else if (targetChar === 'bayazid') {
          system.content = buildSystemPrompt(cwd, shared?.mode || values.mode, 'bayazid') + systemExtras;
        } else {
          system.content = buildSystemPrompt(cwd, shared?.mode || values.mode, targetChar) + systemExtras;
        }
        console.error(`Active character switched to: ${targetChar}`);
        return;
      }
      console.error(`Unknown character: "${targetChar}". Available: default, ${TEAM_CHARACTERS.join(', ')}`);
      return;
    }

    if (line.startsWith('/routine')) {
      const parts = line.split(/\s+/);
      const sub = parts[1];
      if (!sub) {
        await runRoutineCommand(['routine', 'list', '--cwd', cwd]);
        return;
      }
      if (['list', 'ls', 'add', 'remove', 'rm', 'schedule', 'run', 'help'].includes(sub)) {
        const routineArgs = ['routine', ...parts.slice(1)];
        if (!line.includes('--cwd')) routineArgs.push('--cwd', cwd);
        await runRoutineCommand(routineArgs);
        return;
      }
      const routineArgs = ['routine', 'run', sub];
      if (!line.includes('--cwd')) routineArgs.push('--cwd', cwd);
      await runRoutineCommand(routineArgs);
      return;
    }

    if (line.startsWith('/mode')) {
      const arg = line.split(/\s+/).slice(1).join(' ').trim().toLowerCase();
      const modeAliasMap = {
        security: 'security', cyber: 'security', pentest: 'security', hacking: 'security', hack: 'security', ctf: 'security',
        sysadmin: 'sysadmin', linux: 'sysadmin', devops: 'sysadmin', ops: 'sysadmin', admin: 'sysadmin',
        dev: 'dev', development: 'dev', code: 'dev', coding: 'dev', software: 'dev',
        embedded: 'embedded', firmware: 'embedded', arduino: 'embedded', esp32: 'embedded', stm32: 'embedded',
        robotics: 'robotics', ros: 'robotics', robot: 'robotics', ros2: 'robotics', mechatronics: 'robotics',
        design: 'design', electronics: 'design', kicad: 'design', pcb: 'design', freecad: 'design', cad: 'design', mechanical: 'design',
        iot: 'iot', wireless: 'iot', mqtt: 'iot', ble: 'iot', bluetooth: 'iot',
        'marketing-video': 'marketing-video', video: 'marketing-video', marketing: 'marketing-video',
      };
      const domainDescriptions = {
        security:         '🛡  network-recon · web-security · forensics-ir · code-security · exploit-dev · reverse-engineering',
        sysadmin:         '🐧  sysadmin · devops-cloud · docker · kubectl · ansible · systemctl',
        dev:              '💻  code-security · documentation-architect · unslop-anything · web-design-craft · git',
        embedded:         '🔧  embedded-stm32-esp32 · kicad-engineer · mechatronics-robotics · iot-wireless',
        robotics:         '🤖  mechatronics-robotics · ROS2 · Gazebo · kinematics · URDF · sensors',
        design:           '📐  kicad-engineer · mechanical-design-dfm · freecad · PCB layout · STEP/STL · 3D print',
        iot:              '📡  iot-wireless · MQTT · BLE · serial · ESP32/ESP-IDF · sensors',
        'marketing-video':'🎬  scripts · storyboards · production planning',
      };
      if (!arg) {
        const current = values.mode === 'coding' ? 'dev' : values.mode;
        console.error(chalk.bold('\nModes:'));
        for (const [key, desc] of Object.entries(domainDescriptions)) {
          const isActive = key === current || (key === 'dev' && current === 'coding');
          const marker = isActive ? chalk.green(' ◀ active') : '';
          console.error(`  ${chalk.yellow(key.padEnd(16))} ${chalk.dim(desc)}${marker}`);
        }
        console.error(chalk.dim('\nAliases: security/pentest/cyber/ctf · sysadmin/devops/linux · dev/coding · embedded/esp32/stm32/arduino · robotics/ros · design/kicad/pcb/cad · iot/wireless/mqtt'));
        console.error(chalk.dim('Usage: /mode <name>   e.g. /mode security\n'));
        return;
      }
      const resolved = modeAliasMap[arg];
      if (!resolved) {
        console.error(`Unknown mode "${arg}". Canonical modes: ${Object.keys(domainDescriptions).join(', ')}`);
        console.error(chalk.dim('Aliases: security/pentest, devops/linux, embedded/esp32, design/kicad/pcb, iot/wireless'));
        return;
      }
      values.mode = resolved === 'dev' ? 'coding' : resolved;
      const newDomainSystemExtras = {
        security: 'You are now in Security Mode. Apply skills: network-recon (nmap/whois/dig), web-security (nikto/httpx/sslscan/ffuf), forensics-ir (exiftool/binwalk/yara), code-security (semgrep/gitleaks/trivy), exploit-dev (GDB/pwntools/searchsploit), reverse-engineering (ghidra/r2/checksec). Offensive actions need explicit authorization.',
        sysadmin: 'You are now in SysAdmin/DevOps Mode. Apply skills: sysadmin (systemctl/journalctl/ss/lsof), devops-cloud (docker/compose/kubectl/gh/ansible).',
        dev: 'You are now in Development Mode. Apply skills: code-security (semgrep/gitleaks/trivy/shellcheck), documentation-architect, unslop-anything.',
        embedded: 'You are now in Embedded Systems Mode. Apply skills: embedded-stm32-esp32-firmware-architect, kicad-engineer (PCB/Gerbers/STEP), mechatronics-robotics-engineering-suite, iot-wireless. For hardware files generate real KiCad S-expressions and real FreeCAD Python scripts — never stub files.',
        robotics: 'You are now in Robotics Mode. Apply skills: mechatronics-robotics-engineering-suite (ROS2/URDF/Gazebo/MoveIt2), iot-wireless, embedded-stm32-esp32-firmware-architect.',
        design: 'You are now in Design/Electronics Mode. Apply skills: kicad-engineer (full PCB: schematic→layout→DRC→Gerbers→BOM→STEP), mechanical-design-dfm (FreeCAD parametric CAD, DFMA, 3D printing). Generate real openable files only.',
        iot: 'You are now in IoT/Wireless Mode. Apply skills: iot-wireless (MQTT/mosquitto/bluetoothctl/serial/minicom), embedded-stm32-esp32-firmware-architect (ESP32/ESP-IDF). Only test devices you own.',
        'marketing-video': 'You are now in Marketing Video Mode. Focus on video scripts, storyboards, and production planning.',
      };
      const extra = newDomainSystemExtras[resolved] || '';
      if (extra) history.push({ role: 'system', content: extra });
      console.error(chalk.green(`\n  Mode → ${resolved}`));
      if (domainDescriptions[resolved]) console.error(chalk.dim(`  ${domainDescriptions[resolved]}\n`));
      return;
    }

    if (line.startsWith('/copy')) {
      const arg = line.split(/\s+/).slice(1).join(' ').trim();
      // /copy last — copy the last assistant message
      // /copy session — copy the session id
      // /copy <text> — copy literal text
      let toCopy = arg;
      if (!arg || arg === 'last') {
        const lastAss = [...history].reverse().find(m => m.role === 'assistant');
        toCopy = typeof lastAss?.content === 'string' ? lastAss.content : JSON.stringify(lastAss?.content ?? '');
      } else if (arg === 'session') {
        toCopy = shared ? shared.id : (values.session ?? 'no session');
      }
      if (!toCopy) { console.error('Nothing to copy.'); return; }
      const ok = copyToTerminalClipboard(toCopy);
      if (ok) {
        console.error(chalk.green(`✓ Copied ${toCopy.length} chars to clipboard (OSC 52)`));
      } else {
        // Fallback: print the text so user can select it manually
        console.error(chalk.dim('(Terminal clipboard not supported — text below, select to copy:)'));
        console.error(toCopy);
      }
      return;
    }

    if (line.startsWith('/mission')) {
      const parts = line.trim().split(/\s+/);
      const sub = (parts[1] ?? '').toLowerCase();
      const { Mission, listMissions, loadMission, deleteMission, findMissionsByStatus } = await import('./mission.js');

      if (!sub || sub === 'list' || sub === 'ls') {
        const missions = await listMissions(cwd);
        if (!missions.length) {
          console.error(chalk.dim('  No missions yet. Start one: /mission new <title>'));
        } else {
          console.error(chalk.bold('\nMissions:'));
          for (const m of missions) {
            const statusColor = { active: chalk.green, paused: chalk.yellow, done: chalk.dim, failed: chalk.red, cancelled: chalk.dim, pending: chalk.cyan }[m.status] ?? chalk.white;
            console.error(`  ${statusColor(m.status.padEnd(10))} ${chalk.yellow(m.id)}  ${m.title}  ${chalk.dim(m.mode)}`);
          }
          console.error('');
        }
        return;
      }

      if (sub === 'new') {
        const title = parts.slice(2).join(' ').trim();
        if (!title) { console.error('Usage: /mission new <title>'); return; }
        const m = new Mission({ cwd, title, mode: values.mode === 'coding' ? 'dev' : (values.mode ?? 'general') });
        m.setStatus('active');
        await m.save();
        console.error(chalk.green(`\n  Mission created: ${m.id}`));
        console.error(chalk.dim(`  Title: ${title}  Mode: ${m.mode}`));
        console.error(chalk.dim(`  Add context: /mission note ${m.id} <text>`));
        console.error(chalk.dim(`  View: /mission show ${m.id}\n`));
        return;
      }

      if (sub === 'show') {
        const id = parts[2];
        if (!id) { console.error('Usage: /mission show <id>'); return; }
        try {
          const m = await loadMission(cwd, id);
          console.error(chalk.bold(`\nMission: ${m.title}`));
          console.error(chalk.dim(`ID: ${m.id}  Status: ${m.status}  Mode: ${m.mode}`));
          if (m.objective) console.error(`Objective: ${m.objective}`);
          if (m.findings.length) console.error(`Findings: ${m.findings.length}`);
          if (m.artifacts.length) console.error(`Artifacts: ${m.artifacts.join(', ')}`);
          if (m.events.length) console.error(`Events: ${m.events.length} tool calls recorded`);
          console.error('');
        } catch (e) { console.error(chalk.red(`  ${e.message}`)); }
        return;
      }

      if (sub === 'done' || sub === 'complete') {
        const id = parts[2];
        if (!id) { console.error(`Usage: /mission ${sub} <id>`); return; }
        try {
          const m = await loadMission(cwd, id);
          m.setStatus('done');
          await m.save();
          console.error(chalk.green(`  Mission ${id} marked done.`));
        } catch (e) { console.error(chalk.red(`  ${e.message}`)); }
        return;
      }

      if (sub === 'cancel') {
        const id = parts[2];
        if (!id) { console.error('Usage: /mission cancel <id>'); return; }
        try {
          const m = await loadMission(cwd, id);
          m.setStatus('cancelled');
          await m.save();
          console.error(chalk.dim(`  Mission ${id} cancelled.`));
        } catch (e) { console.error(chalk.red(`  ${e.message}`)); }
        return;
      }

      if (sub === 'report') {
        const id = parts[2];
        if (!id) { console.error('Usage: /mission report <id>'); return; }
        try {
          const m = await loadMission(cwd, id);
          const outPath = join(cwd, '.sword', 'missions', `${id}-report.md`);
          const { writeFile: wf, mkdir: md2 } = await import('node:fs/promises');
          await md2(join(cwd, '.sword', 'missions'), { recursive: true });
          await wf(outPath, m.toMarkdown(), { mode: 0o600 });
          console.error(chalk.green(`  Report written: ${outPath}`));
        } catch (e) { console.error(chalk.red(`  ${e.message}`)); }
        return;
      }

      if (sub === 'note') {
        const id = parts[2];
        const note = parts.slice(3).join(' ').trim();
        if (!id || !note) { console.error('Usage: /mission note <id> <text>'); return; }
        try {
          const m = await loadMission(cwd, id);
          m.setNotes((m.notes ? m.notes + '\n' : '') + note);
          await m.save();
          console.error(chalk.dim('  Note added.'));
        } catch (e) { console.error(chalk.red(`  ${e.message}`)); }
        return;
      }

      if (sub === 'delete' || sub === 'rm') {
        const id = parts[2];
        if (!id) { console.error(`Usage: /mission ${sub} <id>`); return; }
        await deleteMission(cwd, id);
        console.error(chalk.dim(`  Mission ${id} deleted.`));
        return;
      }

      console.error(chalk.dim('Usage: /mission [list | new <title> | show <id> | done <id> | cancel <id> | report <id> | note <id> <text> | delete <id>]'));
      return;
    }

    if (line.startsWith('/goal')) {
      const parts = line.trim().split(/\s+/);
      const sub = (parts[1] ?? '').toLowerCase();
      const { planGoal, goalStatus, formatGoalStatus } = await import('./working-team/leader.js');
      const { listGoals, loadGoal } = await import('./working-team/job-store.js');
      const { resourceSnapshot } = await import('./working-team/scheduler.js');

      if (!sub || sub === 'list') {
        const goals = await listGoals(cwd);
        if (!goals.length) {
          console.error(chalk.dim('\n  No goals yet. Start one: /goal "Build an ESP32 motor controller"\n'));
        } else {
          console.error(chalk.bold('\nActive goals:'));
          for (const g of goals.slice(0, 10)) {
            const icon = g.status === 'active' ? chalk.green('●') : chalk.dim('○');
            console.error(`  ${icon} ${chalk.yellow(g.id.slice(0, 10))}  ${g.objective.slice(0, 60)}  ${chalk.dim(g.mode)}`);
          }
          console.error('');
        }
        return;
      }

      if (sub === 'status') {
        const goalId = parts[2];
        const goals = await listGoals(cwd);
        const target = goalId ? goals.find(g => g.id.startsWith(goalId)) : goals[0];
        if (!target) { console.error(chalk.dim('No active goals.')); return; }
        const status = await goalStatus(cwd, target.id);
        console.error(chalk.bold(`\nGoal: ${status.goal.objective}`));
        console.error(chalk.dim(`ID: ${status.goal.id}  Mode: ${status.goal.mode}  Status: ${status.goal.status}`));
        console.error(`Jobs: ${status.jobs.total} total — ${JSON.stringify(status.jobs.byStatus)}`);
        const res = status.resources;
        console.error(`RAM: ${res.availableMb} MB free / ${res.totalMb} MB total (${res.usedPercent}% used)`);
        if (status.activeWorkers.length) {
          console.error(chalk.bold('\nActive workers:'));
          for (const w of status.activeWorkers) {
            console.error(`  ${chalk.cyan(w.persona ?? w.specialistId)}  [${w.specialistId}]  ${w.task}`);
          }
        }
        console.error('');
        return;
      }

      if (sub === 'pause' || sub === 'cancel') {
        const goalId = parts[2];
        const goals = await listGoals(cwd);
        const target = goalId ? goals.find(g => g.id.startsWith(goalId)) : goals[0];
        if (!target) { console.error('No active goals.'); return; }
        const goal = await loadGoal(cwd, target.id);
        goal.status = sub === 'cancel' ? 'cancelled' : 'paused';
        await goal.save();
        console.error(chalk.dim(`Goal ${sub === 'cancel' ? 'cancelled' : 'paused'}: ${goal.id}`));
        return;
      }

      // /goal "objective text" — start a new goal
      const objectiveParts = line.replace(/^\/goal\s*/i, '').trim();
      if (!objectiveParts) {
        console.error(chalk.dim([
          '\nUsage:',
          '  /goal "Build a complete ESP32 motor controller"',
          '  /goal list',
          '  /goal status [id]',
          '  /goal pause [id]',
          '  /goal cancel [id]',
          '',
          'The Team Leader will analyse the objective, select specialists,',
          'check available RAM, and launch workers resource-awarely.',
          '',
        ].join('\n')));
        return;
      }

      const res = resourceSnapshot();
      console.error(chalk.cyan(`\n  Planning goal: "${objectiveParts.slice(0, 70)}"`));
      console.error(chalk.dim(`  System: ${res.availableMb} MB free, CPU ${res.cpuPressure}% pressure`));
      console.error(chalk.dim('  Analysing domains and selecting specialists...\n'));

      const { goal, jobs, schedule } = await planGoal({
        cwd, objective: objectiveParts, mode: values.mode === 'coding' ? 'dev' : (values.mode ?? 'dev'),
      });

      console.error(chalk.bold(`  Goal created: ${goal.id}`));
      console.error(chalk.dim(`  ${jobs.length} specialist(s) assigned:`));
      for (const job of jobs) {
        const queued = !schedule.immediate.find(w => w.id === job.id);
        const icon = queued ? chalk.dim('  ⏳ queued') : chalk.green('  ✓ ready');
        console.error(`${icon}  ${chalk.cyan(job.persona ?? job.specialistId)}  [${job.specialistId}]`);
        console.error(chalk.dim(`         ${job.task.slice(0, 80)}`));
      }
      console.error(chalk.dim(`\n  Concurrency: ${schedule.concurrency.safe}/${jobs.length} immediate — ${schedule.concurrency.reason}`));
      console.error(chalk.dim(`\n  Jobs persisted to .sword/jobs/${goal.id}/`));
      console.error(chalk.dim(`  Use /goal status to track progress.`));
      console.error(chalk.dim(`  Workers execute their tasks in the background — the agent runs them turn by turn.\n`));

      // Inject goal context into the conversation so the agent is aware
      history.push({ role: 'system', content: `Working team goal started: "${objectiveParts}"\nGoal ID: ${goal.id}\nSpecialists assigned: ${jobs.map(j => j.specialistId).join(', ')}\nUse /goal status to check progress.` });
      return;
    }

    const firstWord = line.trim().split(/\s+/)[0];
    if (firstWord.startsWith('/') && !firstWord.substring(1).includes('/')) {
      const suggest = closestCommand(line);
      if (suggest) console.error(`Unknown command. Did you mean /${suggest}? Use /help.`);
      else console.error(`Unknown command. Use /help.`);
      return;
    }
    await turn(line);
  }

  // Ctrl+D closes the interface without settling the pending question, so the
  // question races the close event. readline reports the reason ("Aborted with
  // Ctrl+D") as a rejection that lands right after the close event, which is how
  // Ctrl+D is told apart from a close nobody asked for.
  function ask(iface) {
    return new Promise(resolve => {
      let settled = false;
      const finish = result => { if (!settled) { settled = true; resolve(result); } };
      const onClose = () => setImmediate(() => finish({ closed: true, reason: lastQuestionError }));
      iface.once('close', onClose);
      iface.question(`\n${chalk.blue('sword> ')}`).then(
        value => { iface.removeListener('close', onClose); finish({ value: String(value ?? '') }); },
        error => {
          iface.removeListener('close', onClose);
          lastQuestionError = error;
          finish({ closed: true, reason: error });
        }
      );
    });
  }

  // The prompt ends on an explicit request only: /exit, /quit, Ctrl+D, or Ctrl+C
  // pressed twice (once to clear/abort, once to confirm). Everything else — a
  // failing command, stdin disappearing, a spurious readline close, a stray async
  // error — recovers and keeps the session alive.
  async function repl() {
    const keepAlive = (label, error) => {
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      console.error(`\n[${label}] ${detail}\nThe session is still running; press Ctrl+D or Ctrl+C to exit.`);
    };
    const onUncaught = error => keepAlive('internal error', error);
    const onRejection = reason => keepAlive('unhandled rejection', reason);
    process.on('uncaughtException', onUncaught);
    process.on('unhandledRejection', onRejection);
    try {
      while (!exitRequested) {
        if (rl?.closed) rl = null;
        if (!rl) {
          if (!stdinUsable()) {
            // stdin is gone (EOF/pipe closed). The session still must not end on
            // its own, so wait instead of spinning; Ctrl+C remains available.
            if (!stdinLossNotified) {
              stdinLossNotified = true;
              console.error('\n[stdin closed] The session is still running; press Ctrl+C to exit.');
            }
            await new Promise(resolve => setTimeout(resolve, 250));
            continue;
          }
          rl = makeInterface();
        }
        if (typeof process.stdin.isPaused === 'function' && process.stdin.isPaused()) process.stdin.resume();
        setBottomBar(buildBarText({
          mode: values.mode,
          model: provider.model,
          session: shared ? shared.id : values.session,
          teamMode,
          teamCount: teamMembers.length,
        }), false);
        const asked = await ask(rl);
        if (asked.closed) {
          const reason = asked.reason;
          lastQuestionError = null;
          if (exitRequested) break;                                   // /exit, /quit or Ctrl+C
          // Node >=22 rejects the pending question with "Aborted with Ctrl+D"; on
          // older builds a still-open stdin closing the prompt is Ctrl+D as well.
          const endOfInput = ctrlDError.test(reason?.message ?? '') || (reason == null && stdinUsable());
          if (endOfInput) { console.error('\nSession closed by Ctrl+D.'); break; }
          console.error('\nReadline closed unexpectedly; the session continues (Ctrl+D or Ctrl+C to exit).');
          try { rl?.close(); } catch { /* already closed */ }
          rl = null;
          await new Promise(resolve => setTimeout(resolve, 50));
          continue;
        }
        disarmCtrlC();
        const line = String(asked.value).trim();
        if (!line) continue;
        try {
          if (line === '/exit' || line === '/quit') { console.error('Bye.'); break; }
          await handleLine(line);
        } catch (error) {
          console.error(friendlyError(error, { aborted: error?.abortedByUser === true || error?.name === 'AbortError' }));
        }
      }
    } finally {
      process.removeListener('uncaughtException', onUncaught);
      process.removeListener('unhandledRejection', onRejection);
    }
  }

  try {
    if (values.prompt) { await turn(values.prompt); return; }
    // banner() returns a Promise when animating (TTY) or a string (non-TTY).
    // Always await so the animation finishes before the REPL prompt appears.
    // initBottomBar() runs AFTER the banner so the scroll region is set once,
    // cleanly, without fighting the animation's raw stderr writes.
    await banner({ mode: values.mode, model: provider.model, cwd, session: values.session, revision: shared?.revision });
    if (interactive) initBottomBar();
    // Show saved sessions when none is active, so user knows -c/--continue is available
    if (!values.session && !values.shared) {
      try {
        const swordDir = join(cwd, '.sword');
        const saved = readdirSync(swordDir)
          .filter(f => f.endsWith('.json') && f !== 'providers.json' && f !== 'mcp.json' && !f.startsWith('.'))
          .map(f => f.replace(/\.json$/, ''))
          .slice(0, 5);
        if (saved.length) {
          console.error(chalk.dim(`  saved sessions: ${saved.join('  ')}  ${chalk.cyan('(-c to resume latest, --session NAME to pick one)')}`));
          console.error('');
        }
      } catch { /* no .sword dir yet */ }
    }
    await repl();
  } finally {
    process.removeListener('SIGINT', cancel);
    try { rl?.close(); } catch { /* already closed */ }
    // Terminate any stdio MCP server child processes we connected to at startup.
    // Best-effort: a failure here must not mask a real error from the turn.
    try { await closeMcpClients(); } catch { /* already gone */ }
  }
}
if (process.argv[1] && (import.meta.url === `file://${process.argv[1]}` || process.argv[1].endsWith('flow.js') || process.argv[1].endsWith('flow') || process.argv[1].endsWith('sword'))) {
  main().catch(error => {
    const aborted = error?.name === 'AbortError';
    console.error(friendlyError(error, { aborted }));
    if (!aborted) process.exitCode = 1;
  });
}

export { main, listModels };
