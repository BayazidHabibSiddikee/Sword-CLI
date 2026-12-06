import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb } from '../../db/index.js';
import { isGatedApiPath, mintDashboardToken } from '../helpers/auth.js';

const KB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../data/documents');
const createdPaths: string[] = [];
let app: Express;
let dashboardToken: string;

async function deleteDocument(requestPath: string): Promise<Response> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');

  try {
    return await fetch(`http://127.0.0.1:${address.port}${requestPath}`, {
      method: 'DELETE',
      headers: isGatedApiPath(requestPath) ? { Authorization: `Bearer ${dashboardToken}` } : {},
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

describe('Knowledge Base document deletion', () => {
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashboardToken = mintDashboardToken();
  });

  afterAll(() => {
    for (const target of createdPaths.reverse()) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  });

  it('deletes a document in the knowledge-base directory', async () => {
    const filename = `delete-test-${crypto.randomUUID()}.txt`;
    const filePath = path.join(KB_DIR, filename);
    createdPaths.push(filePath);
    fs.writeFileSync(filePath, 'test document');

    const response = await deleteDocument(`/api/kb/${encodeURIComponent(filename)}`);

    expect(response.status).toBe(200);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('rejects encoded traversal without deleting a sibling file', async () => {
    const siblingDir = `${KB_DIR}-outside-${crypto.randomUUID()}`;
    const filePath = path.join(siblingDir, 'keep.txt');
    createdPaths.push(siblingDir);
    fs.mkdirSync(siblingDir);
    fs.writeFileSync(filePath, 'keep');
    const filename = `../${path.basename(siblingDir)}/keep.txt`;

    const response = await deleteDocument(`/api/kb/${encodeURIComponent(filename)}`);

    expect(response.status).toBe(403);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('keep');
  });

  it('rejects an absolute path', async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-delete-absolute-'));
    const filePath = path.join(outsideDir, 'keep.txt');
    createdPaths.push(outsideDir);
    fs.writeFileSync(filePath, 'keep');

    const response = await deleteDocument(`/api/kb/${encodeURIComponent(filePath)}`);

    expect(response.status).toBe(403);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('keep');
  });

  it('rejects symlinks to files outside the knowledge base', async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-delete-symlink-'));
    const targetPath = path.join(outsideDir, 'keep.txt');
    const linkName = `delete-test-${crypto.randomUUID()}.txt`;
    const linkPath = path.join(KB_DIR, linkName);
    createdPaths.push(outsideDir, linkPath);
    fs.writeFileSync(targetPath, 'keep');
    fs.symlinkSync(targetPath, linkPath);

    const response = await deleteDocument(`/api/kb/${encodeURIComponent(linkName)}`);

    expect(response.status).toBe(403);
    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(targetPath, 'utf8')).toBe('keep');
  });

  it('returns 404 for a missing document', async () => {
    const response = await deleteDocument(`/api/kb/missing-${crypto.randomUUID()}.txt`);

    expect(response.status).toBe(404);
  });
});
