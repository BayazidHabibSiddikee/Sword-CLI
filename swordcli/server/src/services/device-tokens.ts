import crypto from 'node:crypto';
import { getDb } from '../db/index.js';

export interface DeviceTokenSummary {
  id: number;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export interface DevicePrincipal {
  userId: number;
  tokenId: number;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createDeviceToken(userId: number, name: string): {
  token: string;
  device: DeviceTokenSummary;
} {
  const token = `sword-device-${crypto.randomBytes(32).toString('hex')}`;
  const prefix = token.slice(0, 20);
  const result = getDb().prepare(`
    INSERT INTO device_tokens (user_id, name, token_hash, token_prefix)
    VALUES (?, ?, ?, ?)
  `).run(userId, name, hashToken(token), prefix);
  const row = getDb().prepare(`
    SELECT id, name, token_prefix AS prefix, created_at, last_used_at
    FROM device_tokens WHERE id = ?
  `).get(Number(result.lastInsertRowid)) as DeviceTokenSummary;
  return { token, device: row };
}

export function listDeviceTokens(userId: number): DeviceTokenSummary[] {
  return getDb().prepare(`
    SELECT id, name, token_prefix AS prefix, created_at, last_used_at
    FROM device_tokens
    WHERE user_id = ? AND revoked_at IS NULL
    ORDER BY created_at DESC, id DESC
  `).all(userId) as DeviceTokenSummary[];
}

export function revokeDeviceToken(userId: number, id: number): boolean {
  return getDb().prepare(`
    UPDATE device_tokens SET revoked_at = datetime('now')
    WHERE id = ? AND user_id = ? AND revoked_at IS NULL
  `).run(id, userId).changes === 1;
}

export function validateDeviceToken(token: string | undefined | null): DevicePrincipal | null {
  if (!token || !token.startsWith('sword-device-')) return null;
  const row = getDb().prepare(`
    SELECT id, user_id FROM device_tokens
    WHERE token_hash = ? AND revoked_at IS NULL
  `).get(hashToken(token)) as { id: number; user_id: number } | undefined;
  if (!row) return null;
  getDb().prepare("UPDATE device_tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  return { userId: row.user_id, tokenId: row.id };
}
