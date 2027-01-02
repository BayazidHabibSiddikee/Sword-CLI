import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const legacyPath = fileURLToPath(new URL('./rag.db', import.meta.url));

// Preserve an existing checkout's knowledge database; fresh installations keep
// mutable data under the user account instead of inside the installed package.
export function ragDatabasePath({ env = process.env, home = homedir(), legacy = legacyPath } = {}) {
  if (typeof env.SWORD_RAG_DB === 'string' && env.SWORD_RAG_DB.trim()) return resolve(env.SWORD_RAG_DB.trim());
  return existsSync(legacy) ? legacy : join(home, '.sword', 'brain', 'rag.db');
}
