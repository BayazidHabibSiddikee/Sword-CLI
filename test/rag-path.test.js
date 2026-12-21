import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ragDatabasePath } from '../cli/brain/rag-path.js';

test('RAG database path keeps existing data and uses the user home for new installs', () => {
  const home = mkdtempSync(join(tmpdir(), 'sword-rag-path-'));
  try {
    const legacy = join(home, 'legacy.db');
    assert.equal(ragDatabasePath({ env: {}, home, legacy }), join(home, '.sword', 'brain', 'rag.db'));
    writeFileSync(legacy, 'existing');
    assert.equal(ragDatabasePath({ env: {}, home, legacy }), legacy);
    assert.equal(ragDatabasePath({ env: { SWORD_RAG_DB: './custom.db' }, home, legacy }), resolve('./custom.db'));
  } finally { rmSync(home, { recursive: true, force: true }); }
});
