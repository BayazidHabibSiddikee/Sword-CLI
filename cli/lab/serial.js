/**
 * cli/lab/serial.js — Serial port adapter (Phase 4).
 *
 * Handles serial device discovery and diagnostics.
 * Does NOT open interactive sessions (that requires a TTY).
 *
 * Actions:
 *   list-ports    List available serial ports (/dev/ttyUSB*, /dev/ttyACM*, /dev/serial/*)
 *   port-info     Show metadata for a specific port (udevadm info)
 *   read-line     Read a single line from a port (non-interactive, 5s timeout)
 *   version       Report available serial tools
 *
 * Note: interactive sessions (minicom, tio, screen) cannot be automated here —
 * they require a full TTY and user interaction. Use run_command for those.
 */

import { spawnTool, labResult, isAvailable } from './adapter-base.js';
import { readdirSync, existsSync } from 'node:fs';

export const ADAPTER_META = {
  name: 'lab_serial',
  category: 'embedded',
  description: 'Serial port discovery: list /dev/ttyUSB*/ttyACM*, port metadata via udevadm, single-line read.',
  capabilities: ['read', 'device'],
  risk: 'low',
  permissions: [],
  dependencies: [],
  timeoutMs: 15000,
};

export const ACTIONS = [
  { name: 'list-ports', description: 'List available serial ports',                   requiresHardwareApproval: false },
  { name: 'port-info',  description: 'Show udev metadata for a serial port',          requiresHardwareApproval: false },
  { name: 'read-line',  description: 'Read one line from a serial port (5s timeout)', requiresHardwareApproval: false },
  { name: 'version',    description: 'Report available serial tools',                 requiresHardwareApproval: false },
];

function discoverPorts() {
  const dirs = ['/dev'];
  const patterns = [/^ttyUSB\d+$/, /^ttyACM\d+$/, /^ttyS\d+$/, /^rfcomm\d+$/];
  const ports = [];
  for (const dir of dirs) {
    try {
      const entries = readdirSync(dir);
      for (const entry of entries) {
        if (patterns.some(p => p.test(entry))) ports.push(`${dir}/${entry}`);
      }
    } catch { /* /dev not accessible */ }
  }
  // Also check /dev/serial/by-id (symlinks with device names)
  if (existsSync('/dev/serial/by-id')) {
    try {
      const byId = readdirSync('/dev/serial/by-id');
      for (const entry of byId) ports.push({ symlink: `/dev/serial/by-id/${entry}` });
    } catch { /* ok */ }
  }
  return ports;
}

export async function run(action, args = {}, opts = {}) {
  const start = Date.now();

  if (action === 'version') {
    const tools = { screen: isAvailable('screen'), minicom: isAvailable('minicom'), tio: isAvailable('tio'), picocom: isAvailable('picocom'), stty: isAvailable('stty') };
    const payload = { available: tools, note: 'Interactive serial sessions require a TTY — use run_command with minicom/tio/screen' };
    return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 0, stdout: '', stderr: '' }, payload });
  }

  if (action === 'list-ports') {
    const ports = discoverPorts();
    return labResult({
      adapter: 'serial', action,
      spawnResult: { available: true, exitCode: 0, stdout: ports.map(p => typeof p === 'string' ? p : p.symlink).join('\n'), stderr: '', durationMs: Date.now() - start },
      payload: { ports, count: ports.length },
    });
  }

  if (action === 'port-info') {
    const port = args.port ?? args.name;
    if (!port) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'port-info requires args.port (e.g. /dev/ttyUSB0)' });
    if (!existsSync(port)) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Port ${port} does not exist` });
    if (isAvailable('udevadm')) {
      const r = await spawnTool('udevadm', ['info', '--query=all', `--name=${port}`], { timeoutMs: 5000 });
      r.durationMs = Date.now() - start;
      const idVendor = r.stdout.match(/ID_VENDOR=(.+)/)?.[1]?.trim();
      const idModel  = r.stdout.match(/ID_MODEL=(.+)/)?.[1]?.trim();
      const driver   = r.stdout.match(/DRIVER=(.+)/)?.[1]?.trim();
      return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port, idVendor, idModel, driver }, toolVersion: null });
    }
    // Fallback: use stty to get current settings
    const r = await spawnTool('stty', ['-F', port, '-a'], { timeoutMs: 3000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port }, toolVersion: null });
  }

  if (action === 'read-line') {
    const port = args.port ?? args.name;
    const baud = args.baud ?? 115200;
    if (!port) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'read-line requires args.port (e.g. /dev/ttyUSB0)' });
    if (!existsSync(port)) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Port ${port} does not exist` });
    // Use Python to read one line from the serial port (no pyserial = fallback to dd)
    if (isAvailable('python3')) {
      const r = await spawnTool('python3', ['-c', `
import serial, sys
try:
    with serial.Serial(${JSON.stringify(port)}, ${baud}, timeout=5) as s:
        line = s.readline().decode('utf-8', errors='replace').strip()
        print(line)
except ImportError:
    print("pyserial not installed: pip install pyserial", file=sys.stderr)
    sys.exit(1)
except Exception as e:
    print(str(e), file=sys.stderr)
    sys.exit(1)
`], { timeoutMs: 7000, signal: opts.signal });
      r.durationMs = Date.now() - start;
      return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port, baud, line: r.stdout.trim() } });
    }
    return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'read-line requires python3 + pyserial (pip install pyserial)' });
  }

  return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Unknown serial action: ${action}. Available: ${ACTIONS.map(a => a.name).join(', ')}` });
}
