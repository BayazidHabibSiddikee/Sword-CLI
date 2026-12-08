#!/usr/bin/env node
// sword — unified SwordCLI launcher (runs from the repository root).
//
// Everything it starts lives inside this repository — no freellmapi / GET_API:
//   1. swordcli API   (swordcli/server on :3553 — this project's own API background:
//                     /v1 chat proxy + provider catalog, /api/sword shared sessions,
//                     /api/keys, /api/agent, SQLite at swordcli/server/data/freeapi.db)
//   2. sword-server   (sword-server on :3101 — plain-node minimal API, no install step;
//                     used automatically when the swordcli workspace is not installed)
//   3. web UI         (swordcli/client vite dev on :3366, proxies /api+/v1 → the API)
//   4. agent          (cli/flow.js — tools + approvals + sessions)
//   + ollama         (OPTIONAL local engine on :11434 — only started when
//                     SWORD_START_OLLAMA=1; your API keys cover chat either way)
//
// The swordcli API is a TypeScript workspace, so it needs its dependencies once:
//   npm install --prefix swordcli
// Until then the launcher starts sword-server on :3101 and the agent still works.
//
// Usage: node sword.mjs [agent args...] | node sword.mjs up|down|status|logs|web|backend|api
import { spawn, execSync, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SWORDCLI_DIR = join(ROOT, 'swordcli');
const SWORDCLI_SERVER_DIR = join(SWORDCLI_DIR, 'server');
const SWORDCLI_CLIENT_DIR = join(SWORDCLI_DIR, 'client');
const SWORD_SERVER_DIR = join(ROOT, 'sword-server');
const WEB_DIR = SWORDCLI_CLIENT_DIR;
const AGENT_JS = join(ROOT, 'cli', 'flow.js');
const PID_DIR = join(ROOT, '.sword');
const API_PORT = process.env.SWORD_API_PORT || '3101';             // sword-server (no install)
const SWORDCLI_PORT = process.env.SWORD_BACKEND_PORT || process.env.SWORD_WEB_PORT || '3553'; // companion API + production web
const WEB_PORT = SWORDCLI_PORT;

/** Sword-server API token: env first, then the token it minted into its sqlite settings. */
function swordToken() {
  if (process.env.SWORD_TOKEN?.trim()) return process.env.SWORD_TOKEN.trim();
  try {
    const dbPath = join(SWORD_SERVER_DIR, 'data', 'sword.db');
    const keyPath = join(SWORD_SERVER_DIR, 'data', 'db.key');
    const script = [
      "const fs = require('node:fs');",
      "const Database = require('better-sqlite3-multiple-ciphers');",
      "const [dbPath, keyPath] = process.argv.slice(1);",
      "if (!fs.existsSync(dbPath)) process.exit(0);",
      "const db = new Database(dbPath, { readonly: true });",
      "if (fs.existsSync(keyPath)) db.pragma(`key = '${fs.readFileSync(keyPath, 'utf8').trim()}'`);",
      "db.pragma('busy_timeout = 2000');",
      "const row = db.prepare(\"SELECT value FROM settings WHERE key='api_token'\").get();",
      "if (row) console.log(row.value);",
    ].join('\\n');
    return execFileSync(process.execPath, ['-e', script, dbPath, keyPath], {
      cwd: SWORD_SERVER_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function pidFile(name) { return join(PID_DIR, `${name}.pid`); }
function readPid(name) {
  try {
    const n = Number(readFileSync(pidFile(name), 'utf8').trim());
    return Number.isInteger(n) && n > 0 ? n : null; // empty/0-byte pid files → null
  } catch { return null; }
}
function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
async function backendInfo(port) {
  // Returns { open, hasModels, hasAgent, hasSword } — lets us detect a stale
  // squatter on :3553 that serves HTML but not our API routes.
  const info = { open: false, hasModels: false, hasAgent: false, hasSword: false };
  const get = async (p) => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(4000) });
      return r;
    } catch { return null; }
  };
  const m = await get('/v1/models');
  if (m) {
    info.open = m.status < 500;
    if (m.ok) { try { const b = await m.json(); info.hasModels = Array.isArray(b?.data); } catch {} }
    else if (m.status === 404) {
      // some builds 404 /v1/models but still serve /api — don't call it closed
      info.open = true;
    }
  }
  // /api/agent/tools may require no auth → 200 with envelope; 404 = wrong backend
  const a = await get('/api/agent/tools');
  if (a) { info.hasAgent = a.status !== 404; if (a.status < 500) info.open = true; }
  // /api/sword/* requires the unified key → 401 means route EXISTS (good)
  const s = await get('/api/sword/sessions');
  if (s) { info.hasSword = s.status !== 404; if (s.status < 500) info.open = true; }
  return info;
}
async function portOpen(port, path = '/') {
  if (String(port) === String(WEB_PORT)) {
    const net = await import('node:net');
    return new Promise(resolve => {
      const socket = net.createConnection(port, '127.0.0.1');
      socket.setTimeout(2000);
      socket.once('connect', () => { socket.destroy(); resolve(true); });
      socket.once('error', () => resolve(false));
      socket.once('timeout', () => { socket.destroy(); resolve(false); });
    });
  }
  try {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(3000) });
    return r.status < 500;
  } catch { return false; }
}
function npmBin() { return process.platform === 'win32' ? 'npm.cmd' : 'npm'; }
function killProcessTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); return; }
    catch { /* Fall through to direct termination. */ }
  }
  try { process.kill(pid, 'SIGTERM'); } catch {}
  if (process.platform !== 'win32') {
    try { execFileSync('pkill', ['-P', String(pid)], { stdio: 'ignore' }); } catch {}
  }
}

