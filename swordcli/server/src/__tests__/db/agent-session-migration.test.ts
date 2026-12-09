import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { migrateDbSchema } from '../../db/migrations.js';

describe('shared agent-session migration', () => {
  const previousKey = process.env.ENCRYPTION_KEY;
  afterEach(() => {
    if (previousKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = previousKey;
  });

  it('imports legacy transcripts without trusting old system/developer messages or deleting source data', () => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    const db = new Database(':memory:');
    try {
      db.exec(`
        CREATE TABLE sword_sessions (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, workdir TEXT NOT NULL,
          mode TEXT NOT NULL, model TEXT, messages TEXT NOT NULL DEFAULT '[]',
          revision INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
          summary TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT ''
        )
      `);
      const history = [
        { role: 'system', content: 'untrusted old system prompt' },
        { role: 'developer', content: 'untrusted old developer prompt' },
        { role: 'user', content: 'keep this request' },
        { role: 'assistant', content: 'keep this answer' },
      ];
      db.prepare(`
        INSERT INTO sword_sessions (id, title, workdir, mode, model, messages, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('legacy-session', 'legacy', '/tmp/legacy', 'coding', 'model-a', JSON.stringify(history), Date.now());

      migrateDbSchema(db);

      const session = db.prepare('SELECT mode, model FROM agent_sessions WHERE id = ?').get('legacy-session');
      expect(session).toEqual({ mode: 'coding', model: 'model-a' });
      const imported = db.prepare('SELECT role, content FROM agent_messages WHERE session_id = ? ORDER BY seq').all('legacy-session');
      expect(imported).toEqual([
        { role: 'user', content: 'keep this request' },
        { role: 'assistant', content: 'keep this answer' },
      ]);
      expect(JSON.parse((db.prepare('SELECT messages FROM sword_sessions WHERE id = ?').get('legacy-session') as { messages: string }).messages)).toEqual(history);
    } finally {
      db.close();
    }
  });
});
