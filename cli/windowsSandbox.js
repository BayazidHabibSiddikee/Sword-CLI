// Windows Sandbox backend for run_command.
//
// The project directory is the only writable project mapping. The guest has no
// network or clipboard/printer/audio/video redirection. Executable tool directories
// are read-only; the host user profile is never mounted. Project changes persist
// because the workspace mapping is writable.

import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, stat, lstat, open } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { win32 } from 'node:path';

const GUEST_ROOT = 'C:\\SwordSandbox';
const GUEST_WORKSPACE = GUEST_ROOT + '\\Workspace';
const GUEST_INPUT = GUEST_ROOT + '\\Control\\Input';
const GUEST_OUTPUT = GUEST_ROOT + '\\Control\\Output';
const GUEST_TOOLS = GUEST_ROOT + '\\Tools';
const OUTPUT_LIMIT = 48_000;
const OUTPUT_MAX_BYTES = OUTPUT_LIMIT * 4;
const STARTUP_GRACE_MS = 60_000;

const xml = value => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const asWindowsPath = value => String(value).replace(/\//g, '\\').replace(/\\+$/, '');
const isInside = (parent, candidate) => {
  const relative = win32.relative(asWindowsPath(parent), asWindowsPath(candidate));
  return relative === '' || (relative !== '..' && !relative.startsWith('..\\') && !win32.isAbsolute(relative));
};

function mapPath(hostPath, mappings) {
  const normalized = asWindowsPath(hostPath);
  for (const mapping of mappings) {
    if (!isInside(mapping.hostFolder, normalized)) continue;
    const relative = win32.relative(mapping.hostFolder, normalized);
    return relative ? win32.join(mapping.sandboxFolder, relative) : mapping.sandboxFolder;
  }
  return normalized;
}

function toolRootFor(executable) {
  const normalized = asWindowsPath(executable);
  const gitMatch = normalized.match(/^(.*\\Git)\\cmd\\git\.exe$/i);
  return gitMatch ? gitMatch[1] : win32.dirname(normalized);
}

export function normalizeWindowsCommand({ command, args = [], commandPath, nodeExecutable = process.execPath, exists = existsSync }) {
  if (/^(npm|npx)(\.cmd)?$/i.test(command)) {
    if (/\.js$/i.test(commandPath)) return { executable: nodeExecutable, args: [commandPath, ...args] };
    if (/\.cmd$/i.test(commandPath)) {
      const cliName = /^npx/i.test(command) ? 'npx-cli.js' : 'npm-cli.js';
      const npmCli = win32.join(win32.dirname(commandPath), 'node_modules', 'npm', 'bin', cliName);
      if (exists(npmCli)) return { executable: nodeExecutable, args: [npmCli, ...args] };
    }
  }
  return { executable: commandPath, args: [...args] };
}

/** Build a data-only plan; no user command is evaluated by PowerShell or cmd.exe. */
export function buildWindowsSandboxPlan({
  command, args = [], commandPath, cwd, workspace = cwd,
  systemRoot = 'C:\\Windows', nodeExecutable = process.execPath, exists = existsSync,
} = {}) {
  if (!commandPath || !win32.isAbsolute(asWindowsPath(commandPath))) {
    throw new TypeError('Windows Sandbox requires an absolute resolved executable path');
  }
  const normalized = normalizeWindowsCommand({ command, args, commandPath, nodeExecutable, exists });
  const executable = asWindowsPath(normalized.executable);
  const workspacePath = asWindowsPath(workspace);
  const systemPath = asWindowsPath(systemRoot);
  const mappings = [{
    hostFolder: workspacePath, sandboxFolder: GUEST_WORKSPACE,
    readOnly: false, role: 'workspace',
  }];

  let guestExecutable;
  const toolDirectories = [];
  if (isInside(workspacePath, executable)) {
    guestExecutable = mapPath(executable, mappings);
  } else if (isInside(systemPath, executable)) {
    guestExecutable = executable;
  } else {
    const toolRoot = toolRootFor(executable);
    let toolMapping = mappings.find(item => item.hostFolder.toLowerCase() === toolRoot.toLowerCase());
    if (!toolMapping) {
      const index = mappings.filter(item => item.role === 'tool').length;
      toolMapping = {
        hostFolder: toolRoot,
        sandboxFolder: win32.join(GUEST_TOOLS, 'tool-' + index),
        readOnly: true, role: 'tool',
      };
      mappings.push(toolMapping);
    }
    guestExecutable = mapPath(executable, [toolMapping]);
    toolDirectories.push(toolMapping.sandboxFolder);
    if (/\\Git$/i.test(toolRoot)) {
      toolDirectories.push(
        win32.join(toolMapping.sandboxFolder, 'cmd'),
        win32.join(toolMapping.sandboxFolder, 'mingw64', 'bin'),
        win32.join(toolMapping.sandboxFolder, 'usr', 'bin'),
      );
    } else if (/\\Python\d+$/i.test(toolRoot)) {
      toolDirectories.push(win32.join(toolMapping.sandboxFolder, 'Scripts'));
    }
  }

  return {
    executable: guestExecutable,
    args: normalized.args.map(value =>
      typeof value === 'string' && win32.isAbsolute(value) ? mapPath(value, mappings) : String(value)),
    cwd: mapPath(cwd, mappings),
    workspace: GUEST_WORKSPACE,
    toolDirectories: [...new Set(toolDirectories)],
    mappings,
  };
}

/** Hardened .wsb config: no network or host peripheral redirection. */
export function buildWindowsSandboxConfig({ mappings, inputFolder, outputFolder }) {
  const folders = [
    ...mappings,
    { hostFolder: inputFolder, sandboxFolder: GUEST_INPUT, readOnly: true },
    { hostFolder: outputFolder, sandboxFolder: GUEST_OUTPUT, readOnly: false },
  ];
  const mappedFolders = folders.map(folder =>
    '    <MappedFolder>\n' +
    '      <HostFolder>' + xml(asWindowsPath(folder.hostFolder)) + '</HostFolder>\n' +
    '      <SandboxFolder>' + xml(folder.sandboxFolder) + '</SandboxFolder>\n' +
    '      <ReadOnly>' + (folder.readOnly ? 'true' : 'false') + '</ReadOnly>\n' +
    '    </MappedFolder>').join('\n');

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Configuration>\n' +
    '  <VGpu>Disable</VGpu>\n' +
    '  <Networking>Disable</Networking>\n' +
    '  <ClipboardRedirection>Disable</ClipboardRedirection>\n' +
    '  <PrinterRedirection>Disable</PrinterRedirection>\n' +
    '  <AudioInput>Disable</AudioInput>\n' +
    '  <VideoInput>Disable</VideoInput>\n' +
    '  <ProtectedClient>Enable</ProtectedClient>\n' +
    '  <MappedFolders>\n' + mappedFolders + '\n' +
    '  </MappedFolders>\n' +
    '  <LogonCommand>\n' +
    '    <Command>powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' +
      GUEST_INPUT + '\\run.ps1"</Command>\n' +
    '  </LogonCommand>\n' +
    '</Configuration>\n';
}

/** PowerShell 5.1 guest launcher. Command and arguments arrive as JSON, not code. */
export function buildWindowsSandboxGuestScript() {
  return String.raw`$ErrorActionPreference = 'Stop'
$inputFile = 'C:\SwordSandbox\Control\Input\request.json'
$outputDir = 'C:\SwordSandbox\Control\Output'
$stdoutFile = Join-Path $outputDir 'stdout.txt'
$stderrFile = Join-Path $outputDir 'stderr.txt'
$resultFile = Join-Path $outputDir 'result.json'
$result = @{ exitCode = $null; error = $null; timedOut = $false }

function Add-Backslashes([System.Text.StringBuilder]$Builder, [int]$Count) {
  for ($index = 0; $index -lt $Count; $index++) {
    [void]$Builder.Append([char]92)
  }
}

function Quote-WindowsArgument([string]$Value) {
  if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
  $builder = New-Object System.Text.StringBuilder
  [void]$builder.Append('"')
  $slashes = 0
  foreach ($character in $Value.ToCharArray()) {
    if ($character -eq [char]92) { $slashes++; continue }
    if ($character -eq '"') {
      Add-Backslashes -Builder $builder -Count ((2 * $slashes) + 1)
      [void]$builder.Append('"')
    } else {
      if ($slashes -gt 0) {
        Add-Backslashes -Builder $builder -Count $slashes
      }
      [void]$builder.Append($character)
    }
    $slashes = 0
  }
  if ($slashes -gt 0) {
    Add-Backslashes -Builder $builder -Count (2 * $slashes)
  }
  [void]$builder.Append('"')
  return $builder.ToString()
}

try {
  $request = Get-Content -LiteralPath $inputFile -Raw | ConvertFrom-Json
  $pathEntries = @($request.toolDirectories) + @((Join-Path $request.workspace 'node_modules\.bin'))
  $env:PATH = (($pathEntries | Where-Object { $_ }) -join ';') + ';' + $env:PATH

  $quotedArguments = @($request.args | ForEach-Object { Quote-WindowsArgument ([string]$_) })
  $process = New-Object System.Diagnostics.Process
  $process.StartInfo.FileName = [string]$request.executable
  $process.StartInfo.Arguments = [string]::Join(' ', [string[]]$quotedArguments)
  $process.StartInfo.WorkingDirectory = [string]$request.cwd
  $process.StartInfo.UseShellExecute = $false
  $process.StartInfo.CreateNoWindow = $true
  $process.StartInfo.RedirectStandardOutput = $true
  $process.StartInfo.RedirectStandardError = $true

  if (-not $process.Start()) { throw 'The requested process did not start.' }
  $stdoutTask = $process.StandardOutput.ReadToEndAsync()
  $stderrTask = $process.StandardError.ReadToEndAsync()
  $timeoutMs = [Math]::Max(1000, [int]$request.timeoutMs)
  if (-not $process.WaitForExit($timeoutMs)) {
    $result.timedOut = $true
    $taskkill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
    Start-Process -FilePath $taskkill -ArgumentList @('/PID', [string]$process.Id, '/T', '/F') -Wait -WindowStyle Hidden | Out-Null
    $process.WaitForExit()
  } else {
    $result.exitCode = $process.ExitCode
  }
  $stdout = $stdoutTask.GetAwaiter().GetResult()
  $stderr = $stderrTask.GetAwaiter().GetResult()
  [System.IO.File]::WriteAllText($stdoutFile, $stdout, (New-Object System.Text.UTF8Encoding($false)))
  [System.IO.File]::WriteAllText($stderrFile, $stderr, (New-Object System.Text.UTF8Encoding($false)))
  $process.Dispose()
} catch {
  $result.error = $_.Exception.Message
  try { [System.IO.File]::WriteAllText($stderrFile, $result.error, (New-Object System.Text.UTF8Encoding($false))) } catch { }
} finally {
  try {
    $json = ConvertTo-Json -InputObject $result -Compress
    [System.IO.File]::WriteAllText($resultFile, $json, (New-Object System.Text.UTF8Encoding($false)))
  } catch { }
  try { Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\shutdown.exe') -ArgumentList '/s /t 0 /f' -WindowStyle Hidden } catch { }
}
`;
}

function truncate(value) {
  const text = String(value ?? '');
  return { value: text.slice(0, OUTPUT_LIMIT), truncated: text.length > OUTPUT_LIMIT };
}

/** Read only regular, non-link guest outputs and cap bytes before allocating. */
async function readSandboxOutput(folder, name) {
  const path = join(folder, name);
  let info;
  try { info = await lstat(path); } catch { return { text: '', truncated: false, rejected: false }; }
  if (!info.isFile() || info.isSymbolicLink()) {
    return { text: '', truncated: false, rejected: true };
  }
  const length = Math.min(info.size, OUTPUT_MAX_BYTES);
  const file = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, 0);
    return {
      text: buffer.subarray(0, bytesRead).toString('utf8'),
      truncated: info.size > OUTPUT_MAX_BYTES,
      rejected: false,
    };
  } finally {
    await file.close();
  }
}

