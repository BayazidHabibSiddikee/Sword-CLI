import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDb, initDb } from '../../db/index.js';
import {
  buildDockerRunArgs,
  executeLocalSecurityScan,
  normalizeScannerReport,
} from '../../services/security-tools.js';

describe('Security scanner result normalization', () => {
  it('links Gitleaks results to locations without persisting secret values', () => {
    const secretValue = 'test-secret-value-that-must-not-be-stored';
    const findings = normalizeScannerReport('gitleaks', [{
      RuleID: 'generic-api-key',
      File: '/workspace/src/config.ts',
      StartLine: 8,
      EndLine: 8,
      Secret: secretValue,
      Match: `token=${secretValue}`,
    }]);

    expect(findings).toMatchObject([{
      tool: 'gitleaks',
      ruleId: 'generic-api-key',
      filePath: 'src/config.ts',
      lineStart: 8,
    }]);
    expect(JSON.stringify(findings)).not.toContain(secretValue);
    expect(findings[0].evidence).toContain('src/config.ts:8');
  });

  describe('Docker scanner isolation arguments', () => {
    it('disables networking, hardens the container, and mounts the workspace read-only', () => {
      const args = buildDockerRunArgs(
        'semgrep/semgrep@sha256:04b2b602cba39cfa1fefc2b860cab08cbed0037ac665cbdeaad4b2da9e0c1368',
        ['scan', '--json'],
        'semgrep',
        {
        workspace: '/work/project',
        outputDir: '/tmp/scan-report',
        cidFile: '/tmp/scan-container.cid',
        },
      );

      expect(args).toContain('--network');
      expect(args).toContain('none');
      expect(args).toContain('--pull=never');
      expect(args).toContain('--entrypoint');
      expect(args).toContain('semgrep');
      expect(args).toContain('--read-only');
      expect(args).toContain('--cap-drop=ALL');
      expect(args).toContain('--security-opt=no-new-privileges');
      expect(args).toContain('--pids-limit=64');
      expect(args).toContain('--memory=1g');
      expect(args).toContain('--cpus=1');
      expect(args).toContain('type=bind,source=/work/project,target=/workspace,readonly');
      expect(args).toContain('type=bind,source=/tmp/scan-report,target=/tmp/scan-output');
      expect(args).not.toContain('OPENAI_API_KEY');
      expect(args).not.toContain('ENCRYPTION_KEY');
    });

    it('rejects mount paths that could alter Docker mount parsing', () => {
      expect(() => buildDockerRunArgs(
        'semgrep/semgrep@sha256:04b2b602cba39cfa1fefc2b860cab08cbed0037ac665cbdeaad4b2da9e0c1368',
        ['scan'],
        'semgrep',
        {
          workspace: '/work/project,source=/etc',
          cidFile: '/tmp/scan-container.cid',
        },
      )).toThrow(/mount path is invalid/);
    });
  });

  it.skipIf(process.env.SWORDCLI_DOCKER_SCANNER_TESTS !== '1')(
    'executes Semgrep in the no-network Docker scanner with read-only project access',
    async () => {
      initDb(':memory:');
      const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'swordcli-semgrep-fixture-'));
      const id = randomUUID();
      try {
        fs.writeFileSync(path.join(workdir, '.semgrep.yml'), [
          'rules:',
          '  - id: local.no-eval',
          '    languages: [javascript]',
          '    message: Avoid eval',
          '    severity: ERROR',
          '    pattern: eval($VALUE)',
        ].join('\n'));
        fs.mkdirSync(path.join(workdir, 'src'));
        fs.writeFileSync(path.join(workdir, 'src', 'fixture.js'), 'eval("fixture");\n');
        getDb().prepare(`
          INSERT INTO security_scans (id, tool, workdir, status, started_at)
          VALUES (?, 'semgrep', ?, 'running', ?)
        `).run(id, workdir, new Date().toISOString());

        const result = await executeLocalSecurityScan({ id, tool: 'semgrep', workdir });
        expect(result.status, result.error ?? 'Semgrep scan failed').toBe('succeeded');
        expect(result.findings.some((finding) => finding.ruleId === 'local.no-eval')).toBe(true);

        const persisted = getDb().prepare(
          'SELECT rule_id, file_path FROM security_findings WHERE scan_id = ?',
        ).all(id) as Array<{ rule_id: string; file_path: string }>;
        expect(persisted.some((row) => row.rule_id === 'local.no-eval' && row.file_path === 'src/fixture.js')).toBe(true);

        const missingRulesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swordcli-semgrep-norules-'));
        const failId = randomUUID();
        try {
          getDb().prepare(`
            INSERT INTO security_scans (id, tool, workdir, status, started_at)
            VALUES (?, 'semgrep', ?, 'running', ?)
          `).run(failId, missingRulesDir, new Date().toISOString());
          const failed = await executeLocalSecurityScan({ id: failId, tool: 'semgrep', workdir: missingRulesDir });
          expect(failed.status).toBe('failed');
          expect(failed.error).toMatch(/local \.semgrep\.yml|semgrep\.yml/i);
        } finally {
          fs.rmSync(missingRulesDir, { recursive: true, force: true });
        }
      } finally {
        fs.rmSync(workdir, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it('normalizes Trivy and Semgrep findings without copying source snippets', () => {
    const secretValue = 'another-test-secret-value';
    const trivy = normalizeScannerReport('trivy', {
      Results: [{
        Target: 'package-lock.json',
        Secrets: [{
          RuleID: 'generic-password',
          Severity: 'HIGH',
          Match: secretValue,
          StartLine: 12,
        }],
      }],
    });
    const semgrep = normalizeScannerReport('semgrep', {
      results: [{
        check_id: 'local.rule',
        path: '/workspace/src/app.ts',
        start: { line: 4 },
        end: { line: 5 },
        extra: { severity: 'WARNING', message: 'Issue', lines: secretValue },
      }],
    });

    expect(trivy[0]).toMatchObject({ filePath: 'package-lock.json', lineStart: 12, severity: 'high' });
    expect(semgrep[0]).toMatchObject({ ruleId: 'local.rule', filePath: 'src/app.ts', lineStart: 4, lineEnd: 5 });
    expect(JSON.stringify([...trivy, ...semgrep])).not.toContain(secretValue);
  });

  it('does not turn scanner-supplied paths outside the workspace into host paths', () => {
    const [finding] = normalizeScannerReport('semgrep', {
      results: [{
        check_id: 'path.escape',
        path: '/etc/passwd',
        start: { line: 1 },
        extra: { severity: 'ERROR' },
      }],
    });
    expect(finding.filePath).toBe('(outside workspace)');
  });

  it('rejects malformed JSON report shapes instead of claiming a clean scan', () => {
    expect(() => normalizeScannerReport('semgrep', {})).toThrow(/results array/);
    expect(() => normalizeScannerReport('gitleaks', { findings: [] })).toThrow(/not an array/);
    expect(() => normalizeScannerReport('trivy', {})).toThrow(/results array/);
  });
});