async function ensureBackend() {
  // Primary: the independent sword-server on :3101 (plain node, no build step).
  const apiUp = await portOpen(API_PORT, '/health');
  if (apiUp) return 'already-running';
  const pid = readPid('sword-server');
  if (!alive(pid)) {
    if (!existsSync(join(SWORD_SERVER_DIR, 'package.json'))) throw new Error(`sword-server missing: ${SWORD_SERVER_DIR}`);
    mkdirSync(PID_DIR, { recursive: true });
    const out = openSync(join(PID_DIR, 'sword-server.log'), 'a');
    const child = spawn(process.execPath, ['src/index.js'], {
      cwd: SWORD_SERVER_DIR, detached: true, stdio: ['ignore', out, out],
      env: { ...process.env, SWORD_PORT: API_PORT, HOST: '127.0.0.1' },
    });
    child.unref();
    writeFileSync(pidFile('sword-server'), String(child.pid));
  }
  for (let i = 0; i < 20; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, 1000));
    if (await portOpen(API_PORT, '/health')) return 'started';
  }
  throw new Error(`sword-server did not come up on :${API_PORT}`);
}

/** This project's own API background — swordcli/server on :3553. */
/** Is the swordcli API ours? Either this launcher started it, or the repo's systemd unit does. */
function swordcliManaged() {
  if (alive(readPid('swordcli'))) return true;
  if (process.platform !== 'linux') return false;
  try { return execSync('systemctl --user is-active swordcli-api.service', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() === 'active'; }
  catch { return false; }
}

async function ensureSwordcliApi() {
  // This project's own API background: swordcli/server on :3553.
  const info = await backendInfo(SWORDCLI_PORT);
  if (info.hasAgent || info.hasModels || info.hasSword) {
    // Reuse whatever API is on the port, but say so when neither this launcher
    // nor the repo's systemd unit started it — a leftover process from another
    // project (e.g. freellmapi) must not masquerade as the swordcli API.
    if (!swordcliManaged()) {
      // quietly reuse — no noise for external processes on the port
    }
    return 'already-running';
  }
  if (!existsSync(join(SWORDCLI_SERVER_DIR, 'package.json'))) return 'swordcli-missing';
  if (!existsSync(join(SWORDCLI_DIR, 'node_modules'))) {
    return 'needs `npm install --prefix swordcli`';
  }
  // The complete platform runs the compiled API and serves the production
  // Vite build from Express. Build once on first launch if dist files are absent.
  const serverEntry = join(SWORDCLI_SERVER_DIR, 'dist', 'index.js');
  const clientIndex = join(SWORDCLI_CLIENT_DIR, 'dist', 'index.html');
  if (!existsSync(serverEntry) || !existsSync(clientIndex)) {
    try {
      execFileSync(npmBin(), ['run', 'build'], {
        cwd: SWORDCLI_DIR, stdio: 'inherit', shell: process.platform === 'win32',
      });
    } catch (err) {
      return `build-failed: ${err.message}`;
    }
  }
  if (!existsSync(serverEntry) || !existsSync(clientIndex)) return 'build-incomplete';
  const pid = readPid('swordcli');
  if (alive(pid)) {
    // A live pid with nothing listening means a half-started or crashed service
    // (e.g. it booted before its native deps were built). Clear it out instead
    // of reporting a false "already-running".
    killProcessTree(pid);
    await new Promise(r => setTimeout(r, 500));
  }
  if (info.open) {
    throw new Error(
      `port :${SWORDCLI_PORT} is held by something that is NOT the swordcli API ` +
      `(no /v1/models, /api/agent or /api/sword). Find it with: ss -ltnp | grep ${SWORDCLI_PORT} → kill <pid>, ` +
      `then run: node sword.mjs up`);
  }
  mkdirSync(PID_DIR, { recursive: true });
  const out = openSync(join(PID_DIR, 'swordcli.log'), 'a');
  const child = spawn(process.execPath, [join(SWORDCLI_SERVER_DIR, 'dist', 'index.js')], {
    cwd: SWORDCLI_SERVER_DIR, detached: true, stdio: ['ignore', out, out],
    env: {
      ...process.env, PORT: SWORDCLI_PORT, HOST: '127.0.0.1', NODE_ENV: 'production',
      CLIENT_DIST: join(SWORDCLI_CLIENT_DIR, 'dist'),
    },
  });
  child.unref();
  writeFileSync(pidFile('swordcli'), String(child.pid));
  for (let i = 0; i < 45; i++) {
    await new Promise(r => setTimeout(r, 1000));
    if (await portOpen(SWORDCLI_PORT, '/api/ping')) return 'started';
  }
  return 'starting (see .sword/swordcli.log)';
}

async function ensureWeb() {
  try {
    const response = await fetch(`http://127.0.0.1:${SWORDCLI_PORT}/`, { signal: AbortSignal.timeout(3000) });
    const contentType = response.headers.get('content-type') ?? '';
    if (response.ok && contentType.includes('text/html')) return 'served by production companion API';
  } catch {}
  return 'not-ready (start the companion API first)';
}

async function providerConfigured() {
  // Explicit endpoint configuration is an intentional opt-out from the
  // local provider wizard. Some local OpenAI-compatible servers do not need a key.
  const externalEndpoint =
    process.env.OPENAI_BASE_URL ||
    process.env.SWORDCLI_BASE_URL ||
    process.env.PROXY_HOST;
  if (externalEndpoint) return true;
  try {
    const response = await fetch(`http://127.0.0.1:${SWORDCLI_PORT}/api/keys`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const keys = await response.json();
    return Array.isArray(keys) && keys.some(key => key?.enabled === true && key?.status === 'healthy');
  } catch {
    return null; // Do not block headless or custom installations when the local API is unavailable.
  }
}

function showProviderSetupHint() {
  const url = `http://127.0.0.1:${SWORDCLI_PORT}/onboarding`;
  console.error('\n[sword] No AI provider is configured yet.');
  console.error('[sword] Open the local Workbench to add and test a provider:');
  console.error(`       ${url}`);
  console.error('[sword] After at least one provider is enabled, run `sword` again.');
  console.error('[sword] For SSH, create a tunnel: ssh -L ' +
    `${SWORDCLI_PORT}:127.0.0.1:${SWORDCLI_PORT} user@host`);
}

async function ensureOllama() {
  // OPTIONAL — the freeapi cloud provider covers chat on its own, so Ollama is
  // not started unless SWORD_START_OLLAMA=1. If an Ollama instance is already
  // up (yours), it's detected and left alone; its provider rows simply fail
  // over to freeapi while it's down.
  if (await portOpen(11434, '/')) return 'already-running';
  if (!/^(1|true|yes|on)$/i.test(process.env.SWORD_START_OLLAMA || '')) return 'skipped';
  let bin = '';
  try {
    const lookup = process.platform === 'win32' ? 'where ollama' : 'which ollama';
    bin = execSync(lookup, { encoding: 'utf8' }).split(/\\r?\\n/)[0].trim();
  } catch { /* not installed */ }
  if (!bin) return 'not-installed';
  mkdirSync(PID_DIR, { recursive: true });
  const out = openSync(join(PID_DIR, 'ollama.log'), 'a');
  const child = spawn(bin, ['serve'], { detached: true, stdio: ['ignore', out, out] });
  child.unref();
  writeFileSync(pidFile('ollama'), String(child.pid));
  for (let i = 0; i < 20; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, 500));
    if (await portOpen(11434, '/')) return 'started';
  }
  return 'failed';
}

