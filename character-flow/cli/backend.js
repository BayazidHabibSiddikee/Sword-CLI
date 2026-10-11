import { createRequire } from 'node:module';
import { existsSync, realpathSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { execFileSync } from 'node:child_process';

// Local API databases that may hold the CLI's credential. Every candidate is
// inside this repository (the swordcli API background and the plain-node
// sword-server), so a fresh clone never depends on an external project.
const FREEAPI_DBS = [
  '../swordcli/server/data/freeapi.db',
  '../../swordcli/server/data/freeapi.db',
  '../GET_API/server/data/freeapi.db',
  '../../GET_API/server/data/freeapi.db',
];
const SWORD_SERVER_DBS = [
  '../sword-server/data/sword.db',
  '../../sword-server/data/sword.db',
];

/** sword-server (:3101) keeps its token under `api_token`; freeapi backends (:3001) under `unified_api_key`. */
function dbCandidates(baseHref) {
  let port = '';
  try { port = new URL(baseHref).port; } catch { /* default order */ }
  const candidates = [];
  if (process.env.SWORD_DB_FILE?.trim()) {
    candidates.push({ rel: process.env.SWORD_DB_FILE.trim(), key: port === '3101' ? 'api_token' : 'unified_api_key' });
  }
  const freeapi = FREEAPI_DBS.map(rel => ({ rel, key: 'unified_api_key' }));
  const swordServer = SWORD_SERVER_DBS.map(rel => ({ rel, key: 'api_token' }));
  if (port === '3101') {
    candidates.push(...swordServer, ...freeapi);
  } else {
    candidates.push(...freeapi, ...swordServer);
  }
  return candidates;
}

function readKeyFromDb({ rel, key }) {
  let filePath;
  try {
    if (rel.startsWith('/') || rel.match(/^[A-Za-z]:[\\/]/)) {
      filePath = rel;
    } else {
      const baseFile = realpathSync(fileURLToPath(import.meta.url));
      const dbUrl = new URL(rel, 'file://' + baseFile);
      filePath = fileURLToPath(dbUrl);
    }
  } catch {
    return null;
  }
  if (!existsSync(filePath)) return null;

  const dir = path.dirname(filePath);
  const keyPath = path.join(dir, 'db.key');
  let dbKey = null;
  if (existsSync(keyPath)) {
    try { dbKey = readFileSync(keyPath, 'utf8').trim(); } catch {}
  }

  // 1. Try better-sqlite3-multiple-ciphers (for SQLCipher encrypted databases)
  try {
    let Database;
    try {
      const targetRequire = createRequire(new URL('../package.json', 'file://' + filePath));
      Database = targetRequire('better-sqlite3-multiple-ciphers');
    } catch {
      const localRequire = createRequire(import.meta.url);
      Database = localRequire('better-sqlite3-multiple-ciphers');
    }
    const db = new Database(filePath);
    try {
      if (dbKey) db.pragma(`key = '${dbKey}'`);
      const value = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
      if (typeof value === 'string' && value.trim()) return value.trim();
    } finally {
      try { db.close(); } catch {}
    }
  } catch {}

  // 2. Try plain better-sqlite3
  try {
    let Database;
    try {
      const targetRequire = createRequire(new URL('../package.json', 'file://' + filePath));
      Database = targetRequire('better-sqlite3');
    } catch {
      const localRequire = createRequire(import.meta.url);
      Database = localRequire('better-sqlite3');
    }
    const db = new Database(filePath, { readonly: true, fileMustExist: true });
    try {
      const value = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
      if (typeof value === 'string' && value.trim()) return value.trim();
    } finally {
      try { db.close(); } catch {}
    }
  } catch {}

  // 2. Fallback to sqlite3 CLI
  try {
    const out = execFileSync('sqlite3', [filePath, `SELECT value FROM settings WHERE key='${key}';`], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) return out;
  } catch {
    // sqlite3 CLI not available or errored
  }

  return null;
}

/**
 * Check a candidate key against the backend we're about to use, so a machine
 * running several local backends (each with its own unified key) picks the one
 * the target actually accepts. Returns null when the backend is unreachable.
 */
async function keyWorks(baseHref, key) {
  try {
    const base = baseHref.replace(/\/+$/, '');
    const r = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2500),
    });
    if (r.status === 401 || r.status === 403) return false;
    return r.status < 500;
  } catch { return null; }
}

export async function readLocalUnifiedKey(base = 'http://127.0.0.1:3001/v1') {
  const candidates = dbCandidates(base);
  const tried = [];
  const keys = [];
  for (const c of candidates) {
    tried.push(c.rel);
    const k = readKeyFromDb(c);
    if (k && !keys.includes(k)) keys.push(k);
  }
  if (!keys.length) {
    console.error(`[backend] Could not read local unified key (tried: ${tried.join(', ')}); falling back to g4f.`);
    return null;
  }
  if (keys.length === 1) return keys[0];
  for (const k of keys) if (await keyWorks(base, k) === true) return k;
  return keys[0]; // backend offline — best effort, candidate order decides
}

export async function configureSwordBackend(env, readKey = readLocalUnifiedKey, opts = {}) {
  const allowSilentFallback = opts.allowSilentFallback === true;
  // Preserve intentionally configured providers, including test/mock endpoints.
  if (!env.SWORDCLI_BASE_URL && (env.OPENAI_BASE_URL || env.PROXY_HOST)) return { ...env };
  const base = new URL(env.SWORDCLI_BASE_URL || 'http://127.0.0.1:3001/v1');
  if (base.username || base.password || base.search || base.hash) throw new Error('Backend URL must not contain credentials, query or fragment');
  const localBackend = base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
    && (base.port === '3001' || base.port === '3101') && ['/', '/v1', '/v1/'].includes(base.pathname);
  if (!localBackend && !env.SWORDCLI_TOKEN) throw new Error('Set SWORDCLI_TOKEN for an explicitly configured backend; local credentials are never sent elsewhere.');
  if (!localBackend && base.protocol !== 'https:') throw new Error('Remote backends require HTTPS');
  const url = base.href.replace(/\/+$/, '');
  const openaiBase = url.endsWith('/v1') ? url : `${url}/v1`;
  const key = env.SWORDCLI_TOKEN || await readKey(openaiBase);
  if (typeof key !== 'string' || !key.trim()) {
    const reason = 'Missing unified API key: start the local Sword backend or set OPENAI_BASE_URL/OPENAI_API_KEY/SWORDCLI_BASE_URL/SWORDCLI_TOKEN.';
    if (allowSilentFallback) return { ...env, _swordG4fFallback: true, _swordG4fReason: reason };
    throw new Error(reason);
  }
  return { ...env, OPENAI_BASE_URL: openaiBase, OPENAI_API_KEY: key };
}
