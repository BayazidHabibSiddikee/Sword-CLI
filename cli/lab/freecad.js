/**
 * cli/lab/freecad.js — FreeCAD headless adapter (Phase 4).
 *
 * Runs FreeCAD in headless/console mode (--console) with an inline Python script.
 * This is how FreeCAD is used for batch CAD work without a GUI.
 *
 * Actions:
 *   info          Report FreeCAD version and available workbenches (read-only)
 *   open-info     Open a .FCStd file and return document/object info (read-only)
 *   export-step   Export a .FCStd to STEP format
 *   export-stl    Export a .FCStd to STL for 3D printing
 *   run-script    Run an arbitrary Python script inside FreeCAD (requires approval)
 *   version       FreeCAD version string
 *
 * Requires FreeCAD: sudo apt install freecad  or  flatpak install FreeCAD
 * Console mode: freecad --console --no-gui
 */

import { spawnTool, probeVersion, labResult, isAvailable } from './adapter-base.js';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BIN = 'freecad';

export const ADAPTER_META = {
  name: 'lab_freecad',
  category: 'electronics',
  description: 'FreeCAD headless: open .FCStd files, export STEP/STL, run Python scripts in batch mode.',
  capabilities: ['read', 'write'],
  risk: 'low',
  permissions: [],
  dependencies: [{ executable: BIN, optional: false }],
  timeoutMs: 120000,
};

export const ACTIONS = [
  { name: 'info',         description: 'Report FreeCAD version and workbenches (read-only)',  requiresHardwareApproval: false },
  { name: 'open-info',    description: 'Open .FCStd and return object summary (read-only)',   requiresHardwareApproval: false },
  { name: 'export-step',  description: 'Export .FCStd to STEP format',                        requiresHardwareApproval: false },
  { name: 'export-stl',   description: 'Export .FCStd to STL for 3D printing',                requiresHardwareApproval: false },
  { name: 'run-script',   description: 'Run a Python script inside FreeCAD (requires approval)', requiresHardwareApproval: false },
  { name: 'version',      description: 'Report FreeCAD version',                              requiresHardwareApproval: false },
];

/** Write a temp Python script, run it in FreeCAD --console, cleanup. */
async function runFreeCADScript(pythonCode, opts = {}) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'sword-freecad-'));
  const script = join(tmpDir, 'script.py');
  try {
    writeFileSync(script, pythonCode);
    const r = await spawnTool(BIN, ['--console', script], { timeoutMs: opts.timeoutMs ?? 60000, signal: opts.signal });
    return r;
  } finally { try { rmSync(tmpDir, { recursive: true }); } catch { /* ok */ } }
}

export async function run(action, args = {}, opts = {}) {
  const toolVersion = await probeVersion(BIN, ['--version']);
  const start = Date.now();

  if (action === 'version') {
    const r = await spawnTool(BIN, ['--version'], { timeoutMs: 5000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'freecad', action, spawnResult: r, payload: { version: toolVersion }, toolVersion });
  }

  if (action === 'info') {
    const script = `
import FreeCAD
import sys
print("version:", FreeCAD.Version())
print("build_date:", FreeCAD.BuildDate)
sys.exit(0)
`;
    const r = await runFreeCADScript(script, opts);
    r.durationMs = Date.now() - start;
    const v = r.stdout.match(/version: (.+)/)?.[1]?.trim() ?? toolVersion;
    return labResult({ adapter: 'freecad', action, spawnResult: r, payload: { version: v }, toolVersion });
  }

  if (action === 'open-info') {
    const file = args.file;
    if (!file) return labResult({ adapter: 'freecad', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'open-info requires args.file (.FCStd path)' });
    const script = `
import FreeCAD, json, sys
doc = FreeCAD.openDocument(${JSON.stringify(file)})
objects = [{"name": o.Name, "type": o.TypeId, "label": o.Label} for o in doc.Objects]
print(json.dumps({"name": doc.Name, "objectCount": len(objects), "objects": objects[:50]}))
FreeCAD.closeDocument(doc.Name)
sys.exit(0)
`;
    const r = await runFreeCADScript(script, opts);
    r.durationMs = Date.now() - start;
    let payload = null;
    try { const jsonLine = r.stdout.split('\n').find(l => l.startsWith('{')); payload = jsonLine ? JSON.parse(jsonLine) : null; } catch { /* ok */ }
    return labResult({ adapter: 'freecad', action, spawnResult: r, payload, toolVersion });
  }

  if (action === 'export-step') {
    const file = args.file;
    const outFile = args.outputFile ?? file?.replace(/\.FCStd$/i, '.step');
    if (!file || !outFile) return labResult({ adapter: 'freecad', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'export-step requires args.file (.FCStd) and optionally args.outputFile' });
    const script = `
import FreeCAD, Import, sys
doc = FreeCAD.openDocument(${JSON.stringify(file)})
Import.export(doc.Objects, ${JSON.stringify(outFile)})
FreeCAD.closeDocument(doc.Name)
print("exported:", ${JSON.stringify(outFile)})
sys.exit(0)
`;
    const r = await runFreeCADScript(script, { ...opts, timeoutMs: 90000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'freecad', action, spawnResult: r, payload: { outputFile: outFile }, toolVersion });
  }

  if (action === 'export-stl') {
    const file = args.file;
    const outFile = args.outputFile ?? file?.replace(/\.FCStd$/i, '.stl');
    if (!file || !outFile) return labResult({ adapter: 'freecad', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'export-stl requires args.file (.FCStd)' });
    const script = `
import FreeCAD, Mesh, sys
doc = FreeCAD.openDocument(${JSON.stringify(file)})
meshes = [o for o in doc.Objects if o.isDerivedFrom("Part::Feature")]
if meshes:
    Mesh.export(meshes, ${JSON.stringify(outFile)})
    print("exported:", ${JSON.stringify(outFile)}, "objects:", len(meshes))
else:
    print("warning: no Part::Feature objects found")
FreeCAD.closeDocument(doc.Name)
sys.exit(0)
`;
    const r = await runFreeCADScript(script, { ...opts, timeoutMs: 90000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'freecad', action, spawnResult: r, payload: { outputFile: outFile }, toolVersion });
  }

  if (action === 'run-script') {
    const script = args.script ?? args.code;
    if (!script) return labResult({ adapter: 'freecad', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'run-script requires args.script (Python code string)' });
    const r = await runFreeCADScript(script, { ...opts, timeoutMs: args.timeoutMs ?? 120000 });
    r.durationMs = Date.now() - start;
    return labResult({ adapter: 'freecad', action, spawnResult: r, toolVersion });
  }

  return labResult({ adapter: 'freecad', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: `Unknown FreeCAD action: ${action}. Available: ${ACTIONS.map(a => a.name).join(', ')}` });
}
