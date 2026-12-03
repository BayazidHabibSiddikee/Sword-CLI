/**
 * cli/lab/esptool.js — esptool adapter (Phase 4).
 *
 * Wraps esptool.py for ESP32/ESP8266:
 *   chip-info     Read chip description, features, MAC — read-only
 *   flash-id      Read flash chip info — read-only
 *   read-flash    Read flash memory to file — read-only (slow)
 *   write-flash   Write firmware to flash — HARDWARE WRITE, requires approval
 *   erase-flash   Erase entire flash — DESTRUCTIVE, requires approval
 *   version       esptool version
 *
 * Attempts to find esptool as: esptool.py, esptool, python3 -m esptool
 * Install: pip install esptool
 */

import { spawnTool, labResult, isAvailable, probeVersion } from './adapter-base.js';

function findEsptool() {
  if (isAvailable('esptool.py')) return { cmd: 'esptool.py', args: [] };
  if (isAvailable('esptool'))    return { cmd: 'esptool',    args: [] };
  // Try python3 -m esptool
  if (isAvailable('python3'))    return { cmd: 'python3',    args: ['-m', 'esptool'] };
  return null;
}

export const ADAPTER_META = {
  name: 'lab_esptool',
  category: 'embedded',
  description: 'esptool: ESP32/ESP8266 chip-info, flash-id, read/write flash, firmware operations.',
  capabilities: ['read', 'device', 'flash'],
  risk: 'high',
  permissions: ['scope:owned-device', 'approval:always'],
  dependencies: [{ executable: 'esptool.py', optional: true }, { executable: 'esptool', optional: true }],
  timeoutMs: 180000,
};

export const ACTIONS = [
  { name: 'chip-info',   description: 'Read chip description, features, MAC (read-only)',           requiresHardwareApproval: false },
  { name: 'flash-id',    description: 'Read flash chip manufacturer/size (read-only)',              requiresHardwareApproval: false },
  { name: 'read-flash',  description: 'Read flash memory to a local file (read-only, slow)',        requiresHardwareApproval: false },
  { name: 'write-flash', description: 'Write firmware binary to flash — HARDWARE WRITE',           requiresHardwareApproval: true },
  { name: 'erase-flash', description: 'Erase entire flash — DESTRUCTIVE, all data lost',           requiresHardwareApproval: true },
  { name: 'version',     description: 'Report esptool version',                                    requiresHardwareApproval: false },
];

export async function run(action, args = {}, opts = {}) {
  const found = findEsptool();
  const start = Date.now();

  if (!found) {
    return labResult({
      adapter: 'esptool', action,
      spawnResult: { available: false, exitCode: 127, stdout: '', stderr: 'esptool not found. Install with: pip install esptool' },
      error: 'esptool not installed. Run: pip install esptool',
    });
  }

  const { cmd, args: prefix } = found;
  const port = args.port ?? args.p;
  const baud = args.baud ?? args.b ?? '115200';
  const portArgs = port ? ['--port', port, '--baud', String(baud)] : [];

  const run_ = async (extraArgs, timeoutMs = 30000) => {
    const r = await spawnTool(cmd, [...prefix, ...portArgs, ...extraArgs], { timeoutMs, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return r;
  };

  if (action === 'version') {
    const r = await spawnTool(cmd, [...prefix, 'version'], { timeoutMs: 5000 });
    r.durationMs = Date.now() - start;
    const v = (r.stdout + r.stderr).match(/\d+\.\d+[\.\d]*/)?.[0] ?? null;
    return labResult({ adapter: 'esptool', action, spawnResult: r, payload: { version: v }, toolVersion: v });
  }

  if (action === 'chip-info') {
    const r = await run_(['chip_id'], 15000);
    const payload = {
      chip: r.stdout.match(/Chip is (.+)/)?.[1]?.trim() ?? null,
      features: r.stdout.match(/Features: (.+)/)?.[1]?.trim() ?? null,
      mac: r.stdout.match(/MAC: (.+)/)?.[1]?.trim() ?? null,
    };
    return labResult({ adapter: 'esptool', action, spawnResult: r, payload });
  }

  if (action === 'flash-id') {
    const r = await run_(['flash_id'], 15000);
    const payload = {
      manufacturer: r.stdout.match(/Manufacturer: (.+)/)?.[1]?.trim() ?? null,
      size: r.stdout.match(/Detected flash size: (.+)/)?.[1]?.trim() ?? null,
    };
    return labResult({ adapter: 'esptool', action, spawnResult: r, payload });
  }

  if (action === 'read-flash') {
    const outFile = args.outputFile ?? args.output;
    const offset  = args.offset ?? '0x0';
    const size    = args.size;
    if (!outFile || !size) return labResult({ adapter: 'esptool', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'read-flash requires outputFile and size (e.g. 0x400000 for 4MB)' });
    if (!port) return labResult({ adapter: 'esptool', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'read-flash requires port (e.g. /dev/ttyUSB0)' });
    const r = await run_(['read_flash', offset, size, outFile], 180000);
    return labResult({ adapter: 'esptool', action, spawnResult: r, payload: { outputFile: outFile, offset, size } });
  }

  if (action === 'write-flash') {
    const firmware = args.firmware ?? args.file;
    const offset   = args.offset ?? '0x0';
    if (!firmware) return labResult({ adapter: 'esptool', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'write-flash requires firmware file path' });
    if (!port) return labResult({ adapter: 'esptool', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'write-flash requires port. Confirm this device is yours before flashing.' });
    const r = await run_(['write_flash', offset, firmware], 300000);
    return labResult({ adapter: 'esptool', action, spawnResult: r, payload: { firmware, offset } });
  }

  if (action === 'erase-flash') {
    if (!port) return labResult({ adapter: 'esptool', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'erase-flash requires port. ALL FLASH DATA WILL BE LOST. Confirm this device is yours.' });
    const r = await run_(['erase_flash'], 60000);
    return labResult({ adapter: 'esptool', action, spawnResult: r, payload: { erased: r.exitCode === 0 } });
  }

  return labResult({ adapter: 'esptool', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Unknown esptool action: ${action}. Available: ${ACTIONS.map(a => a.name).join(', ')}` });
}
