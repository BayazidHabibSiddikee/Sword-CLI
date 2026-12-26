// Phase 4 tests: Engineering Lab adapters — hardware-free
// All tests run without physical devices. They verify:
//   - availability detection works correctly
//   - actions return proper LabResult shape
//   - missing/unknown actions return { ok: false, error } not throws
//   - hardware-approval flags are set correctly on destructive actions
//   - lab report generation is correct
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { isAvailable, spawnTool, labResult } from '../cli/lab/adapter-base.js';
import { ADAPTER_META as KICAD_META, ACTIONS as KICAD_ACTIONS, run as runKicad } from '../cli/lab/kicad.js';
import { ADAPTER_META as ARDUINO_META, ACTIONS as ARDUINO_ACTIONS, run as runArduino } from '../cli/lab/arduino.js';
import { ADAPTER_META as ESPTOOL_META, ACTIONS as ESPTOOL_ACTIONS, run as runEsptool } from '../cli/lab/esptool.js';
import { ADAPTER_META as NGSPICE_META, ACTIONS as NGSPICE_ACTIONS, run as runNgspice } from '../cli/lab/ngspice.js';
import { ADAPTER_META as ROS2_META, ACTIONS as ROS2_ACTIONS, run as runRos2 } from '../cli/lab/ros2.js';
import { ADAPTER_META as FREECAD_META, ACTIONS as FREECAD_ACTIONS, run as runFreecad } from '../cli/lab/freecad.js';
import { ADAPTER_META as SERIAL_META, ACTIONS as SERIAL_ACTIONS, run as runSerial } from '../cli/lab/serial.js';
import { buildLabReport, saveLabReport } from '../cli/lab/lab-report.js';

function tmpDir() { return mkdtempSync(join(tmpdir(), 'sword-lab-')); }

// ── adapter-base ──────────────────────────────────────────────────────────────

test('isAvailable returns false for a nonexistent binary', () => {
  assert.equal(isAvailable('definitely_not_a_real_binary_xyzzy'), false);
});

test('isAvailable returns true for node (always present)', () => {
  assert.equal(isAvailable('node'), true);
});

test('spawnTool returns available:false for missing binary', async () => {
  const r = await spawnTool('definitely_not_a_real_binary_xyzzy', ['--version']);
  assert.equal(r.available, false);
  assert.equal(r.exitCode, 127);
});

test('spawnTool runs node --version successfully', async () => {
  const r = await spawnTool('node', ['--version']);
  assert.equal(r.available, true);
  assert.equal(r.exitCode, 0);
  assert.match(r.stdout, /v\d+\.\d+/);
});