function taskkill(pid) {
  const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
    stdio: 'ignore', windowsHide: true,
  });
  killer.on('error', () => {});
}

/** A launch failure never triggers an unsandboxed retry. */
async function runWindowsSandboxLocked({
  command, args = [], commandPath, cwd, timeout = 30_000, signal,
  sandboxExecutable, spawnImpl = spawn,
} = {}) {
  if (process.platform !== 'win32') throw new Error('Windows Sandbox can only run on Windows.');
  if (!sandboxExecutable) throw new Error('WindowsSandbox.exe was not found.');
  if (signal?.aborted) {
    const error = new Error('The command was aborted before Windows Sandbox started.');
    error.name = 'AbortError';
    throw error;
  }

  const workspace = asWindowsPath(cwd);
  const workspaceStat = await stat(workspace);
  if (!workspaceStat.isDirectory()) throw new Error('Windows Sandbox workspace must be a directory.');
  const plan = buildWindowsSandboxPlan({ command, args, commandPath, cwd: workspace, workspace });

  const hostTemp = await mkdtemp(join(tmpdir(), 'sword-windows-sandbox-'));
  const inputFolder = join(hostTemp, 'input');
  const outputFolder = join(hostTemp, 'output');
  const configFile = join(hostTemp, 'command.wsb');
  try {
    await mkdir(inputFolder, { recursive: true });
    await mkdir(outputFolder, { recursive: true });
    const request = {
      executable: plan.executable, args: plan.args, cwd: plan.cwd,
      workspace: plan.workspace, toolDirectories: plan.toolDirectories,
      timeoutMs: Math.max(1000, Number(timeout) || 30_000),
    };
    await writeFile(join(inputFolder, 'request.json'), JSON.stringify(request), { encoding: 'utf8', flag: 'wx' });
    await writeFile(join(inputFolder, 'run.ps1'), buildWindowsSandboxGuestScript(), { encoding: 'utf8', flag: 'wx' });
    await writeFile(configFile, buildWindowsSandboxConfig({
      mappings: plan.mappings, inputFolder, outputFolder,
    }), { encoding: 'utf8', flag: 'wx' });

    const startedAt = Date.now();
    const launch = await new Promise((resolve, reject) => {
      let child;
      let timer;
      let settled = false;
      let timedOut = false;
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        if (error) reject(error);
        else resolve(result);
      };
      const stop = () => {
        if (child?.pid) taskkill(child.pid);
        else child?.kill();
      };
      try {
        child = spawnImpl(sandboxExecutable, [configFile], {
          cwd: hostTemp, shell: false, windowsHide: true, stdio: 'ignore',
        });
      } catch (error) {
        finish(error);
        return;
      }
      timer = setTimeout(() => { timedOut = true; stop(); },
        Math.max(1000, Number(timeout) || 30_000) + STARTUP_GRACE_MS);
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted) stop();
      child.once('error', error => finish(error));
      child.once('close', (exitCode, terminationSignal) =>
        finish(null, { exitCode, terminationSignal, timedOut }));
    });

    const [resultOutput, stdoutOutput, stderrOutput] = await Promise.all([
      readSandboxOutput(outputFolder, 'result.json'),
      readSandboxOutput(outputFolder, 'stdout.txt'),
      readSandboxOutput(outputFolder, 'stderr.txt'),
    ]);
    let guestResult = null;
    try { guestResult = resultOutput.text ? JSON.parse(resultOutput.text.replace(/^\uFEFF/, '')) : null; }
    catch { /* incomplete guest output */ }
    const stdout = truncate(stdoutOutput.text);
    const stderr = truncate(stderrOutput.text || guestResult?.error || '');
    stdout.truncated ||= stdoutOutput.truncated;
    stderr.truncated ||= stderrOutput.truncated;
    if (resultOutput.rejected || stdoutOutput.rejected || stderrOutput.rejected) {
      if (!stderr.value) stderr.value = 'Windows Sandbox returned a non-regular output file; host read was rejected.';
    }
    const timedOut = Boolean(launch.timedOut || guestResult?.timedOut);
    if (timedOut && !stderr.value) stderr.value = '[timeout ' + (Math.max(1000, Number(timeout) || 30_000) / 1000) + 's]';
    if (!guestResult && !timedOut && !signal?.aborted && !stderr.value) {
      stderr.value = 'Windows Sandbox closed without returning a command result (launcher exit ' +
        (launch.exitCode ?? 'unknown') + ').';
    }
    return {
      stdout: stdout.value,
      stderr: stderr.value,
      exitCode: timedOut || signal?.aborted ? null : guestResult?.exitCode ?? null,
      signal: launch.terminationSignal ?? null,
      timedOut,
      truncated: stdout.truncated || stderr.truncated,
      durationMs: Date.now() - startedAt,
      sandboxWorkspace: plan.workspace,
      aborted: Boolean(signal?.aborted),
    };
  } finally {
    await rm(hostTemp, { recursive: true, force: true }).catch(() => {});
  }
}

// Windows Sandbox currently supports one active instance per host. Serialize
// run_command launches inside this Node process instead of racing the VM service.
let sandboxQueue = Promise.resolve();
export async function runWindowsSandbox(options = {}) {
  const previous = sandboxQueue;
  let release;
  sandboxQueue = new Promise(resolve => { release = resolve; });
  await previous;
  try {
    return await runWindowsSandboxLocked(options);
  } finally {
    release();
  }
}
