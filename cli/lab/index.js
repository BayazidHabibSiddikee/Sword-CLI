/**
 * cli/lab/index.js — Engineering Lab adapter registry (Phase 4).
 *
 * Each adapter exports:
 *   ADAPTER_META  — tool-registry metadata (registered automatically here)
 *   run(action, args, opts)  — execute an action, returns a LabResult
 *   actions       — object of { name: string, description: string }[]
 *
 * A LabResult is:
 * {
 *   ok:         boolean
 *   adapter:    string        — adapter name (e.g. 'kicad')
 *   action:     string        — action run (e.g. 'drc')
 *   durationMs: number
 *   stdout:     string        — raw tool output (bounded)
 *   stderr:     string
 *   exitCode:   number|null
 *   payload:    object|null   — structured parsed output
 *   error:      string|null
 *   toolVersion: string|null  — tool version string from probe
 *   available:  boolean       — was the binary present?
 * }
 *
 * Hardware safety: adapters that flash, actuate, or erase always set
 * `requiresHardwareApproval: true` on the action — flow.js checks this
 * before dispatch and prompts the user with the exact device and operation.
 */

import { registerTool } from '../tool-registry.js';

export { run as runKicad,     ADAPTER_META as KICAD_META,     ACTIONS as KICAD_ACTIONS }     from './kicad.js';
export { run as runArduino,   ADAPTER_META as ARDUINO_META,   ACTIONS as ARDUINO_ACTIONS }   from './arduino.js';
export { run as runEsptool,   ADAPTER_META as ESPTOOL_META,   ACTIONS as ESPTOOL_ACTIONS }   from './esptool.js';
export { run as runNgspice,   ADAPTER_META as NGSPICE_META,   ACTIONS as NGSPICE_ACTIONS }   from './ngspice.js';
export { run as runRos2,      ADAPTER_META as ROS2_META,      ACTIONS as ROS2_ACTIONS }      from './ros2.js';
export { run as runFreecad,   ADAPTER_META as FREECAD_META,   ACTIONS as FREECAD_ACTIONS }   from './freecad.js';
export { run as runSerial,    ADAPTER_META as SERIAL_META,    ACTIONS as SERIAL_ACTIONS }    from './serial.js';

/** Register all lab adapters into the tool registry. Call once at startup. */
export async function registerLabAdapters() {
  const adapters = await Promise.all([
    import('./kicad.js'),
    import('./arduino.js'),
    import('./esptool.js'),
    import('./ngspice.js'),
    import('./ros2.js'),
    import('./freecad.js'),
    import('./serial.js'),
  ]);
  for (const adapter of adapters) {
    if (adapter.ADAPTER_META) registerTool(adapter.ADAPTER_META);
  }
}

/** Probe all lab adapters and return availability summary. */
export async function labStatus() {
  const { checkAvailability } = await import('../tool-registry.js');
  const names = ['lab_kicad', 'lab_arduino', 'lab_esptool', 'lab_ngspice', 'lab_ros2', 'lab_freecad', 'lab_serial'];
  const results = [];
  for (const name of names) {
    const r = await checkAvailability(name);
    results.push({ name, ...r });
  }
  return results;
}
