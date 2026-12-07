// Minimal Sword backend — independent of freellmapi.
// Data model (SQLite, sword.db):
//   providers(id, name, base_url, api_key, model, enabled, created_at)
//   sessions(id, title, workdir, model, created_at, updated_at)
//   messages(id, session_id, role, content, tool_calls, tool_call_id, name, created_at)
//   settings(key, value) — holds routing strategy + generated bearer token
import Database from 'better-sqlite3-multiple-ciphers';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.SWORD_DATA_DIR || path.join(here, '..', 'data');
export const DB_FILE = process.env.SWORD_DB_FILE || path.join(DATA_DIR, 'sword.db');

let db = null;

export function getDb() {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const fresh = !fs.existsSync(DB_FILE);

  let dbKey = 'default_secret';
  const keyPath = path.resolve(DATA_DIR, 'db.key');
  if (fs.existsSync(keyPath)) {
    dbKey = fs.readFileSync(keyPath, 'utf8').trim();
  } else {
    dbKey = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, dbKey, { mode: 0o600 });
  }

  db = new Database(DB_FILE);
  
  let needsKey = false;
  try {
    db.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (err) {
    if (err.message.includes('file is not a database') || err.message.includes('encrypted') || err.message.includes('not an error')) {
      needsKey = true;
    } else {
      throw err;
    }
  }

  if (needsKey) {
    db.pragma(`key = '${dbKey}'`);
  } else {
    db.pragma('journal_mode = DELETE');
    db.pragma(`rekey = '${dbKey}'`);
  }

  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS mcp_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      command TEXT NOT NULL DEFAULT '',
      args TEXT NOT NULL DEFAULT '',
      env TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      base_url TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      workdir TEXT NOT NULL DEFAULT '',
      model TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      tool_calls TEXT,
      tool_call_id TEXT,
      name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  // Single bearer token that gates the API (CLI + web send it as Bearer).
  // Generated once on first boot, printed to stdout, persisted in settings.
  let token = getSetting('api_token');
  if (!token) {
    token = 'sword-' + crypto.randomBytes(24).toString('hex');
    setSetting('api_token', token);
    // Suppress token output during automated tests to avoid credential-shaped
    // strings appearing in CI logs.
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[sword-server] generated API token: ${token}`);
      console.log(`[sword-server] export it as SWORD_TOKEN, or paste it into the web UI.`);
    }
  }
  if (fresh) console.log(`[sword-server] database created at ${DB_FILE}`);
  return db;
}

export function getSetting(key) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row?.value;
}

export function setSetting(key, value) {
  getDb().prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Close the process-wide SQLite connection so Windows can remove or replace the DB file. */
export function closeDb() {
  if (!db) return;
  const current = db;
  db = null;
  current.close();
}

/** Import provider keys from the freellmapi DB (one-time copy, then independent). */
export function importFromFreeDb(freeDbPath, encryptionKeyHex) {
  if (!freeDbPath || !fs.existsSync(freeDbPath)) return { imported: 0, reason: 'no freellmapi db found' };
  let src;
  try {
    src = new Database(freeDbPath, { readonly: true });
  } catch (e) {
    return { imported: 0, reason: String(e?.message ?? e) };
  }
  try {
    const encKeyHex = encryptionKeyHex || process.env.ENCRYPTION_KEY;
    if (!/^[0-9a-fA-F]{64}$/.test(encKeyHex || '')) {
      return { imported: 0, total: 0, reason: 'ENCRYPTION_KEY must be configured as 64 hexadecimal characters' };
    }
    const keyBuf = Buffer.from(encKeyHex, 'hex');

    const providerDefaults = {
      openrouter: { url: 'https://openrouter.ai/api/v1', model: 'auto' },
      groq: { url: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
      cerebras: { url: 'https://api.cerebras.ai/v1', model: 'llama3.3-70b' },
      mistral: { url: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
      google: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
      github: { url: 'https://models.inference.ai.azure.com', model: 'gpt-4o-mini' },
      huggingface: { url: 'https://router.huggingface.co/v1', model: 'meta-llama/Llama-3.3-70B-Instruct' },
      zhipu: { url: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
      opencode: { url: 'https://opencode.ai/api/v1', model: 'deepseek-v4-flash-free' },
      ollama: { url: 'http://localhost:11434/api', model: 'qwen2.5:1.5b' },
    };

    let imported = 0;
    const rows = src.prepare("SELECT * FROM api_keys").all();
    const decryptedRows = [];
    for (const row of rows) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(row.iv, 'hex'));
        decipher.setAuthTag(Buffer.from(row.auth_tag, 'hex'));
        const decrypted = decipher.update(row.encrypted_key, 'hex', 'utf8') + decipher.final('utf8');
        decryptedRows.push({ row, decrypted });
      } catch {
        return { imported: 0, total: rows.length, reason: `failed to decrypt api_keys row ${row.id}` };
      }
    }
    const targetDb = getDb();

    for (const { row, decrypted } of decryptedRows) {
      let pUrl = row.base_url;
      let pKey = decrypted;
      let pModel = '';

      if (row.platform === 'cloudflare') {
        const sep = pKey.indexOf(':');
        if (sep !== -1) {
          const accountId = pKey.slice(0, sep);
          const token = pKey.slice(sep + 1);
          pUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`;
          pKey = token;
          pModel = '@cf/meta/llama-3.3-70b-instruct';
        }
      } else if (providerDefaults[row.platform]) {
        if (!pUrl) pUrl = providerDefaults[row.platform].url;
        pModel = providerDefaults[row.platform].model;
      }

      if (!pUrl) continue;

      const exists = targetDb.prepare('SELECT id FROM providers WHERE name = ? AND api_key = ?').get(row.platform, pKey);
      if (!exists) {
        targetDb.prepare(`
          INSERT INTO providers (name, base_url, api_key, model, enabled)
          VALUES (?, ?, ?, ?, ?)
        `).run(row.platform, pUrl, pKey, pModel, row.enabled !== undefined ? row.enabled : 1);
        imported++;
      }
    }

    return { imported, total: rows.length };
  } finally {
    src.close();
  }
}
