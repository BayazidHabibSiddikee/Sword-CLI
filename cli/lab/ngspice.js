/**
 * cli/lab/ngspice.js — ngspice circuit simulation adapter (Phase 4).
 *
 * Wraps ngspice (batch mode) for:
 *   run-netlist   Run a SPICE netlist file and return parsed output vectors
 *   check-netlist Syntax check a netlist without running simulation
 *   version       ngspice version
 *
 * Requires ngspice: sudo apt install ngspice
 * ngspice runs in batch mode (-b), reads netlist from file, writes output to stdout.
 */

import { spawnTool, probeVersion, labResult, isAvailable } from './adapter-base.js';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BIN = 'ngspice';

export const ADAPTER_META = {
  name: 'lab_ngspice',
  category: 'electronics',
  description: 'ngspice circuit simulation: run SPICE netlist in batch mode and parse output vectors.',
  capabilities: ['read'],
  risk: 'low',
  permissions: [],
  dependencies: [{ executable: BIN, optional: false }],
  timeoutMs: 120000,
};

export const ACTIONS = [
  { name: 'run-netlist',   description: 'Run a SPICE netlist in batch mode and return parsed output', requiresHardwareApproval: false },
  { name: 'check-netlist', description: 'Syntax-check a netlist without running simulation',          requiresHardwareApproval: false },
  { name: 'version',       description: 'Report ngspice version',                                    requiresHardwareApproval: false },
];

/** Parse ngspice batch output into named vectors. */
function parseNgspiceOutput(text) {
  const vectors = {};
  const lines = text.split('\n');
  let currentVector = null;
  for (const line of lines) {
    // ngspice prints "Index     variable1   variable2 ..."
    const headerMatch = line.match(/^Index\s+(.+)/);
    if (headerMatch) {
      const names = headerMatch[1].trim().split(/\s+/);
      for (const n of names) vectors[n] = [];
      currentVector = names;
      continue;
    }
    if (currentVector && /^\s*\d+/.test(line)) {
      const parts = line.trim().split(/\s+/);
      const idx = parseInt(parts[0], 10);
      if (!isNaN(idx)) {
        for (let i = 0; i < currentVector.length; i++) {
          const v = parseFloat(parts[i + 1]);
          if (!isNaN(v)) vectors[currentVector[i]].push(v);
        }
      }
    }
  }
  // Also capture error lines
  const errors = lines.filter(l => /error|fatal|warning/i.test(l)).map(l => l.trim()).filter(Boolean);
  return { vectors, errors, vectorCount: Object.keys(vectors).length };
}

export async function run(action, args = {}, opts = {}) {
  const toolVersion = await probeVersion(BIN);
  const start = Date.now();

  if (action === 'version') {
    const r = await spawnTool(BIN, ['--version'], { timeoutMs: 5000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'ngspice', action, spawnResult: r, payload: { version: toolVersion }, toolVersion });
  }

  const file = args.file ?? args.netlist;
  if (!file) return labResult({ adapter: 'ngspice', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: `${action} requires a netlist file path (args.file)` });

  if (action === 'check-netlist') {
    // Dry-run: parse only, quit immediately
    const tmpDir = mkdtempSync(join(tmpdir(), 'sword-ngspice-'));
    const quitNetlist = join(tmpDir, 'quit.sp');
    try {
      // Append .end to force immediate exit after parsing
      const { readFileSync } = await import('node:fs');
      const content = readFileSync(file, 'utf8');
      writeFileSync(quitNetlist, content + '\n.control\nquit\n.endc\n');
      const r = await spawnTool(BIN, ['-b', quitNetlist], { timeoutMs: 15000, signal: opts.signal });
      r.durationMs = Date.now() - start;
      const errors = (r.stdout + r.stderr).split('\n').filter(l => /error|fatal/i.test(l)).map(l => l.trim()).filter(Boolean);
      return labResult({ adapter: 'ngspice', action, spawnResult: r, payload: { errors, valid: errors.length === 0 }, toolVersion });
    } finally { try { rmSync(tmpDir, { recursive: true }); } catch { /* ok */ } }
  }

  if (action === 'run-netlist') {
    const r = await spawnTool(BIN, ['-b', file], { timeoutMs: args.timeoutMs ?? 60000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    const payload = parseNgspiceOutput(r.stdout + r.stderr);
    return labResult({ adapter: 'ngspice', action, spawnResult: r, payload, toolVersion });
  }

  return labResult({ adapter: 'ngspice', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: `Unknown ngspice action: ${action}` });
}
