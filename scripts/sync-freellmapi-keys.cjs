const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const PlainDatabase = require('better-sqlite3');
const CipherDatabase = require(path.resolve(__dirname, '../swordcli/node_modules/better-sqlite3-multiple-ciphers'));

// 1. Determine Source
let srcDbPath = path.resolve(process.env.HOME || os.homedir(), 'freellmapi/server/data/freeapi.db');
if (!fs.existsSync(srcDbPath)) {
  srcDbPath = path.resolve(__dirname, '../GET_API/server/data/freeapi.db');
}
if (!fs.existsSync(srcDbPath)) {
  console.error('[sync] Source freeapi.db not found at', srcDbPath);
  process.exit(1);
}

const srcEnvPath = path.resolve(path.dirname(srcDbPath), '../../.env');
if (!fs.existsSync(srcEnvPath)) {
  throw new Error(`[sync] Encryption configuration not found: ${srcEnvPath}`);
}
const envContent = fs.readFileSync(srcEnvPath, 'utf8');
const keyAssignments = [...envContent.matchAll(/^\s*ENCRYPTION_KEY\s*=\s*([^\r\n]*)$/gm)];
const srcEncKeyHex = keyAssignments[0]?.[1].trim();
if (keyAssignments.length !== 1 || !/^[0-9a-fA-F]{64}$/.test(srcEncKeyHex || '')) {
  throw new Error(`[sync] ${srcEnvPath} must contain exactly one 64-character hexadecimal ENCRYPTION_KEY`);
}
const srcEncKey = Buffer.from(srcEncKeyHex, 'hex');

console.log('[sync] Reading keys from source:', srcDbPath);
const srcDb = new PlainDatabase(srcDbPath, { readonly: true });
const rawKeys = srcDb.prepare('SELECT * FROM api_keys').all();

const decryptedKeys = [];
for (const row of rawKeys) {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', srcEncKey, Buffer.from(row.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(row.auth_tag, 'hex'));
    let val = decipher.update(row.encrypted_key, 'hex', 'utf8');
    val += decipher.final('utf8');
    decryptedKeys.push({
      platform: row.platform,
      label: row.label || '',
      status: row.status || 'healthy',
      enabled: row.enabled !== undefined ? row.enabled : 1,
      base_url: row.base_url || null,
      decrypted: val
    });
  } catch (err) {
    srcDb.close();
    throw new Error(`[sync] Failed to decrypt source API-key row ${row.id}`, { cause: err });
  }
}
console.log(`[sync] Successfully decrypted ${decryptedKeys.length} keys from source.`);

