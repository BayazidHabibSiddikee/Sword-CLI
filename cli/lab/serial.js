/**
 * Cross-platform serial port discovery and diagnostics.
 *
 * Interactive serial sessions still require a real terminal; this adapter only
 * lists ports, reports basic metadata, and optionally reads one line via pyserial.
 */
import { spawnTool, labResult, isAvailable } from './adapter-base.js';
import { readdirSync, existsSync } from 'node:fs';

export const ADAPTER_META = {
  name: 'lab_serial',
  category: 'embedded',
  description: 'Cross-platform serial port discovery and diagnostics.',
  capabilities: ['read', 'device'],
  risk: 'low',
  permissions: [],
  dependencies: [],
  timeoutMs: 15000,
};

export const ACTIONS = [
  { name: 'list-ports', description: 'List available serial ports', requiresHardwareApproval: false },
  { name: 'port-info', description: 'Show serial port metadata where supported', requiresHardwareApproval: false },
  { name: 'read-line', description: 'Read one line from a serial port (5s timeout)', requiresHardwareApproval: false },
  { name: 'version', description: 'Report available serial tools', requiresHardwareApproval: false },
];

const WINDOWS_PORTS_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  '$ports = @(Get-CimInstance Win32_SerialPort | Select-Object DeviceID, Name, Description, PNPDeviceID)',
  '$ports | ConvertTo-Json -Compress'
].join('; ');

function parseWindowsPorts(stdout) {
  if (!stdout?.trim()) return [];
  try {
    const parsed = JSON.parse(stdout);
    const entries = Array.isArray(parsed) ? parsed : [parsed];
    return entries
      .filter(item => typeof item?.DeviceID === 'string' && /^COM\\d+$/i.test(item.DeviceID))
      .map(item => ({
        path: item.DeviceID,
        name: item.Name ?? item.Description ?? item.DeviceID,
        description: item.Description ?? null,
        pnpId: item.PNPDeviceID ?? null,
      }));
  } catch {
    return [];
  }
}

/** Discover ports using the host's native device naming conventions. */
export async function discoverPorts({
  platform = process.platform,
  readdir = readdirSync,
  exists = existsSync,
  powershell = async () => ({ available: false, stdout: '', stderr: 'PowerShell unavailable', exitCode: 127 }),
} = {}) {
  if (platform === 'win32') {
    const result = await powershell(WINDOWS_PORTS_SCRIPT);
    return result.available && result.exitCode === 0 ? parseWindowsPorts(result.stdout) : [];
  }

  const ports = [];
  const patterns = platform === 'darwin'
    ? [/^cu\\..+$/, /^tty\\..+$/]
    : [/^ttyUSB\\d+$/, /^ttyACM\\d+$/, /^ttyS\\d+$/, /^rfcomm\\d+$/];

  try {
    for (const entry of readdir('/dev')) {
      if (patterns.some(pattern => pattern.test(entry))) ports.push({ path: `/dev/${entry}` });
    }
  } catch { /* /dev is unavailable or inaccessible */ }

  // Linux udev stable IDs; macOS exposes named /dev/cu.* and /dev/tty.* devices.
  if (platform === 'linux' && exists('/dev/serial/by-id')) {
    try {
      for (const entry of readdir('/dev/serial/by-id')) {
        ports.push({ path: `/dev/serial/by-id/${entry}`, symlink: true });
      }
    } catch { /* optional directory */ }
  }
  return ports;
}

function pythonExecutable(platform) {
  return platform === 'win32' ? 'python' : 'python3';
}

