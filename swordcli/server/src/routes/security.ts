import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { sendError, sendOk } from '../lib/envelope.js';
import {
  executeLocalSecurityScan,
  isSecurityScanActive,
  listSecurityToolCapabilities,
  securitySandboxDescription,
} from '../services/security-tools.js';

export const securityRouter = Router();

const scanSchema = z.object({
  tool: z.enum(['semgrep', 'gitleaks', 'trivy']),
  workdir: z.string().trim().min(1).max(2000),
  approved: z.literal(true),
});

function scanFindings(scanId: string): unknown[] {
  return getDb().prepare(`
    SELECT id, scan_id, tool, rule_id, severity, title, file_path,
      line_start, line_end, evidence, created_at
    FROM security_findings
    WHERE scan_id = ?
    ORDER BY severity, file_path, line_start
  `).all(scanId);
}

securityRouter.get('/tools', async (_req: Request, res: Response) => {
  try {
    sendOk(res, {
      tools: await listSecurityToolCapabilities(),
      sandbox: securitySandboxDescription(),
    });
  } catch (error) {
    sendError(res, 500, error instanceof Error ? error.message : String(error), { retryable: true });
  }
});

securityRouter.get('/scans', (_req: Request, res: Response) => {
  const scans = getDb().prepare(`
    SELECT id, tool, workdir, status, findings_count, error, started_at,
      finished_at, duration_ms, created_at
    FROM security_scans
    ORDER BY started_at DESC
    LIMIT 50
  `).all();
  sendOk(res, { scans });
});

securityRouter.post('/scans', async (req: Request, res: Response) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.issues.map((issue) => issue.message).join(', '), { retryable: false });
    return;
  }
  if (isSecurityScanActive()) {
    sendError(res, 409, 'Another local security scan is already running', { retryable: false });
    return;
  }
  if (!path.isAbsolute(parsed.data.workdir)) {
    sendError(res, 400, 'workdir must be an absolute local directory path', { retryable: false });
    return;
  }

  let workdir: string;
  try {
    workdir = fs.realpathSync(parsed.data.workdir);
    if (!fs.statSync(workdir).isDirectory() || workdir === path.parse(workdir).root) {
      sendError(res, 400, 'Choose a project directory; filesystem roots cannot be scanned', { retryable: false });
      return;
    }
  } catch {
    sendError(res, 400, 'workdir must be an existing local directory', { retryable: false });
    return;
  }

  const id = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  getDb().prepare(`
    INSERT INTO security_scans (id, tool, workdir, status, started_at)
    VALUES (?, ?, ?, 'running', ?)
  `).run(id, parsed.data.tool, workdir, startedAt);

  try {
    const scan = await executeLocalSecurityScan({ id, tool: parsed.data.tool, workdir });
    sendOk(res, { scan, findings: scan.findings }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    getDb().prepare(`
      UPDATE security_scans SET status = 'failed', error = ?, finished_at = ?
      WHERE id = ?
    `).run(message.slice(0, 500), new Date().toISOString(), id);
    sendError(res, 500, message, { retryable: false });
  }
});

securityRouter.get('/scans/:id', (req: Request, res: Response) => {
  const scan = getDb().prepare(`
    SELECT id, tool, workdir, status, findings_count, error, started_at,
      finished_at, duration_ms, created_at
    FROM security_scans
    WHERE id = ?
  `).get(req.params.id as string);
  if (!scan) {
    sendError(res, 404, 'Security scan not found');
    return;
  }
  sendOk(res, { scan, findings: scanFindings(req.params.id as string) });
});
