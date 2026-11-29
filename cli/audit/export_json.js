// cli/audit/export_json.js — JSON findings export for SwordCLI audit/findings.
// Produces a machine-readable JSON report of session findings.

import { FindingsStore } from './findings.js';

/** Export findings as pretty JSON. */
export function exportJson(findings, opts = {}) {
  const report = {
    schema: 'https://swordcli.example.com/audit/findings/v1',
    format: 'json',
    version: '1.0.0',
    generated_at: new Date().toISOString(),
    authorized_use_only: true,
    ...(opts.session ? { session: opts.session } : {}),
    ...(opts.scope ? { scope: opts.scope } : {}),
    count: findings.length,
    findings
  };
  return JSON.stringify(report, null, 2);
}

/** Write JSON report to a file path. Returns { path, bytes }. */
export function writeJson(findings, filePath, opts = {}) {
  const content = exportJson(findings, opts);
  // Caller (flow.js) performs the actual fs write with approval; this returns content.
  return { path: filePath, bytes: Buffer.byteLength(content, 'utf8'), content };
}