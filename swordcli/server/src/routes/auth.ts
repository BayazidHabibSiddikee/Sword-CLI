import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { createSession, createUser, deleteSession, userCount, validateSession, verifyCredentials } from '../services/auth.js';
import { createDeviceToken, listDeviceTokens, revokeDeviceToken } from '../services/device-tokens.js';
import { remoteAccessEnabled, requireDashboardAuth } from '../middleware/auth.js';

export const authRouter = Router();

const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(256),
});
const deviceSchema = z.object({ name: z.string().trim().min(1).max(80) });
const failedLogins = new Map<string, { count: number; resetAt: number }>();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;

function bearerToken(req: Request): string | undefined {
  return req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1].trim();
}

function loginIsLimited(ip: string): boolean {
  const state = failedLogins.get(ip);
  return !!state && state.count >= MAX_FAILED_LOGINS && state.resetAt > Date.now();
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const current = failedLogins.get(ip);
  if (!current || current.resetAt <= now) {
    failedLogins.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  current.count += 1;
}

authRouter.get('/status', (req: Request, res: Response) => {
  const account = validateSession(bearerToken(req));
  res.json({
    needsSetup: userCount() === 0,
    authenticated: !!account,
    email: account?.email ?? null,
  });
});

authRouter.post('/setup', (req: Request, res: Response) => {
  if (remoteAccessEnabled()) {
    const expected = process.env.SWORD_SETUP_TOKEN;
    const provided = typeof req.body?.setupToken === 'string' ? req.body.setupToken : '';
    const expectedBytes = Buffer.from(expected ?? '');
    const providedBytes = Buffer.from(provided);
    if (!expected || expectedBytes.length < 32 || expectedBytes.length !== providedBytes.length ||
        !crypto.timingSafeEqual(expectedBytes, providedBytes)) {
      res.status(403).json({ error: { message: 'A configured 32-character setup token is required for remote setup.' } });
      return;
    }
  }
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Enter a valid email and a password of at least 8 characters.' } });
    return;
  }
  try {
    const result = getDb().transaction(() => {
      if (userCount() !== 0) throw Object.assign(new Error('Setup already completed'), { code: 'SETUP_DONE' });
      const user = createUser(parsed.data.email, parsed.data.password);
      return { user, token: createSession(user.userId) };
    }).immediate();
    res.status(201).json({ token: result.token, email: result.user.email });
  } catch (error) {
    if ((error as NodeJS.ErrnoException & { code?: string }).code === 'SETUP_DONE') {
      res.status(409).json({ error: { message: 'Setup has already been completed.' } });
      return;
    }
    res.status(500).json({ error: { message: 'Unable to create the owner account.' } });
  }
});

authRouter.post('/login', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (loginIsLimited(ip)) {
    res.status(429).json({ error: { message: 'Too many failed sign-in attempts. Try again later.' } });
    return;
  }
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Enter a valid email and password.' } });
    return;
  }
  const user = verifyCredentials(parsed.data.email, parsed.data.password);
  if (!user) {
    recordFailedLogin(ip);
    res.status(401).json({ error: { message: 'Email or password is incorrect.' } });
    return;
  }
  failedLogins.delete(ip);
  res.json({ token: createSession(user.userId), email: user.email });
});

authRouter.post('/logout', requireDashboardAuth, (req: Request, res: Response) => {
  deleteSession(bearerToken(req));
  res.json({ success: true });
});

authRouter.get('/device-tokens', requireDashboardAuth, (_req: Request, res: Response) => {
  const principal = res.locals.authPrincipal as { userId: number };
  res.json({ devices: listDeviceTokens(principal.userId) });
});

authRouter.post('/device-tokens', requireDashboardAuth, (req: Request, res: Response) => {
  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Device name must be between 1 and 80 characters.' } });
    return;
  }
  const principal = res.locals.authPrincipal as { userId: number };
  const created = createDeviceToken(principal.userId, parsed.data.name);
  res.status(201).json(created);
});

authRouter.delete('/device-tokens/:id', requireDashboardAuth, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: { message: 'Invalid device token id.' } });
    return;
  }
  const principal = res.locals.authPrincipal as { userId: number };
  if (!revokeDeviceToken(principal.userId, id)) {
    res.status(404).json({ error: { message: 'Device token not found.' } });
    return;
  }
  res.json({ revoked: id });
});

