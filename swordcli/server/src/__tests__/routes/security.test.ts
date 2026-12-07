import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import {
  executeLocalSecurityScan,
  isSecurityScanActive,
  listSecurityToolCapabilities,
  securitySandboxDescription,
} from '../../services/security-tools.js';
import type { SecurityScanResult } from '../../services/security-tools.js';

vi.mock('../../services/security-tools.js', () => ({
  executeLocalSecurityScan: vi.fn(),
  isSecurityScanActive: vi.fn(),
  listSecurityToolCapabilities: vi.fn(),
  securitySandboxDescription: vi.fn(),
  recoverInterruptedSecurityScans: vi.fn(),
}));

let server: Server;
let base: string;
const runScanMock = vi.mocked(executeLocalSecurityScan);
const activeMock = vi.mocked(isSecurityScanActive);
const toolsMock = vi.mocked(listSecurityToolCapabilities);
const sandboxMock = vi.mocked(securitySandboxDescription);

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  base = `http://127.0.0.1:${address.port}/api/security`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  getDb().close();
});

beforeEach(() => {
  runScanMock.mockReset();
  activeMock.mockReset().mockReturnValue(false);
  toolsMock.mockReset().mockResolvedValue([]);
  sandboxMock.mockReset().mockReturnValue('test sandbox');
  getDb().exec('DELETE FROM security_findings; DELETE FROM security_scans;');
});

async function api(method: string, route: string, body?: unknown) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { response, json: await response.json() as Record<string, any> };
}

describe('Security Lab API', () => {
  it('returns real capability status and the sandbox policy', async () => {
    toolsMock.mockResolvedValue([{
      name: 'gitleaks',
      purpose: 'Secret detection',
      detected: true,
      version: '8.19.0',
      executionAllowed: true,
      policy: 'Local only',
      reason: null,
    }]);
    const result = await api('GET', '/tools');
    expect(result.json.data).toMatchObject({
      tools: [expect.objectContaining({ name: 'gitleaks', detected: true, executionAllowed: true })],
      sandbox: 'test sandbox',
    });
  });

  it('requires explicit approval and disallows network scanners', async () => {
    const denied = await api('POST', '/scans', {
      tool: 'gitleaks',
      workdir: process.cwd(),
      approved: false,
    });
    expect(denied.response.status).toBe(400);

    const networkTool = await api('POST', '/scans', {
      tool: 'nmap',
      workdir: process.cwd(),
      approved: true,
    });
    expect(networkTool.response.status).toBe(400);
    expect(runScanMock).not.toHaveBeenCalled();
  });

  it('rejects filesystem roots and concurrent scans before starting a process', async () => {
    const root = await api('POST', '/scans', {
      tool: 'gitleaks',
      workdir: '/',
      approved: true,
    });
    expect(root.response.status).toBe(400);

    activeMock.mockReturnValue(true);
    const busy = await api('POST', '/scans', {
      tool: 'gitleaks',
      workdir: process.cwd(),
      approved: true,
    });
    expect(busy.response.status).toBe(409);
    expect(runScanMock).not.toHaveBeenCalled();
  });

  it('records an approved local scan and returns evidence references', async () => {
    runScanMock.mockImplementation(async ({ id, tool, workdir }) => {
      const finding = {
        tool,
        ruleId: 'test-rule',
        severity: 'high',
        title: 'Test finding',
        filePath: 'src/example.ts',
        lineStart: 4,
        lineEnd: 4,
        evidence: 'Finding location: src/example.ts:4; source content and secret values are not stored.',
      };
      const finishedAt = new Date().toISOString();
      getDb().prepare(`
        UPDATE security_scans SET status = 'succeeded', findings_count = 1,
          finished_at = ?, duration_ms = 1 WHERE id = ?
      `).run(finishedAt, id);
      getDb().prepare(`
        INSERT INTO security_findings
          (scan_id, tool, rule_id, severity, title, file_path, line_start, line_end, evidence)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, tool, finding.ruleId, finding.severity, finding.title, finding.filePath, finding.lineStart, finding.lineEnd, finding.evidence);
      return {
        id,
        tool,
        workdir,
        status: 'succeeded',
        findings: [finding],
        error: null,
        startedAt: finishedAt,
        finishedAt,
        durationMs: 1,
      } satisfies SecurityScanResult;
    });

    const result = await api('POST', '/scans', {
      tool: 'gitleaks',
      workdir: process.cwd(),
      approved: true,
    });
    expect(result.response.status).toBe(201);
    expect(runScanMock).toHaveBeenCalledWith(expect.objectContaining({
      tool: 'gitleaks',
      workdir: process.cwd(),
    }));
    expect(result.json.data.findings[0]).toMatchObject({ ruleId: 'test-rule', filePath: 'src/example.ts' });
    expect(result.json.data.scan.id).toBeTruthy();

    const history = await api('GET', '/scans');
    expect(history.json.data.scans).toHaveLength(1);
    expect(history.json.data.scans[0].status).toBe('succeeded');
    const detail = await api('GET', `/scans/${result.json.data.scan.id}`);
    expect(detail.json.data.findings[0]).toMatchObject({ rule_id: 'test-rule', file_path: 'src/example.ts' });
  });
});