export async function run(action, args = {}, opts = {}) {
  const start = Date.now();
  const platform = opts.platform ?? process.platform;
  const powershell = script => spawnTool('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 8000, signal: opts.signal });

  if (action === 'version') {
    const tools = {
      screen: isAvailable('screen'), minicom: isAvailable('minicom'),
      tio: isAvailable('tio'), picocom: isAvailable('picocom'),
      python: isAvailable(pythonExecutable(platform)),
      stty: isAvailable('stty'), udevadm: isAvailable('udevadm'),
    };
    return labResult({
      adapter: 'serial', action,
      spawnResult: { available: true, exitCode: 0, stdout: '', stderr: '' },
      payload: { platform, available: tools, note: 'Interactive serial sessions require a TTY; use run_command with a terminal serial client.' },
    });
  }

  if (action === 'list-ports') {
    const ports = await discoverPorts({ platform, powershell });
    return labResult({
      adapter: 'serial', action,
      spawnResult: { available: true, exitCode: 0, stdout: ports.map(port => port.path).join('\\n'), stderr: '', durationMs: Date.now() - start },
      payload: { platform, ports, count: ports.length },
    });
  }

  if (action === 'port-info') {
    const port = args.port ?? args.name;
    if (!port) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'port-info requires args.port (e.g. COM3 or /dev/ttyUSB0)' });

    if (platform === 'win32') {
      if (!/^COM\\d+$/i.test(port)) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'Windows serial ports must use a COM name such as COM3' });
      const script = `Get-CimInstance Win32_SerialPort | Where-Object { $_.DeviceID -eq '${port}' } | Select-Object DeviceID, Name, Description, PNPDeviceID | ConvertTo-Json -Compress`;
      const r = await powershell(script);
      r.durationMs = Date.now() - start;
      let metadata = null;
      try { metadata = r.stdout.trim() ? JSON.parse(r.stdout) : null; } catch { /* malformed provider output */ }
      return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port, metadata } });
    }

    if (!existsSync(port)) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Port ${port} does not exist` });
    if (platform === 'linux' && isAvailable('udevadm')) {
      const r = await spawnTool('udevadm', ['info', '--query=all', `--name=${port}`], { timeoutMs: 5000, signal: opts.signal });
      r.durationMs = Date.now() - start;
      const idVendor = r.stdout.match(/ID_VENDOR=(.+)/)?.[1]?.trim();
      const idModel = r.stdout.match(/ID_MODEL=(.+)/)?.[1]?.trim();
      const driver = r.stdout.match(/DRIVER=(.+)/)?.[1]?.trim();
      return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port, idVendor, idModel, driver } });
    }
    const sttyArgs = platform === 'darwin' ? ['-f', port, '-a'] : ['-F', port, '-a'];
    const r = await spawnTool('stty', sttyArgs, { timeoutMs: 3000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port } });
  }

  if (action === 'read-line') {
    const port = args.port ?? args.name;
    const baud = Number(args.baud ?? 115200);
    if (!port) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'read-line requires args.port (e.g. COM3 or /dev/ttyUSB0)' });
    if (!Number.isInteger(baud) || baud < 1 || baud > 4000000) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: 'baud must be an integer between 1 and 4000000' });
    if (platform !== 'win32' && !existsSync(port)) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Port ${port} does not exist` });
    const python = pythonExecutable(platform);
    if (!isAvailable(python)) return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `read-line requires ${python} + pyserial (python -m pip install pyserial)` });

    const script = [
      'import serial, sys',
      'try:',
      '    with serial.Serial(sys.argv[1], int(sys.argv[2]), timeout=5) as device:',
      '        print(device.readline().decode("utf-8", errors="replace").strip())',
      'except ImportError:',
      '    print("pyserial is not installed (python -m pip install pyserial)", file=sys.stderr); sys.exit(1)',
      'except Exception as error:',
      '    print(str(error), file=sys.stderr); sys.exit(1)',
    ].join('\\n');
    const r = await spawnTool(python, ['-c', script, port, String(baud)], { timeoutMs: 7000, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'serial', action, spawnResult: r, payload: { port, baud, line: r.stdout.trim() } });
  }

  return labResult({ adapter: 'serial', action, spawnResult: { available: true, exitCode: 1, stdout: '', stderr: '' }, error: `Unknown serial action: ${action}. Available: ${ACTIONS.map(item => item.name).join(', ')}` });
}