test('spawnTool timeout kills descendants that inherit output pipes', async () => {
  const started = Date.now();
  const fixture = "const { spawn } = require('node:child_process'); spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'inherit' }); setTimeout(() => {}, 30000);";
  const r = await spawnTool('node', ['-e', fixture], { timeoutMs: 250 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 5000, 'timeout should settle promptly even with descendants');
});

test('labResult canonical shape from successful run', () => {
  const r = labResult({ adapter: 'kicad', action: 'drc', spawnResult: { exitCode: 0, stdout: 'ok', stderr: '', available: true }, payload: { violations: [] }, toolVersion: '10.0.8' });
  assert.equal(r.ok, true);
  assert.equal(r.adapter, 'kicad');
  assert.equal(r.action, 'drc');
  assert.equal(r.toolVersion, '10.0.8');
  assert.deepEqual(r.payload, { violations: [] });
  assert.equal(r.error, null);
});

test('labResult is ok:false when exitCode != 0', () => {
  const r = labResult({ adapter: 'kicad', action: 'drc', spawnResult: { exitCode: 1, stdout: '', stderr: 'fail', available: true } });
  assert.equal(r.ok, false);
});

test('labResult is ok:false when available:false', () => {
  const r = labResult({ adapter: 'ngspice', action: 'run-netlist', spawnResult: { exitCode: 127, stdout: '', stderr: 'not found', available: false } });
  assert.equal(r.ok, false);
  assert.equal(r.available, false);
});

// ── Adapter metadata ──────────────────────────────────────────────────────────

test('all adapters have required metadata fields', () => {
  const adapters = [KICAD_META, ARDUINO_META, ESPTOOL_META, NGSPICE_META, ROS2_META, FREECAD_META, SERIAL_META];
  for (const meta of adapters) {
    assert.ok(typeof meta.name === 'string' && meta.name.startsWith('lab_'), `${meta.name}: name must start with lab_`);
    assert.ok(typeof meta.description === 'string' && meta.description.length > 0, `${meta.name}: description required`);
    assert.ok(Array.isArray(meta.capabilities), `${meta.name}: capabilities required`);
    assert.ok(Array.isArray(meta.dependencies), `${meta.name}: dependencies required`);
    assert.ok(typeof meta.timeoutMs === 'number', `${meta.name}: timeoutMs required`);
  }
});

test('hardware-write actions have requiresHardwareApproval:true', () => {
  const allActions = [
    ...KICAD_ACTIONS, ...ARDUINO_ACTIONS, ...ESPTOOL_ACTIONS,
    ...NGSPICE_ACTIONS, ...ROS2_ACTIONS, ...FREECAD_ACTIONS, ...SERIAL_ACTIONS,
  ];
  // These specific action names are definitively hardware-destructive
  const destructiveNames = new Set(['upload', 'write-flash', 'erase-flash', 'burn-bootloader']);
  for (const action of allActions) {
    if (destructiveNames.has(action.name)) {
      assert.equal(action.requiresHardwareApproval, true,
        `Action "${action.name}" is destructive but requiresHardwareApproval is not true`);
    }
  }
});

test('read-only actions do NOT set requiresHardwareApproval', () => {
  const readOnly = [
    ...KICAD_ACTIONS.filter(a => ['drc', 'erc', 'version'].includes(a.name)),
    ...ROS2_ACTIONS,
    ...NGSPICE_ACTIONS,
    ...SERIAL_ACTIONS.filter(a => ['list-ports', 'version'].includes(a.name)),
  ];
  for (const action of readOnly) {
    assert.equal(action.requiresHardwareApproval, false,
      `Read-only action "${action.name}" should not require hardware approval`);
  }
});

// ── KiCad (installed) ─────────────────────────────────────────────────────────

test('kicad version returns ok result when kicad-cli is installed', async () => {
  const r = await runKicad('version', {});
  if (!isAvailable('kicad-cli')) {
    assert.equal(r.available, false);
    return;
  }
  assert.equal(r.ok, true);
  assert.equal(r.adapter, 'kicad');
  assert.ok(r.toolVersion, 'toolVersion should be populated');
});

test('kicad unknown action returns error not throw', async () => {
  const r = await runKicad('nonexistent-action', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /Unknown KiCad action/);
});

test('kicad drc without file arg returns error', async () => {
  const r = await runKicad('drc', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /file/);
});

// ── Arduino ───────────────────────────────────────────────────────────────────

test('arduino version returns structured result', async () => {
  const r = await runArduino('version', {});
  assert.equal(r.adapter, 'arduino');
  // ok only if arduino-cli is installed
  if (!isAvailable('arduino-cli')) {
    assert.equal(r.available, false);
  } else {
    assert.equal(r.ok, true);
  }
});

test('arduino compile without sketch returns error', async () => {
  const r = await runArduino('compile', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /sketch/);
});

test('arduino compile without fqbn returns error', async () => {
  const r = await runArduino('compile', { sketch: '/tmp/sketch' });
  assert.equal(r.ok, false);
  assert.match(r.error, /fqbn|FQBN/);
});

test('arduino upload without port returns error', async () => {
  const r = await runArduino('upload', { sketch: '/tmp/s', fqbn: 'arduino:avr:uno' });
  assert.equal(r.ok, false);
  assert.match(r.error, /port/);
});

// ── esptool ───────────────────────────────────────────────────────────────────

test('esptool returns not-installed message gracefully', async () => {
  const r = await runEsptool('version', {});
  // May or may not be installed — both outcomes are valid
  assert.equal(r.adapter, 'esptool');
  assert.equal(typeof r.ok, 'boolean');
});

test('esptool write-flash without port returns error', async () => {
  const r = await runEsptool('write-flash', { firmware: '/tmp/fw.bin' });
  assert.equal(r.ok, false);
  assert.match(r.error, /port/);
});

test('esptool erase-flash without port returns error', async () => {
  const r = await runEsptool('erase-flash', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /port/);
});

// ── ngspice ───────────────────────────────────────────────────────────────────

test('ngspice version returns ok when installed', async () => {
  const r = await runNgspice('version', {});
  if (!isAvailable('ngspice')) {
    assert.equal(r.available, false);
    return;
  }
  assert.equal(r.ok, true);
  assert.equal(r.adapter, 'ngspice');
});

test('ngspice run-netlist without file returns error', async () => {
  const r = await runNgspice('run-netlist', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /file|netlist/);
});

test('ngspice check-netlist on a valid netlist file', async () => {
  if (!isAvailable('ngspice')) return; // skip if not installed
  const dir = tmpDir();
  try {
    const netlist = join(dir, 'test.sp');
    writeFileSync(netlist, `* Simple RC circuit
V1 1 0 DC 5V
R1 1 2 1k
C1 2 0 1uF
.tran 1us 1ms
.end
`);
    const r = await runNgspice('check-netlist', { file: netlist });
    assert.equal(r.adapter, 'ngspice');
    assert.ok(r.payload?.valid !== undefined, 'payload should have valid field');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, { timeout: 15000 });

// ── ROS 2 ─────────────────────────────────────────────────────────────────────

test('ros2 unknown action returns error not throw', async () => {
  const r = await runRos2('nonexistent-action', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /Unknown ROS 2 action/);
});

test('ros2 topic-info without topic returns error', async () => {
  const r = await runRos2('topic-info', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /topic/);
});

test('ros2 param-list without node returns error', async () => {
  const r = await runRos2('param-list', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /node/);
});

// ── FreeCAD ───────────────────────────────────────────────────────────────────

test('freecad open-info without file returns error', async () => {
  const r = await runFreecad('open-info', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /file/);
});

test('freecad export-stl without file returns error', async () => {
  const r = await runFreecad('export-stl', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /file/);
});

// ── Serial ────────────────────────────────────────────────────────────────────

test('serial list-ports returns structured result', async () => {
  const r = await runSerial('list-ports', {});
  assert.equal(r.ok, true);
  assert.equal(r.adapter, 'serial');
  assert.ok(Array.isArray(r.payload?.ports));
});

test('serial version reports available tools', async () => {
  const r = await runSerial('version', {});
  assert.equal(r.ok, true);
  assert.ok(typeof r.payload?.available === 'object');
});

test('serial read-line without port returns error', async () => {
  const r = await runSerial('read-line', {});
  assert.equal(r.ok, false);
  assert.match(r.error, /port/);
});

test('serial port-info for nonexistent port returns error', async () => {
  const r = await runSerial('port-info', { port: process.platform === 'win32' ? 'COM999' : '/dev/ttyDOESNOTEXIST99' });
  assert.equal(r.ok, false);
  assert.match(r.error, /does not exist/);
});

// ── Lab report ────────────────────────────────────────────────────────────────

test('buildLabReport generates valid Markdown with all sections', () => {
  const result = {
    ok: false, adapter: 'kicad', action: 'drc', durationMs: 1234,
    exitCode: 1, toolVersion: '10.0.8', available: true, truncated: false, sandbox: null,
    stdout: 'DRC output', stderr: 'some warning',
    payload: { violations: [{ severity: 'error', rule: 'clearance', message: 'Too close', position: '(10, 20)' }], count: 1 },
    error: null,
  };
  const md = buildLabReport('KiCad DRC Test', [result]);
  assert.match(md, /# Lab Report: KiCad DRC Test/);
  assert.match(md, /kicad \/ drc/);
  assert.match(md, /10\.0\.8/);
  assert.match(md, /1234 ms/);
  assert.match(md, /Violations/);
  assert.match(md, /Too close/);
  assert.match(md, /DRC output/);
  assert.match(md, /some warning/);
});

test('saveLabReport writes 0600 file and returns path', async () => {
  const dir = tmpDir();
  try {
    const md = buildLabReport('Test', [{ ok: true, adapter: 'ngspice', action: 'version', durationMs: 10, stdout: '', stderr: '', exitCode: 0, available: true, truncated: false, sandbox: null, payload: null, error: null }]);
    const path = await saveLabReport(dir, 'ngspice-version', md);
    assert.ok(path.endsWith('.md'));
    const { lstatSync } = await import('node:fs');
    const stat = lstatSync(path);
    if (process.platform !== 'win32') assert.equal(stat.mode & 0o777, 0o600);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── Lab index ─────────────────────────────────────────────────────────────────

test('registerLabAdapters runs without error', async () => {
  const { registerLabAdapters } = await import('../cli/lab/index.js');
  await assert.doesNotReject(() => registerLabAdapters());
});

test('labStatus returns a summary array', async () => {
  const { labStatus } = await import('../cli/lab/index.js');
  const status = await labStatus();
  assert.ok(Array.isArray(status));
  assert.ok(status.length > 0);
  for (const s of status) {
    assert.ok(typeof s.name === 'string');
    assert.ok(typeof s.available === 'boolean');
  }
});
