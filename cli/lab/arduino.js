/**
 * cli/lab/arduino.js — Arduino CLI adapter (Phase 4).
 *
 * Wraps arduino-cli for:
 *   board-list    List connected boards (read-only, no hardware risk)
 *   core-list     List installed cores
 *   core-search   Search available cores
 *   lib-list      List installed libraries
 *   compile       Compile a sketch (read-only, requires --fqbn)
 *   upload        Upload to board — HARDWARE WRITE, requires approval
 *   version       arduino-cli version
 *
 * Requires arduino-cli: https://arduino.github.io/arduino-cli/installation/
 *   curl -fsSL https://raw.githubusercontent.com/arduino/arduino-cli/master/install.sh | sh
 */

import { spawnTool, probeVersion, labResult, isAvailable } from './adapter-base.js';

const BIN = 'arduino-cli';

export const ADAPTER_META = {
  name: 'lab_arduino',
  category: 'embedded',
  description: 'Arduino CLI: board discovery, core/library management, sketch compile and upload.',
  capabilities: ['read', 'device'],
  risk: 'moderate',
  permissions: ['scope:owned-device'],
  dependencies: [{ executable: BIN, optional: false }],
  timeoutMs: 120000,
};

export const ACTIONS = [
  { name: 'board-list',   description: 'List connected Arduino boards',                requiresHardwareApproval: false },
  { name: 'core-list',    description: 'List installed Arduino cores',                 requiresHardwareApproval: false },
  { name: 'core-search',  description: 'Search available Arduino cores by keyword',    requiresHardwareApproval: false },
  { name: 'lib-list',     description: 'List installed libraries',                     requiresHardwareApproval: false },
  { name: 'compile',      description: 'Compile an Arduino sketch (no upload)',         requiresHardwareApproval: false },
  { name: 'upload',       description: 'Upload compiled sketch to board — HARDWARE WRITE', requiresHardwareApproval: true },
  { name: 'version',      description: 'Report arduino-cli version',                   requiresHardwareApproval: false },
];

export async function run(action, args = {}, opts = {}) {
  const toolVersion = await probeVersion(BIN, ['version', '--json'])
    .then(v => v).catch(() => null);
  const start = Date.now();

  if (action === 'version') {
    const r = await spawnTool(BIN, ['version'], { timeoutMs: 5000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'arduino', action, spawnResult: r, payload: { version: toolVersion }, toolVersion });
  }

  if (action === 'board-list') {
    const r = await spawnTool(BIN, ['board', 'list', '--json'], { timeoutMs: 10000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    let payload = null;
    try { const data = JSON.parse(r.stdout); payload = { boards: data.detected_ports ?? data }; } catch { /* ok, raw output still there */ }
    return labResult({ adapter: 'arduino', action, spawnResult: r, payload, toolVersion });
  }

  if (action === 'core-list') {
    const r = await spawnTool(BIN, ['core', 'list', '--json'], { timeoutMs: 15000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    let payload = null;
    try { const data = JSON.parse(r.stdout); payload = { cores: data.platforms ?? data }; } catch { /* ok */ }
    return labResult({ adapter: 'arduino', action, spawnResult: r, payload, toolVersion });
  }

  if (action === 'core-search') {
    const q = args.query ?? args.q ?? '';
    if (!q) return labResult({ adapter: 'arduino', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'core-search requires query argument' });
    const r = await spawnTool(BIN, ['core', 'search', q, '--json'], { timeoutMs: 30000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    let payload = null;
    try { const data = JSON.parse(r.stdout); payload = { results: data.platforms ?? data }; } catch { /* ok */ }
    return labResult({ adapter: 'arduino', action, spawnResult: r, payload, toolVersion });
  }

  if (action === 'lib-list') {
    const r = await spawnTool(BIN, ['lib', 'list', '--json'], { timeoutMs: 15000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    let payload = null;
    try { const data = JSON.parse(r.stdout); payload = { libraries: data.installed_libraries ?? data }; } catch { /* ok */ }
    return labResult({ adapter: 'arduino', action, spawnResult: r, payload, toolVersion });
  }

  if (action === 'compile') {
    const sketch = args.sketch ?? args.file;
    const fqbn   = args.fqbn ?? args.board;
    if (!sketch) return labResult({ adapter: 'arduino', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'compile requires sketch path (args.sketch)' });
    if (!fqbn)   return labResult({ adapter: 'arduino', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'compile requires board FQBN (args.fqbn) e.g. arduino:avr:uno or esp32:esp32:esp32' });
    const cliArgs = ['compile', '--fqbn', fqbn, '--json', sketch];
    const r = await spawnTool(BIN, cliArgs, { timeoutMs: 120000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    let payload = null;
    try { const data = JSON.parse(r.stdout); payload = { success: data.success, compiler_out: data.compiler_out, compiler_err: data.compiler_err }; } catch { /* ok */ }
    return labResult({ adapter: 'arduino', action, spawnResult: r, payload, toolVersion });
  }

  if (action === 'upload') {
    // Hardware write — requires explicit port and fqbn
    const sketch = args.sketch ?? args.file;
    const fqbn   = args.fqbn ?? args.board;
    const port   = args.port;
    if (!sketch || !fqbn || !port) {
      return labResult({ adapter: 'arduino', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' },
        error: 'upload requires sketch, fqbn, and port (e.g. /dev/ttyUSB0). Confirm the device is yours before uploading.' });
    }
    const r = await spawnTool(BIN, ['upload', '--fqbn', fqbn, '--port', port, '--json', sketch], { timeoutMs: 120000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'arduino', action, spawnResult: r, toolVersion });
  }

  return labResult({ adapter: 'arduino', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: `Unknown Arduino action: ${action}. Available: ${ACTIONS.map(a => a.name).join(', ')}` });
}
