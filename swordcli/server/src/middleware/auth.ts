import type { Request, RequestHandler } from 'express';
import { validateSession } from '../services/auth.js';
import { validateDeviceToken } from '../services/device-tokens.js';

export interface AuthPrincipal {
  userId: number;
  kind: 'account' | 'device';
  deviceTokenId?: number;
}

function bearerToken(req: Request): string | undefined {
  return req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1].trim();
}

export function resolvePrincipal(req: Request): AuthPrincipal | null {
  const token = bearerToken(req);
  const account = validateSession(token);
  if (account) return { userId: account.userId, kind: 'account' };
  const device = validateDeviceToken(token);
  if (device) return { userId: device.userId, kind: 'device', deviceTokenId: device.tokenId };
  return null;
}

function rejectUnauthorized(res: Parameters<RequestHandler>[1]): void {
  res.status(401).json({ error: { message: 'Authentication required' } });
}

export const requireDashboardAuth: RequestHandler = (req, res, next) => {
  const token = bearerToken(req);
  const account = validateSession(token);
  if (!account) {
    rejectUnauthorized(res);
    return;
  }
  res.locals.authPrincipal = { userId: account.userId, kind: 'account' } satisfies AuthPrincipal;
  next();
};

export const requireSessionAuth: RequestHandler = (req, res, next) => {
  const principal = resolvePrincipal(req);
  if (!principal) {
    rejectUnauthorized(res);
    return;
  }
  res.locals.authPrincipal = principal;
  next();
};


/**
 * Refuse accidental public binds unless the remote authentication flow is
 * explicitly enabled and protected initial-owner setup is configured.
 */
/**
 * Refuse accidental public binds unless the remote authentication flow is
 * explicitly enabled and protected initial-owner setup is configured.
 */
export function assertRemoteBindSafety(host: string, env: NodeJS.ProcessEnv = process.env): void {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const octets = normalized.split('.').map(Number);
  const ipv4Loopback = octets.length === 4 &&
    octets.every(value => Number.isInteger(value) && value >= 0 && value <= 255) &&
    octets[0] === 127;
  const loopback = normalized === 'localhost' ||
    normalized === '::1' ||
    normalized === '0:0:0:0:0:0:0:1' ||
    ipv4Loopback ||
    /^::ffff:127(?:\.\d{1,3}){3}$/.test(normalized);

  if (loopback) return;
  if (env.SWORD_REMOTE_ACCESS !== '1') {
    throw new Error(
      'Refusing to bind the companion API to public/interface address "' + host + '" while SWORD_REMOTE_ACCESS is disabled. ' +
      'Keep HOST on loopback or explicitly enable the authenticated remote API with SWORD_REMOTE_ACCESS=1.',
    );
  }
  if (Buffer.byteLength(env.SWORD_SETUP_TOKEN ?? '', 'utf8') < 32) {
    throw new Error(
      'Remote API binding requires SWORD_SETUP_TOKEN to contain at least 32 characters so the initial owner account cannot be claimed by an unauthenticated visitor.',
    );
  }
}

export function remoteAccessEnabled(): boolean {
  return process.env.SWORD_REMOTE_ACCESS === '1';
}

export const remoteApiAuth: RequestHandler = (req, res, next) => {
  if (!remoteAccessEnabled()) {
    next();
    return;
  }
  if (req.path === '/ping' ||
      req.path === '/auth/status' ||
      req.path === '/auth/setup' ||
      req.path === '/auth/login') {
    next();
    return;
  }
  if (req.path === '/sword' || req.path.startsWith('/sword/')) {
    requireSessionAuth(req, res, () => {
      res.status(503).json({ error: { message: 'Remote sessions are disabled until explicit session sharing and ownership are implemented.' } });
    });
    return;
  }
  if (req.path === '/agent' || req.path.startsWith('/agent/')) {
    res.status(503).json({ error: { message: 'Remote agent execution is disabled until tool approvals and workspace allowlists are configured.' } });
    return;
  }
  requireDashboardAuth(req, res, next);
};