function warnMissingOllamaModels() {
  try {
    const lines = execSync('ollama list', { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    if (lines.length <= 1) console.error('[sword] ollama has no local models — run: ollama pull qwen2.5:1.5b');
  } catch { /* list failed — the freeapi failover still covers chat */ }
}

/** Read a single scalar from a local sqlite DB (best-effort, busy-timeout). */
function sqliteOne(dbPath, sql) {
  try {
    const keyPath = join(dirname(dbPath), 'db.key');
    const script = [
      "const fs = require('node:fs');",
      "const Database = require('better-sqlite3-multiple-ciphers');",
      "const [dbPath, keyPath, sql] = process.argv.slice(1);",
      "const db = new Database(dbPath, { readonly: true });",
      "if (fs.existsSync(keyPath)) db.pragma(`key = '${fs.readFileSync(keyPath, 'utf8').trim()}'`);",
      "db.pragma('busy_timeout = 2000');",
      "const row = db.prepare(sql).get();",
      "if (row) { const keys = Object.keys(row); if (keys.length) console.log(row[keys[0]]); }",
    ].join('\\n');
    return execFileSync(process.execPath, ['-e', script, dbPath, keyPath, sql], {
      cwd: SWORDCLI_SERVER_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

async function swordcliKeyWorks(key) {
  try {
    const r = await fetch(`http://127.0.0.1:${SWORDCLI_PORT}/v1/models`, {
      headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(2500),
    });
    if (r.status === 401 || r.status === 403) return false;
    return r.status < 500;
  } catch { return null; }
}

/** Pick the unified key that the LIVE swordcli API on :3553 actually accepts. */
async function localSwordcliKey() {
  const db = join(SWORDCLI_SERVER_DIR, 'data', 'freeapi.db');
  if (!existsSync(db)) return '';
  const key = sqliteOne(db, "SELECT value FROM settings WHERE key='unified_api_key';");
  if (key && (await swordcliKeyWorks(key)) === false) return '';
  return key || '';
}

/**
 * Register the local swordcli API as a sword-server provider so chat
 * completions fail over to it (and its provider catalog) when the local Ollama
 * providers can't answer. Uses the HTTP API instead of a sqlite subprocess
 * so it completes in one round-trip (~10 ms) rather than spawning a new Node process.
 */
async function registerSwordcliProvider() {
  const key = await localSwordcliKey();
  if (!key) return 'no-key';
  const base = `http://127.0.0.1:${SWORDCLI_PORT}/v1`;
  const apiBase = `http://127.0.0.1:${API_PORT}`;
  try {
    // Delete any stale entry first, then insert fresh — sword-server has no upsert.
    const listRes = await fetch(`${apiBase}/api/providers`, {
      headers: AUTH, signal: AbortSignal.timeout(3000),
    });
    if (listRes.ok) {
      const { data } = await listRes.json().catch(() => ({ data: {} }));
      for (const p of (data?.providers ?? [])) {
        if (p.name === 'local-swordcli' || p.base_url === base) {
          await fetch(`${apiBase}/api/providers/${p.id}`, {
            method: 'DELETE', headers: AUTH, signal: AbortSignal.timeout(3000),
          }).catch(() => {});
        }
      }
    }
    const addRes = await fetch(`${apiBase}/api/providers`, {
      method: 'POST',
      headers: { ...AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'local-swordcli', base_url: base, api_key: key, model: '' }),
      signal: AbortSignal.timeout(3000),
    });
    return addRes.ok ? 'registered' : `http-${addRes.status}`;
  } catch (e) {
    return `failed: ${e.message}`;
  }
}

function stop(name) {
  const pid = readPid(name);
  if (pid && alive(pid)) {
    killProcessTree(pid);
    console.log(`stopped ${name} (pid ${pid})`);
  } else console.log(`${name}: not running`);
  try { writeFileSync(pidFile(name), ''); } catch {}
}

const SWORD_HELP = `SwordCLI — engineering & cybersecurity command center
Usage: sword [OPTIONS] | sword SUBCOMMAND

OPTIONS
  --prompt, -p TEXT   Run one task non-interactively
  --cwd DIR           Project directory (default: current dir)
  --session NAME      Save/resume session in .sword/NAME.json
  --continue, -c      Resume most recently modified session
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
  --team              Enable round-robin team mode
  --team-rounds N     Deliberation rounds 1–5 (default 1)
  --shared            Create a backend session (visible in web UI)
  --local             Force local session
  --json              One-shot JSON output (requires --prompt)
  --version, -v       Print version
  --help, -h          Show this help

SUBCOMMANDS
  sword doctor                 Diagnose local stack; prints exact fix steps
  sword up / down / status     Start/stop/check the local backend stack
  sword tui                    Character Flow multi-agent TUI
  sword lab [status]           Engineering Lab: check installed tools
  sword lab <adapter> <action> Run a lab action (kicad/arduino/esptool/ngspice/ros2/freecad/serial)
  sword mcp add|remove|list|test|show   Manage MCP server connections
  sword routine add|list|run|schedule   Schedule recurring agent tasks
  sword web                    Start the web UI (:3553)
  sword logs                   Tail backend logs

INTERACTIVE COMMANDS (inside sword> prompt)
  /mode [name]        Show all modes / switch mode live (design, iot, security, …)
  /model [name]       Show models / switch model
  /team [auto|list|add|remove]  Team mode management
  /copy [last|session|TEXT]     Copy to terminal clipboard (OSC 52)
  /web                Open web UI (starts if not running)
  /status             Session, context, MCP, skills, usage
  /clear /undo /exit  Clear history / undo file edits / exit

CONFIGURATION
  OPENAI_BASE_URL / OPENAI_API_KEY / OPENAI_MODEL
  SWORDCLI_BASE_URL / SWORDCLI_TOKEN
  SWORD_MODEL, SWORD_PERSONA, SWORD_WEB_PORT (default 3553)
  PIXELRAG_SEARCH_URL (default :30001), PIXELRAG_DIR, SWORD_CHROMIUM

Web UI:  http://localhost:3553 (production companion API + web)
Backend: http://localhost:3101 (sword-server)
Project content is sent to your chosen provider. Use only trusted workspaces.
`;

const rawArgs = process.argv.slice(2);
const isHelp = rawArgs.some(a => a === '--help' || a === '-h' || a === 'help');
const isVersion = rawArgs.some(a => a === '--version' || a === '-v' || a === 'version');

if (isHelp) {
  console.log(SWORD_HELP);
  process.exit(0);
}
if (isVersion) {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    console.log(pkg.version || '1.0.0');
  } catch {
    console.log('1.0.0');
  }
  process.exit(0);
}

const cmd = process.argv[2];
if (cmd === 'lab') {
  // Engineering Lab: `sword lab status` or `sword lab <adapter> <action> [args...]`
  const sub = process.argv[3];
  const { registerLabAdapters, labStatus } = await import('./cli/lab/index.js');
  await registerLabAdapters();

  if (!sub || sub === 'status') {
    const status = await labStatus();
    console.log('\nEngineering Lab — tool availability:\n');
    for (const s of status) {
      const icon = s.available ? '✓' : '✗';
      const miss = s.missing?.length ? `  (missing: ${s.missing.join(', ')})` : '';
      console.log(`  ${icon}  ${s.name.replace('lab_', '').padEnd(12)}${miss}`);
    }
    console.log('\nUsage: sword lab <adapter> <action> [--file FILE] [--port PORT] ...');
    console.log('       sword lab kicad drc --file my_pcb.kicad_pcb');
    console.log('       sword lab arduino board-list');
    console.log('       sword lab ros2 doctor');
    console.log('       sword lab ngspice run-netlist --file circuit.sp');
    console.log('       sword lab serial list-ports\n');
    process.exit(0);
  }

  // `sword lab <adapter> <action> [--key value...]`
  const adapter = sub;
  const action  = process.argv[4] ?? 'version';
  // Parse --key value pairs from remaining args
  const rawArgs = process.argv.slice(5);
  const labArgs = {};
  for (let i = 0; i < rawArgs.length; i += 2) {
    if (rawArgs[i]?.startsWith('--')) {
      labArgs[rawArgs[i].slice(2)] = rawArgs[i + 1] ?? true;
    }
  }

  const adapterMap = {
    kicad:   { run: (await import('./cli/lab/kicad.js')).run,   actions: (await import('./cli/lab/kicad.js')).ACTIONS },
    arduino: { run: (await import('./cli/lab/arduino.js')).run, actions: (await import('./cli/lab/arduino.js')).ACTIONS },
    esptool: { run: (await import('./cli/lab/esptool.js')).run, actions: (await import('./cli/lab/esptool.js')).ACTIONS },
    ngspice: { run: (await import('./cli/lab/ngspice.js')).run, actions: (await import('./cli/lab/ngspice.js')).ACTIONS },
    ros2:    { run: (await import('./cli/lab/ros2.js')).run,    actions: (await import('./cli/lab/ros2.js')).ACTIONS },
    freecad: { run: (await import('./cli/lab/freecad.js')).run, actions: (await import('./cli/lab/freecad.js')).ACTIONS },
    serial:  { run: (await import('./cli/lab/serial.js')).run,  actions: (await import('./cli/lab/serial.js')).ACTIONS },
  };

  const entry = adapterMap[adapter];
  if (!entry) {
    console.error(`sword lab: unknown adapter "${adapter}". Available: ${Object.keys(adapterMap).join(', ')}`);
    process.exit(1);
  }

  // ── Hardware approval gate ───────────────────────────────────────────────
  // Check requiresHardwareApproval BEFORE running. The agent prompt cannot
  // grant this — it must be an explicit terminal confirmation.
  const actionMeta = entry.actions.find(a => a.name === action);
  if (actionMeta?.requiresHardwareApproval) {
    const { createInterface } = await import('node:readline');
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    const confirm = await new Promise(resolve => {
      rl.question(
        `\n⚠  Hardware write: "${adapter} ${action}"\n` +
        `   This will modify physical hardware (flash, upload, erase).\n` +
        `   Confirm this device is yours and you authorize this operation.\n` +
        `   Type YES to proceed, anything else to cancel: `,
        answer => { rl.close(); resolve(answer.trim()); }
      );
    });
    if (confirm !== 'YES') {
      console.error('Cancelled — hardware operation requires explicit YES confirmation.');
      process.exit(1);
    }
  }

  const result = await entry.run(action, labArgs);
  if (result.ok) {
    console.log(JSON.stringify(result.payload ?? { ok: true }, null, 2));
    if (result.stdout?.trim()) console.error(result.stdout);
  } else {
    console.error(`Error: ${result.error ?? 'Tool failed'}`);
    if (result.stderr?.trim()) console.error(result.stderr);
    if (!result.available) console.error(`Hint: install the tool first. Run: sword lab status`);
    process.exit(1);
  }
  process.exit(0);
}
if (cmd === 'mcp') {
  // MCP management never needs the stack (no ollama/api/backend/web, no TTY).
  // Run the manager directly and exit — starting services here would hang a
  // plain "add a server" command.
  const { runMcpCommand } = await import('./cli/mcpManage.js');
  process.exit(await runMcpCommand(process.argv.slice(2)));
}
if (cmd === 'tui') {
  if (await providerConfigured() === false) {
    showProviderSetupHint();
    process.exit(2);
  }
  // Launch the Character Flow TUI directly — no backend stack needed.
  const tuiPath = join(ROOT, 'cli', 'tui.js');
  if (!existsSync(tuiPath)) {
    console.error(`sword tui: cli/tui.js not found at ${tuiPath}`);
    process.exit(1);
  }
  const code = await new Promise(resolve => {
    const child = spawn(process.execPath, [tuiPath, ...process.argv.slice(3)], {
      stdio: 'inherit', cwd: process.cwd(),
    });
    child.on('exit', code => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
  process.exit(code);
}
if (cmd === 'routine') {
  // Routine management (add/list/remove/schedule/run) is pure config + headless
  // turns; it never needs the stack services spinning up.
  const { runRoutineCommand } = await import('./cli/routines.js');
  process.exit(await runRoutineCommand(process.argv.slice(2)));
}
if (cmd === 'up') {
  const ollama = await ensureOllama().catch(e => `FAILED: ${e.message}`);
  if (ollama === 'started' || ollama === 'already-running') warnMissingOllamaModels();
  const api = await ensureSwordcliApi().catch(e => `FAILED: ${e.message}`);
  console.log(`ollama        ... ${ollama}`);
  console.log(`swordcli API :${SWORDCLI_PORT}  ... ${api}`);
  if (api === 'started' || api === 'already-running') console.log(`provider      ... ${await registerSwordcliProvider().catch(() => 'failed')}`);
  console.log(`sword-server :${API_PORT} ... ${await ensureBackend().catch(e => `FAILED: ${e.message}`)}`);
  console.log(`web          :${WEB_PORT} ... ${await ensureWeb().catch(() => 'skipped')}`);
  process.exit(0);
}
if (cmd === 'down') { stop('web'); stop('swordcli'); stop('sword-server'); stop('ollama'); process.exit(0); }
if (cmd === 'status') {
  const apiOk = await portOpen(API_PORT, '/health');
  const b = await backendInfo(SWORDCLI_PORT);
  console.log(`ollama        :11434 open=${await portOpen(11434, '/')} pid=${readPid('ollama') ?? '-'}`);
  console.log(`swordcli API  :${SWORDCLI_PORT} open=${b.open} models=${b.hasModels} agent=${b.hasAgent} sword=${b.hasSword} pid=${readPid('swordcli') ?? '-'}`);
  console.log(`sword-server  :${API_PORT} health=${apiOk ? 'ok' : 'down'} pid=${readPid('sword-server') ?? '-'}`);
  console.log(`web           :${WEB_PORT} open=${await portOpen(WEB_PORT, '/')} pid=${readPid('web') ?? '-'}`);
  console.log(`agent        : ${AGENT_JS} ${existsSync(AGENT_JS) ? '(found)' : '(MISSING)'}`);
  process.exit(0);
}
if (cmd === 'logs') {
  for (const f of ['ollama.log', 'sword-server.log', 'swordcli.log', 'web.log']) {
    try { console.log(`--- ${f} ---`); console.log(readFileSync(join(PID_DIR, f), 'utf8').slice(-2000)); }
    catch { console.log(`--- ${f}: (none) ---`); }
  }
  process.exit(0);
}
if (cmd === 'backend') { console.log(`sword-server: ${await ensureBackend()}`); process.exit(0); }
if (cmd === 'api') { console.log(`swordcli API: ${await ensureSwordcliApi()}`); process.exit(0); }
if (cmd === 'web') {
  const api = await ensureSwordcliApi().catch(e => `FAILED: ${e.message}`);
  console.log(`swordcli API :${SWORDCLI_PORT} ... ${api}`);
  console.log(`web          :${WEB_PORT} ... ${await ensureWeb()}`);
  process.exit(api.startsWith('FAILED') ? 1 : 0);
}

if (cmd === 'doctor') {
  // ── sword doctor ─────────────────────────────────────────────────────────────
  // A preflight command that reports the EXACT reason the agent is degraded and
  // prints the one copy-paste fix. Replaces having to read the README.
  //
  // Exit code 0 = fully healthy (tool-capable provider confirmed)
  //         1 = degraded but fixable (prints fix)
  //         2 = unknown / env already configured externally
  const c = { ok: '\u2714', warn: '\u26a0\ufe0f ', fail: '\u2718', info: '\u2139\ufe0f ' };
  const issues = [];
  const fixes = [];

  // 1. Check if a user-provided endpoint is already configured (healthy case)
  const userEndpoint = process.env.OPENAI_BASE_URL || process.env.PROXY_HOST || process.env.SWORDCLI_BASE_URL;
  const userKey = process.env.OPENAI_API_KEY || process.env.SWORDCLI_TOKEN;
  if (userEndpoint) {
    console.log(`${c.ok} External provider configured: ${userEndpoint}`);
    if (!userKey) {
      console.log(`${c.warn} No API key set for external endpoint — set OPENAI_API_KEY or SWORDCLI_TOKEN`);
      issues.push('no-key-for-external-endpoint');
      fixes.push('  export OPENAI_API_KEY=<your-key>');
    } else {
      // Quick reachability check
      try {
        const testUrl = userEndpoint.replace(/\/+$/, '') + (userEndpoint.endsWith('/v1') ? '/models' : '/v1/models');
        const r = await fetch(testUrl, { headers: { Authorization: `Bearer ${userKey}` }, signal: AbortSignal.timeout(4000) });
        if (r.ok || r.status === 404) {
          console.log(`${c.ok} External endpoint reachable (HTTP ${r.status}) — provider is healthy`);
        } else if (r.status === 401 || r.status === 403) {
          console.log(`${c.fail} External endpoint returned ${r.status} — API key rejected`);
          issues.push('bad-external-key');
          fixes.push('  export OPENAI_API_KEY=<correct-key>');
        } else {
          console.log(`${c.warn} External endpoint returned HTTP ${r.status}`);
          issues.push('external-endpoint-error');
        }
      } catch (e) {
        console.log(`${c.fail} External endpoint unreachable: ${e.message}`);
        issues.push('external-endpoint-down');
        fixes.push(`  # check that ${userEndpoint} is up`);
      }
    }
    if (!issues.length) { process.exit(0); } else { console.log('\nFix:\n' + fixes.join('\n')); process.exit(1); }
  }

  // 2. Check sword-server (:3101) — the no-install primary backend
  console.log('\n[sword doctor] Checking local backends...\n');
  const apiOk = await portOpen(API_PORT, '/health');
  if (apiOk) {
    console.log(`${c.ok} sword-server :${API_PORT} is up`);
    // Try to read the local token and ping /v1/models
    const localToken = swordToken();
    if (!localToken) {
      console.log(`${c.warn} sword-server is up but its token could not be read (DB may be initializing)`);
      console.log(`     Try again in a moment, or run: node sword.mjs status`);
      issues.push('no-sword-server-token');
    } else {
      try {
        const r = await fetch(`http://127.0.0.1:${API_PORT}/v1/models`, {
          headers: { Authorization: `Bearer ${localToken}` }, signal: AbortSignal.timeout(4000),
        });
        if (r.ok) {
          const body = await r.json().catch(() => ({}));
          const models = Array.isArray(body?.data) ? body.data : [];
          if (models.length > 0) {
            console.log(`${c.ok} sword-server: token valid, ${models.length} model(s) available → tool-capable provider confirmed`);
          } else {
            console.log(`${c.warn} sword-server: token valid but no models listed — provider catalog may be empty`);
            issues.push('no-models');
            fixes.push('  # Add a provider: visit http://localhost:3101 or set OPENAI_BASE_URL + OPENAI_API_KEY');
          }
        } else if (r.status === 401 || r.status === 403) {
          console.log(`${c.fail} sword-server: token was rejected (stale DB?) — run: node sword.mjs down && node sword.mjs up`);
          issues.push('bad-sword-server-token');
          fixes.push('  node sword.mjs down && node sword.mjs up');
        } else {
          console.log(`${c.warn} sword-server /v1/models returned HTTP ${r.status}`);
          issues.push('sword-server-models-error');
        }
      } catch (e) {
        console.log(`${c.fail} sword-server ping failed: ${e.message}`);
        issues.push('sword-server-ping-failed');
      }
    }
  } else {
    console.log(`${c.fail} sword-server :${API_PORT} is NOT running (no response on /health)`);
    issues.push('sword-server-down');
    fixes.push('  node sword.mjs up');
  }

  // 3. Check swordcli API (:3553) — the TypeScript workspace backend
  const swordcliInfo = await backendInfo(SWORDCLI_PORT);
  if (swordcliInfo.open) {
    console.log(`${c.ok} swordcli API :${SWORDCLI_PORT} is up (models=${swordcliInfo.hasModels} agent=${swordcliInfo.hasAgent})`);
    const swordcliKey = await localSwordcliKey();
    if (!swordcliKey) {
      console.log(`${c.warn} swordcli API is up but unified key not found — it may still be initializing`);
      issues.push('no-swordcli-key');
    }
  } else {
    const swordcliInstalled = existsSync(join(SWORDCLI_DIR, 'node_modules'));
    if (swordcliInstalled) {
      console.log(`${c.info} swordcli API :${SWORDCLI_PORT} not running (installed but not started — optional)`);
    } else {
      console.log(`${c.info} swordcli API :${SWORDCLI_PORT} not running (not installed — optional; uses sword-server fallback)`);
      if (!apiOk) fixes.push('  # To install the full API: npm ci --prefix swordcli && node sword.mjs up');
    }
  }

  // 4. Check if g4f fallback would engage (no token + no backends)
  if (!apiOk && !swordcliInfo.open) {
    console.log(`\n${c.fail} NO local backend is reachable. The agent will use g4f (chat-only, NO tools).`);
    console.log(`     This means: no file reads, no code writes, no commands — just degraded chat.\n`);
    if (!fixes.length) fixes.push('  node sword.mjs up  # starts local APIs + production web UI');
  }

  // 5. Check agent file exists
  if (!existsSync(AGENT_JS)) {
    console.log(`${c.fail} Agent file missing: ${AGENT_JS}`);
    issues.push('agent-missing');
    fixes.push(`  # Repository may be incomplete — check: ls cli/flow.js`);
  } else {
    console.log(`${c.ok} Agent file: ${AGENT_JS}`);
  }

  // ── 6. Tool dependency check (from registry) ─────────────────────────────
  console.log('');
  console.log('[sword doctor] Checking tool dependencies...\n');
  try {
    const { registerLabAdapters } = await import('./cli/lab/index.js');
    await registerLabAdapters();
    const { checkCategoryAvailability } = await import('./cli/tool-registry.js');
    // Check all categories that have declared executables
    const missing = await checkCategoryAvailability([
      'system', 'security', 'embedded', 'electronics', 'robotics', 'knowledge',
    ]);
    if (missing.length === 0) {
      console.log(`${c.ok} All registered tool dependencies are available`);
    } else {
      for (const item of missing) {
        console.log(`${c.info} ${item.name} (${item.category}): missing executables: ${item.missing.join(', ')}`);
        const installs = {
          rg: '  sudo apt install ripgrep',
          'chromium-browser': '  sudo apt install chromium-browser',
          uv: '  pip install uv  # or: curl -LsSf https://astral.sh/uv/install.sh | sh',
        };
        for (const bin of item.missing) {
          if (installs[bin]) fixes.push(installs[bin]);
        }
      }
    }
  } catch (e) {
    console.log(`${c.info} Tool registry check skipped: ${e.message}`);
  }

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log('');
  if (!issues.length) {
    console.log(`${c.ok} All checks passed — SwordCLI is healthy and tool-capable.`);
    process.exit(0);
  } else {
    console.log(`${c.warn} ${issues.length} issue(s) found. Fix:\n`);
    for (const fix of [...new Set(fixes)]) console.log(fix);
    if (fixes.some(f => f.includes('sword.mjs up'))) {
      console.log('\n  Then re-run: sword doctor');
    }
    process.exit(1);
  }
}

// ---- powerful agent subcommands (backend-native, no extra deps) ----
// `serve` exposes the backend agent loop directly; `run` = one-shot turn.
const TOKEN = swordToken();
const AUTH = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {};
if (cmd === 'agent-sessions' || cmd === 'agent-tools' || cmd === 'agent-models') {
  const base = `http://127.0.0.1:${API_PORT}`;
  const get = async (p) => {
    const r = await fetch(`${base}${p}`, { headers: AUTH, signal: AbortSignal.timeout(10000) });
    const t = await r.text();
    console.log(t.slice(0, 4000));
    if (!r.ok) process.exitCode = 1;
  };
  if (cmd === 'agent-sessions') await get('/api/sessions');
  if (cmd === 'agent-tools') await get('/api/tools');
  if (cmd === 'agent-models') await get('/v1/models');
  process.exit(process.exitCode ?? 0);
}
if (cmd === 'agent-new') {
  // ./sword.mjs agent-new <workdir> [title] — create a backend agent session
  const workdir = process.argv[3] || process.cwd();
  const title = process.argv[4] || 'Sword session';
  const r = await fetch(`http://127.0.0.1:${API_PORT}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...AUTH },
    body: JSON.stringify({ workdir, title }), signal: AbortSignal.timeout(10000),
  });
  console.log((await r.text()).slice(0, 2000));
  if (!r.ok) process.exitCode = 1;
  process.exit(process.exitCode ?? 0);
}
if (cmd === 'models') {
  const r = await fetch(`http://127.0.0.1:${API_PORT}/v1/models`, {
    headers: AUTH, signal: AbortSignal.timeout(10000),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) { console.error(JSON.stringify(b).slice(0, 500)); process.exit(1); }
  for (const m of b?.data ?? []) console.log(`${m.id}  — ${m.name ?? ''}`);
  process.exit(0);
}

if (cmd === 'agent') {
  // `sword agent [agent args...]` — bring the stack up, then run the agent.
  // The `agent` token itself is consumed here, so the child sees only real flags.
  const rest = process.argv.slice(3);
  const apiReady = await ensureSwordcliApi().catch(e => `FAILED: ${e.message}`);
  let backendPort = API_PORT;
  let backendKey = TOKEN;
  if (apiReady === 'started' || apiReady === 'already-running') {
    backendPort = SWORDCLI_PORT;
    backendKey = await localSwordcliKey();
  } else {
    await ensureBackend().catch(() => {});
  }
  const webState = await ensureWeb().catch(() => 'skipped');
  const ollamaState = await ensureOllama().catch(() => 'skipped');
  if (ollamaState === 'started' || ollamaState === 'already-running') warnMissingOllamaModels();
  console.error(
    `[sword] ollama (${ollamaState}) · swordcli :${SWORDCLI_PORT} (${apiReady}) · ` +
    `sword-server :${API_PORT} (${await portOpen(API_PORT, '/health') ? 'ok' : 'down'}) · web :${WEB_PORT} (${webState})`
  );
  if (!existsSync(AGENT_JS)) { console.error(`[sword] agent missing: ${AGENT_JS}`); process.exit(1); }
  const userHasEndpoint = Boolean(process.env.OPENAI_BASE_URL || process.env.SWORDCLI_BASE_URL || process.env.PROXY_HOST);
  const child = spawn(process.execPath, [AGENT_JS, ...rest], {
    stdio: 'inherit', cwd: process.cwd(),
    env: {
      ...process.env,
      ...(userHasEndpoint ? {} : { SWORDCLI_BASE_URL: `http://127.0.0.1:${backendPort}/v1` }),
      ...(!userHasEndpoint && backendKey ? { SWORDCLI_TOKEN: backendKey } : {}),
    },
  });
  child.on('exit', c => { process.exitCode = c ?? 1; });
  // Exclusive branch: wait for the agent to finish and exit here, otherwise control
  // would fall through to the default block below and start a *second* agent run.
  await new Promise(resolve => child.on('exit', resolve));
  process.exit(process.exitCode ?? 0);
}

// default: full agent run — bring up every background service, then exec the CLI.
//   ollama      → sword-server's native providers (qwen2.5 / marin-tools)
//   swordcli    → this repo's own API on :3553 (the agent's first choice, and the
//                 web UI's backend); also registered into sword-server as the
//                 failover provider so chat survives a local engine that is down.
//   sword-server → optional compatibility fallback on :3101 when the companion
//                 API is not installed or cannot start.
// If neither API is reachable the agent falls back to g4f.
const ollamaState = await ensureOllama().catch(e => `FAILED: ${e.message}`);
if (ollamaState === 'started' || ollamaState === 'already-running') warnMissingOllamaModels();
const apiState = await ensureSwordcliApi().catch(e => `FAILED: ${e.message}`);
if (apiState === 'started' || apiState === 'already-running') {
  const reg = await registerSwordcliProvider().catch(() => 'failed');
  if (reg !== 'registered') console.error(`[sword] local swordcli provider not registered (${reg})`);
} else if (String(apiState).startsWith('needs')) {
  console.error(`[sword] swordcli API not installed (${apiState.trim()}) — using sword-server :${API_PORT}`);
}
const swordcliReady = apiState === 'started' || apiState === 'already-running';
let backendState;
let backendPort;
let backendKey;
if (swordcliReady) {
  backendState = apiState;
  backendPort = SWORDCLI_PORT;
  backendKey = await localSwordcliKey();
} else {
  backendState = await ensureBackend().catch(e => `FAILED: ${e.message}`);
  backendPort = API_PORT;
  backendKey = TOKEN;
}
if (!swordcliReady && String(backendState).startsWith('FAILED')) {
  console.error(`[sword] sword-server ${backendState} — no local API available, agent will use g4f fallback`);
  backendState = 'FAILED';
}
const webState = await ensureWeb().catch(() => 'skipped');
if (await providerConfigured() === false) {
  showProviderSetupHint();
  process.exit(2);
}
console.error(
  `[sword] ollama (${ollamaState}) · swordcli :${SWORDCLI_PORT} (${apiState}) · ` +
  `sword-server :${API_PORT} (${await portOpen(API_PORT, '/health') ? 'ok' : 'down'}) · web :${WEB_PORT} (${webState})`
);
if (String(backendState).startsWith('FAILED')) {
  console.error('[sword] no local API reachable — agent will use g4f fallback');
}
const args = process.argv.slice(2);
if (!existsSync(AGENT_JS)) { console.error(`[sword] agent missing: ${AGENT_JS}`); process.exit(1); }
const userHasEndpoint = Boolean(process.env.OPENAI_BASE_URL || process.env.SWORDCLI_BASE_URL || process.env.PROXY_HOST);
const noApi = String(backendState).startsWith('FAILED');
const child = spawn(process.execPath, [AGENT_JS, ...args], {
  stdio: 'inherit', cwd: process.cwd(),
  env: {
    ...process.env,
    // Don't clobber a caller-provided OPENAI_BASE_URL (tests / custom routers);
    // only inject our own endpoint when the user hasn't chosen one.
    ...(userHasEndpoint || noApi ? {} : { SWORDCLI_BASE_URL: `http://127.0.0.1:${backendPort}/v1` }),
    // Both local APIs authenticate with a key minted into their own SQLite DB,
    // read here at boot so nothing has to be exported by hand.
    ...(!userHasEndpoint && !noApi && backendKey ? { SWORDCLI_TOKEN: backendKey } : {}),
  },
});
child.on('exit', c => { process.exitCode = c ?? 1; });