// 2. Sync to swordcli/server/data/freeapi.db
const swordcliDbPath = path.resolve(__dirname, '../swordcli/server/data/freeapi.db');
const swordcliKeyPath = path.resolve(__dirname, '../swordcli/server/data/db.key');
if (fs.existsSync(swordcliDbPath) && fs.existsSync(swordcliKeyPath)) {
  const dbKey = fs.readFileSync(swordcliKeyPath, 'utf8').trim();
  const swordcliDb = new CipherDatabase(swordcliDbPath);
  swordcliDb.pragma(`key = '${dbKey}'`);

  let targetEncKeyHex = swordcliDb.prepare("SELECT value FROM settings WHERE key = 'encryption_key'").get()?.value;
  if (!targetEncKeyHex) {
    targetEncKeyHex = srcEncKeyHex;
    swordcliDb.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('encryption_key', ?)").run(targetEncKeyHex);
  }
  const targetEncKey = Buffer.from(targetEncKeyHex, 'hex');

  // Insert/Update decrypted keys
  let insertedKeys = 0;
  for (const k of decryptedKeys) {
    // Check if duplicate platform with same decrypted value already exists
    const existing = swordcliDb.prepare('SELECT * FROM api_keys WHERE platform = ?').all(k.platform);
    let duplicate = false;
    for (const ex of existing) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', targetEncKey, Buffer.from(ex.iv, 'hex'));
        decipher.setAuthTag(Buffer.from(ex.auth_tag, 'hex'));
        let d = decipher.update(ex.encrypted_key, 'hex', 'utf8') + decipher.final('utf8');
        if (d === k.decrypted) {
          duplicate = true;
          break;
        }
      } catch {}
    }
    if (!duplicate) {
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv('aes-256-gcm', targetEncKey, iv);
      let encrypted = cipher.update(k.decrypted, 'utf8', 'hex') + cipher.final('hex');
      let authTag = cipher.getAuthTag().toString('hex');

      swordcliDb.prepare(`
        INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled, base_url)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(k.platform, k.label, encrypted, iv.toString('hex'), authTag, k.status, k.enabled, k.base_url);
      insertedKeys++;
    }
  }
  console.log(`[sync] Inserted ${insertedKeys} new keys into swordcli/server/data/freeapi.db`);

  // Sync models
  try {
    swordcliDb.pragma('foreign_keys = OFF');
    const srcModels = srcDb.prepare('SELECT * FROM models').all();
    const cols = Object.keys(srcModels[0]);
    const placeholders = cols.map(c => '@' + c).join(', ');
    const insertModel = swordcliDb.prepare(`
      INSERT OR REPLACE INTO models (${cols.join(', ')})
      VALUES (${placeholders})
    `);
    const insertManyModels = swordcliDb.transaction((models) => {
      for (const m of models) insertModel.run(m);
    });
    insertManyModels(srcModels);
    console.log(`[sync] Synced ${srcModels.length} models into swordcli/server/data/freeapi.db`);
  } catch (err) {
    console.error('[sync] Error syncing models:', err.message);
  } finally {
    swordcliDb.pragma('foreign_keys = ON');
  }

  // Sync quirks & targets & fallback_config
  swordcliDb.pragma('foreign_keys = OFF');
  for (const tbl of ['quirks', 'quirk_targets', 'fallback_config']) {
    try {
      const rows = srcDb.prepare(`SELECT * FROM ${tbl}`).all();
      if (rows.length > 0) {
        const cols = Object.keys(rows[0]);
        const placeholders = cols.map(() => '?').join(', ');
        const insertStmt = swordcliDb.prepare(`INSERT OR REPLACE INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders})`);
        const insertTx = swordcliDb.transaction((items) => {
          for (const item of items) insertStmt.run(...cols.map(c => item[c]));
        });
        insertTx(rows);
        console.log(`[sync] Synced ${rows.length} rows into ${tbl}`);
      }
    } catch (err) {
      console.error(`[sync] Error syncing ${tbl}:`, err.message);
    }
  }
  swordcliDb.pragma('foreign_keys = ON');

  swordcliDb.close();
}

// 3. Sync to sword-server/data/sword.db
const swordServerDbPath = path.resolve(__dirname, '../sword-server/data/sword.db');
const swordServerKeyPath = path.resolve(__dirname, '../sword-server/data/db.key');
if (fs.existsSync(swordServerDbPath) && fs.existsSync(swordServerKeyPath)) {
  const dbKey = fs.readFileSync(swordServerKeyPath, 'utf8').trim();
  const swordServerDb = new CipherDatabase(swordServerDbPath);
  swordServerDb.pragma(`key = '${dbKey}'`);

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

  let insertedProviders = 0;
  for (const k of decryptedKeys) {
    let pName = k.platform;
    let pUrl = k.base_url;
    let pKey = k.decrypted;
    let pModel = '';

    if (k.platform === 'cloudflare') {
      const sep = pKey.indexOf(':');
      if (sep !== -1) {
        const accountId = pKey.slice(0, sep);
        const token = pKey.slice(sep + 1);
        pUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`;
        pKey = token;
        pModel = '@cf/meta/llama-3.3-70b-instruct';
      }
    } else if (providerDefaults[k.platform]) {
      if (!pUrl) pUrl = providerDefaults[k.platform].url;
      pModel = providerDefaults[k.platform].model;
    }

    if (!pUrl) continue;

    // Check if already exists with same name & key
    const exists = swordServerDb.prepare('SELECT id FROM providers WHERE name = ? AND api_key = ?').get(pName, pKey);
    if (!exists) {
      swordServerDb.prepare(`
        INSERT INTO providers (name, base_url, api_key, model, enabled)
        VALUES (?, ?, ?, ?, ?)
      `).run(pName, pUrl, pKey, pModel, k.enabled);
      insertedProviders++;
    }
  }
  console.log(`[sync] Inserted ${insertedProviders} providers into sword-server/data/sword.db`);
  swordServerDb.close();
}

// 4. Update .sword/providers.json
const swordProvidersFile = path.resolve(__dirname, '../.sword/providers.json');
try {
  let existingJson = [];
  if (fs.existsSync(swordProvidersFile)) {
    try { existingJson = JSON.parse(fs.readFileSync(swordProvidersFile, 'utf8')); } catch {}
  }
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
  };

  let count = 0;
  for (const k of decryptedKeys) {
    if (!providerDefaults[k.platform]) continue;
    const def = providerDefaults[k.platform];
    const exists = existingJson.find(p => p.name === k.platform && p.apiKey === k.decrypted);
    if (!exists) {
      existingJson.push({
        id: `${k.platform}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: k.platform,
        baseUrl: def.url,
        apiKey: k.decrypted,
        model: def.model
      });
      count++;
    }
  }
  fs.mkdirSync(path.dirname(swordProvidersFile), { recursive: true });
  fs.writeFileSync(swordProvidersFile, JSON.stringify(existingJson, null, 2));
  console.log(`[sync] Added ${count} providers to ${swordProvidersFile}`);
} catch (err) {
  console.error('[sync] Error updating .sword/providers.json:', err.message);
}

srcDb.close();
console.log('[sync] Complete! Keys and models are fully migrated.');
