/**
 * cli/lab/lab-report.js — Reproducible lab report generator (Phase 4).
 *
 * Produces a Markdown report from one or more LabResult objects.
 * The report includes: tool version, action, arguments, duration, exit code,
 * structured payload, and raw stdout/stderr (truncated if large).
 *
 * Usage:
 *   import { buildLabReport, saveLabReport } from './lab-report.js';
 *   const md = buildLabReport('KiCad DRC — my_pcb.kicad_pcb', results);
 *   await saveLabReport(cwd, 'kicad-drc', md);
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/**
 * Build a Markdown lab report from one or more LabResult objects.
 * @param {string} title
 * @param {object[]} results
 * @param {{ notes?: string, sessionId?: string }} [meta]
 */
export function buildLabReport(title, results, meta = {}) {
  const now = new Date().toISOString();
  const lines = [
    `# Lab Report: ${title}`,
    ``,
    `**Generated:** ${now}`,
  ];
  if (meta.sessionId) lines.push(`**Session:** ${meta.sessionId}`);
  if (meta.notes) lines.push(`**Notes:** ${meta.notes}`);
  lines.push(``);

  for (const r of Array.isArray(results) ? results : [results]) {
    lines.push(`## ${r.adapter ?? 'unknown'} / ${r.action ?? 'unknown'}`);
    lines.push(``);
    lines.push(`| Field | Value |`);
    lines.push(`|---|---|`);
    lines.push(`| Status | ${r.ok ? '✓ OK' : '✗ FAILED'} |`);
    if (r.toolVersion) lines.push(`| Tool version | \`${r.toolVersion}\` |`);
    if (r.durationMs != null) lines.push(`| Duration | ${r.durationMs} ms |`);
    if (r.exitCode != null) lines.push(`| Exit code | ${r.exitCode} |`);
    if (r.sandbox) lines.push(`| Sandbox | ${r.sandbox} |`);
    if (r.truncated) lines.push(`| Output | truncated |`);
    if (r.available === false) lines.push(`| Available | ✗ tool not installed |`);
    lines.push(``);

    if (r.error) {
      lines.push(`**Error:** ${r.error}`);
      lines.push(``);
    }

    if (r.payload && Object.keys(r.payload).length > 0) {
      lines.push(`### Structured output`);
      lines.push(``);
      lines.push('```json');
      lines.push(JSON.stringify(r.payload, null, 2).slice(0, 4000));
      lines.push('```');
      lines.push(``);

      // Special rendering for DRC/ERC violations
      if (Array.isArray(r.payload.violations) && r.payload.violations.length > 0) {
        lines.push(`### Violations (${r.payload.violations.length})`);
        lines.push(``);
        lines.push(`| Severity | Rule | Message | Position |`);
        lines.push(`|---|---|---|---|`);
        for (const v of r.payload.violations.slice(0, 50)) {
          lines.push(`| ${v.severity ?? '-'} | ${v.rule ?? '-'} | ${String(v.message ?? '').slice(0, 80)} | ${v.position ?? '-'} |`);
        }
        lines.push(``);
      }
    }

    if (r.stdout?.trim()) {
      lines.push(`### stdout`);
      lines.push(``);
      lines.push('```');
      lines.push(r.stdout.slice(-2000));
      lines.push('```');
      lines.push(``);
    }

    if (r.stderr?.trim()) {
      lines.push(`### stderr`);
      lines.push(``);
      lines.push('```');
      lines.push(r.stderr.slice(-1000));
      lines.push('```');
      lines.push(``);
    }
  }

  return lines.join('\n');
}

/**
 * Save a lab report to .sword/lab-reports/<name>-<timestamp>.md (mode 0600).
 * @param {string} cwd
 * @param {string} name  — slug for the filename
 * @param {string} markdown
 * @returns {Promise<string>} absolute path to the report
 */
export async function saveLabReport(cwd, name, markdown) {
  const dir = join(resolve(cwd), '.sword', 'lab-reports');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeName = String(name).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const file = join(dir, `${safeName}-${ts}.md`);
  await writeFile(file, markdown, { mode: 0o600 });
  return file;
}
