/**
 * cli/lab/kicad.js — KiCad CLI adapter (Phase 4).
 *
 * Wraps kicad-cli (v10+) for:
 *   drc          Run PCB Design Rules Check → structured violations
 *   erc          Run Schematic Electrical Rules Check → structured violations
 *   export-gerbers   Export PCB to Gerber + drill files for fabrication
 *   export-step     Export PCB 3D model as STEP
 *   export-bom      Export schematic Bill of Materials
 *   export-pdf      Export schematic/PCB to PDF
 *   version         Report kicad-cli version
 *
 * All actions are read-only or export-only — no hardware, no approval needed.
 * kicad-cli must be installed: sudo apt install kicad
 */

import { spawnTool, probeVersion, labResult, isAvailable } from './adapter-base.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const ADAPTER_META = {
  name: 'lab_kicad',
  category: 'electronics',
  description: 'KiCad PCB and schematic workflows: DRC, ERC, Gerber/drill export, STEP 3D model, BOM, PDF.',
  capabilities: ['read', 'write'],
  risk: 'low',
  permissions: [],
  dependencies: [{ executable: 'kicad-cli', optional: false }],
  timeoutMs: 120000,
};

export const ACTIONS = [
  { name: 'drc',           description: 'Run PCB Design Rules Check (read-only)',         requiresHardwareApproval: false },
  { name: 'erc',           description: 'Run Schematic Electrical Rules Check (read-only)', requiresHardwareApproval: false },
  { name: 'export-gerbers',description: 'Export PCB to Gerber + drill files',              requiresHardwareApproval: false },
  { name: 'export-step',   description: 'Export PCB 3D model as STEP file',                requiresHardwareApproval: false },
  { name: 'export-bom',    description: 'Export schematic Bill of Materials (CSV)',         requiresHardwareApproval: false },
  { name: 'export-pdf',    description: 'Export schematic or PCB to PDF',                  requiresHardwareApproval: false },
  { name: 'version',       description: 'Report kicad-cli version',                        requiresHardwareApproval: false },
];

/**
 * Parse kicad-cli DRC/ERC JSON report into structured violations.
 * kicad-cli writes JSON to a temp file; we read and parse it.
 */
function parseDrcReport(json) {
  try {
    const data = JSON.parse(json);
    const violations = (data.violations ?? data.errors ?? []).map(v => ({
      rule:     v.type ?? v.rule_name ?? 'unknown',
      severity: v.severity ?? 'error',
      message:  v.description ?? v.message ?? String(v),
      position: v.pos ? `(${v.pos.x}, ${v.pos.y})` : null,
    }));
    return { violations, count: violations.length, raw: data };
  } catch {
    return null;
  }
}

/**
 * Run a KiCad CLI action.
 * @param {string} action
 * @param {{ file: string, outputDir?: string, format?: string }} args
 * @param {{ signal?: AbortSignal }} opts
 */
export async function run(action, args = {}, opts = {}) {
  const bin = 'kicad-cli';
  const toolVersion = await probeVersion(bin, ['version', '-f', 'json']) ?? await probeVersion(bin, ['--version']);
  const start = Date.now();

  if (action === 'version') {
    return labResult({ adapter: 'kicad', action, spawnResult: { stdout: toolVersion ?? '', stderr: '', exitCode: 0, available: isAvailable(bin) }, toolVersion, payload: { version: toolVersion } });
  }

  if (!['drc','erc','export-gerbers','export-step','export-bom','export-pdf'].includes(action)) {
    return labResult({ adapter: 'kicad', action, spawnResult: { available: isAvailable(bin), exitCode: 1, stdout: '', stderr: '' }, error: `Unknown KiCad action: ${action}. Available: ${ACTIONS.map(a => a.name).join(', ')}` });
  }

  const file = args.file;
  if (!file) return labResult({ adapter: 'kicad', action, spawnResult: { available: isAvailable(bin), exitCode: 1, stdout: '', stderr: '' }, error: `${action} requires a file argument` });

  if (action === 'drc') {
    const tmpDir = mkdtempSync(join(tmpdir(), 'sword-kicad-'));
    const reportFile = join(tmpDir, 'drc.json');
    try {
      const r = await spawnTool(bin, ['pcb', 'drc', '--output', reportFile, '--format', 'json', file], { timeoutMs: 60000, signal: opts.signal });
      r.durationMs = Date.now() - start;
      let payload = null;
      try { const { readFileSync } = await import('node:fs'); payload = parseDrcReport(readFileSync(reportFile, 'utf8')); } catch { /* report may not exist if kicad-cli failed */ }
      return labResult({ adapter: 'kicad', action: 'drc', spawnResult: r, payload, toolVersion });
    } finally { try { rmSync(tmpDir, { recursive: true }); } catch { /* cleanup best-effort */ } }
  }

  if (action === 'erc') {
    const tmpDir = mkdtempSync(join(tmpdir(), 'sword-kicad-'));
    const reportFile = join(tmpDir, 'erc.json');
    try {
      const r = await spawnTool(bin, ['sch', 'erc', '--output', reportFile, '--format', 'json', file], { timeoutMs: 60000, signal: opts.signal });
      r.durationMs = Date.now() - start;
      let payload = null;
      try { const { readFileSync } = await import('node:fs'); payload = parseDrcReport(readFileSync(reportFile, 'utf8')); } catch { /* ok */ }
      return labResult({ adapter: 'kicad', action: 'erc', spawnResult: r, payload, toolVersion });
    } finally { try { rmSync(tmpDir, { recursive: true }); } catch { /* ok */ } }
  }

  if (action === 'export-gerbers') {
    const { dirname } = await import('node:path');
    const { mkdirSync } = await import('node:fs');
    const outDir = args.outputDir ?? join(dirname(file), 'gerbers');
    mkdirSync(outDir, { recursive: true });
    const r = await spawnTool(bin, ['pcb', 'export', 'gerbers', '--output', outDir, file], { timeoutMs: 90000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'kicad', action, spawnResult: r, payload: { outputDir: outDir }, toolVersion });
  }

  if (action === 'export-step') {
    const outFile = args.outputFile ?? file.replace(/\.kicad_pcb$/, '.step');
    const r = await spawnTool(bin, ['pcb', 'export', 'step', '--output', outFile, file], { timeoutMs: 90000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'kicad', action, spawnResult: r, payload: { outputFile: outFile }, toolVersion });
  }

  if (action === 'export-bom') {
    const outFile = args.outputFile ?? file.replace(/\.kicad_sch$/, '-bom.csv');
    const r = await spawnTool(bin, ['sch', 'export', 'bom', '--output', outFile, file], { timeoutMs: 60000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'kicad', action, spawnResult: r, payload: { outputFile: outFile }, toolVersion });
  }

  if (action === 'export-pdf') {
    const isSchematic = file.endsWith('.kicad_sch');
    const outFile = args.outputFile ?? file.replace(/\.(kicad_sch|kicad_pcb)$/, '.pdf');
    const subcmd = isSchematic ? ['sch', 'export', 'pdf'] : ['pcb', 'export', 'pdf'];
    const r = await spawnTool(bin, [...subcmd, '--output', outFile, file], { timeoutMs: 60000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'kicad', action, spawnResult: r, payload: { outputFile: outFile }, toolVersion });
  }
}
