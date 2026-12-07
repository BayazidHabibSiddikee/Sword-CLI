import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { isIP } from 'node:net';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';

export const securityRouter = Router();
const createSchema = z.object({ target: z.string().trim().min(1).max(64), authorizationStatement: z.string().trim().min(40).max(1200), confirmAuthorization: z.literal(true), durationHours: z.number().int().min(1).max(24).default(4) });
const scanSchema = z.object({ confirmScan: z.literal(true) });

function validateTarget(target: string): string {
  const version = isIP(target);
  if (!version) throw new Error('Use one literal IPv4 or IPv6 address. Hostnames and CIDR ranges are not accepted in this first adapter.');
  if (version === 4) { const octets = target.split('.').map(Number); if (octets[0] === 0 || octets[0] >= 224 || target === '255.255.255.255') throw new Error('Unspecified, broadcast, and multicast IPv4 addresses are not valid scan targets.'); }
  else if (target.toLowerCase() === '::' || target.toLowerCase().startsWith('ff')) throw new Error('Unspecified and multicast IPv6 addresses are not valid scan targets.');
  return target;
}
function publicEngagement(row: any) { return { id: row.id, target: row.target, authorizationStatement: row.authorization_statement, createdAt: row.created_at, expiresAt: row.expires_at, status: row.status }; }

securityRouter.get('/engagements', (_req: Request, res: Response) => {
  const rows = getDb().prepare('SELECT * FROM security_engagements ORDER BY created_at DESC LIMIT 50').all() as any[];
  const scans = getDb().prepare('SELECT * FROM security_scan_runs ORDER BY id DESC').all() as any[];
  const byEngagement = new Map<string, any[]>();
  for (const scan of scans) { const items = byEngagement.get(scan.engagement_id) ?? []; if (items.length < 5) items.push({ id: scan.id, status: scan.status, output: scan.output, error: scan.error, startedAt: scan.started_at, finishedAt: scan.finished_at }); byEngagement.set(scan.engagement_id, items); }
  res.json({ engagements: rows.map(row => ({ ...publicEngagement(row), scans: byEngagement.get(row.id) ?? [] })) });
});

securityRouter.post('/engagements', (req: Request, res: Response) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { message: parsed.error.errors.map(item => item.message).join(', ') } }); return; }
  let target: string; try { target = validateTarget(parsed.data.target); } catch (error) { res.status(400).json({ error: { message: (error as Error).message } }); return; }
  if (!/written authorization|written permission/i.test(parsed.data.authorizationStatement)) { res.status(400).json({ error: { message: 'The authorization statement must explicitly attest to written authorization or written permission.' } }); return; }
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + parsed.data.durationHours * 60 * 60 * 1000).toISOString();
  const principal = res.locals.authPrincipal as { userId?: number } | undefined;
  getDb().prepare('INSERT INTO security_engagements (id, target, authorization_statement, created_by, expires_at) VALUES (?, ?, ?, ?, ?)').run(id, target, parsed.data.authorizationStatement, principal?.userId ?? null, expiresAt);
  res.status(201).json({ engagement: publicEngagement(getDb().prepare('SELECT * FROM security_engagements WHERE id = ?').get(id)) });
});

securityRouter.post('/engagements/:id/scans', (req: Request, res: Response) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { message: 'Explicit scan confirmation is required.' } }); return; }
  const db = getDb();
  const engagement = db.prepare('SELECT * FROM security_engagements WHERE id = ?').get(req.params.id) as any;
  if (!engagement) { res.status(404).json({ error: { message: 'Engagement not found.' } }); return; }
  if (engagement.status !== 'active' || Date.parse(engagement.expires_at) <= Date.now()) { db.prepare("UPDATE security_engagements SET status = 'expired' WHERE id = ?").run(engagement.id); res.status(410).json({ error: { message: 'Engagement expired or inactive. Create a new authorization record before scanning.' } }); return; }
  if (db.prepare("SELECT id FROM security_scan_runs WHERE engagement_id = ? AND status = 'running'").get(engagement.id)) { res.status(409).json({ error: { message: 'A scan is already running for this engagement.' } }); return; }
  const inserted = db.prepare("INSERT INTO security_scan_runs (engagement_id, status) VALUES (?, 'running')").run(engagement.id);
  const runId = Number(inserted.lastInsertRowid);
  const child = spawn('nmap', ['-n', '-sT', '-sV', '--top-ports', '100', '--max-retries', '1', '--host-timeout', '120s', '-oN', '-', '--', engagement.target], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; let errorOutput = ''; let settled = false; let timeout: NodeJS.Timeout | undefined;
  const finish = (status: string, error: string | null) => {
    if (settled) return; settled = true; if (timeout) clearTimeout(timeout);
    db.prepare("UPDATE security_scan_runs SET status = ?, output = ?, error = ?, finished_at = datetime('now') WHERE id = ?").run(status, output.slice(0, 1000000), error, runId);
    res.status(status === 'completed' ? 200 : 500).json({ scan: { id: runId, status, output: output.slice(0, 1000000), error } });
  };
  timeout = setTimeout(() => { child.kill('SIGTERM'); finish('timed_out', 'Nmap exceeded the 130-second execution limit.'); }, 130000);
  child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', chunk => { output += chunk; if (Buffer.byteLength(output, 'utf8') > 1000000) { child.kill('SIGTERM'); finish('failed', 'Scan output exceeded the 1 MB safety limit.'); } });
  child.stderr?.on('data', chunk => { errorOutput = (errorOutput + chunk).slice(-12000); });
  child.on('error', error => finish('failed', (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Nmap is not installed on the companion API host.' : error.message));
  child.on('close', code => { if (settled) return; if (code === 0) finish('completed', null); else finish('failed', errorOutput.trim() || ('Nmap exited with status ' + code + '.')); });
});