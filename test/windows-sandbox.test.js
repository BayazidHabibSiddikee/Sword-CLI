import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWindowsSandboxPlan,
  buildWindowsSandboxConfig,
  buildWindowsSandboxGuestScript,
  normalizeWindowsCommand,
} from '../cli/windowsSandbox.js';

const workspace = 'C:\\Users\\tester\\project';
const node = 'C:\\Program Files\\nodejs\\node.exe';

test('Windows Sandbox maps the project writable and tool binaries read-only', () => {
  const plan = buildWindowsSandboxPlan({
    command: 'node',
    args: ['scripts\\check.js', workspace + '\\src\\input.json'],
    commandPath: node,
    cwd: workspace,
  });

  assert.equal(plan.executable, 'C:\\SwordSandbox\\Tools\\tool-0\\node.exe');
  assert.equal(plan.cwd, 'C:\\SwordSandbox\\Workspace');
  assert.deepEqual(plan.args, ['scripts\\check.js', 'C:\\SwordSandbox\\Workspace\\src\\input.json']);
  assert.deepEqual(plan.toolDirectories, ['C:\\SwordSandbox\\Tools\\tool-0']);
  assert.equal(plan.mappings[0].role, 'workspace');
  assert.equal(plan.mappings[0].readOnly, false);
  assert.equal(plan.mappings[1].role, 'tool');
  assert.equal(plan.mappings[1].readOnly, true);
});

test('commands already inside the project use the workspace mapping', () => {
  const commandPath = workspace + '\\tools\\local.exe';
  const plan = buildWindowsSandboxPlan({
    command: commandPath,
    args: [],
    commandPath,
    cwd: workspace,
  });
  assert.equal(plan.executable, 'C:\\SwordSandbox\\Workspace\\tools\\local.exe');
  assert.equal(plan.mappings.length, 1, 'no extra host folder is exposed');
  assert.deepEqual(plan.toolDirectories, []);
});

test('Windows system executables resolve to the guest system image', () => {
  const plan = buildWindowsSandboxPlan({
    command: 'whoami',
    args: [],
    commandPath: 'C:\\Windows\\System32\\whoami.exe',
    cwd: workspace,
  });
  assert.equal(plan.executable, 'C:\\Windows\\System32\\whoami.exe');
  assert.equal(plan.mappings.length, 1);
});

test('npm.cmd is normalized to node.exe plus the npm CLI JavaScript entry point', () => {
  const normalized = normalizeWindowsCommand({
    command: 'npm',
    args: ['test', '--', '--runInBand'],
    commandPath: 'C:\\Program Files\\nodejs\\npm.cmd',
    nodeExecutable: node,
    exists: path => path.toLowerCase().endsWith('\\node_modules\\npm\\bin\\npm-cli.js'),
  });
  assert.equal(normalized.executable, node);
  assert.deepEqual(normalized.args, [
    'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js',
    'test', '--', '--runInBand',
  ]);
});

test('Windows Sandbox config disables network and host peripheral redirection', () => {
  const config = buildWindowsSandboxConfig({
    mappings: [
      { hostFolder: 'C:\\Project&Workspace', sandboxFolder: 'C:\\SwordSandbox\\Workspace', readOnly: false },
      { hostFolder: 'C:\\Program Files\\nodejs', sandboxFolder: 'C:\\SwordSandbox\\Tools\\tool-0', readOnly: true },
    ],
    inputFolder: 'C:\\Temp\\input',
    outputFolder: 'C:\\Temp\\output',
  });
  assert.match(config, /<Networking>Disable<\\/Networking>/);
  assert.match(config, /<ClipboardRedirection>Disable<\\/ClipboardRedirection>/);
  assert.match(config, /<PrinterRedirection>Disable<\\/PrinterRedirection>/);
  assert.match(config, /<AudioInput>Disable<\\/AudioInput>/);
  assert.match(config, /<VideoInput>Disable<\\/VideoInput>/);
  assert.match(config, /C:\\Project&amp;Workspace/);
  assert.match(config, /<HostFolder>C:\\Program Files\\nodejs<\\/HostFolder>\\s*<SandboxFolder>C:\\SwordSandbox\\Tools\\tool-0<\\/SandboxFolder>\\s*<ReadOnly>true<\\/ReadOnly>/);
  assert.match(config, /<HostFolder>C:\\Temp\\input<\\/HostFolder>\\s*<SandboxFolder>C:\\SwordSandbox\\Control\\Input<\\/SandboxFolder>\\s*<ReadOnly>true<\\/ReadOnly>/);
  assert.match(config, /<HostFolder>C:\\Temp\\output<\\/HostFolder>\\s*<SandboxFolder>C:\\SwordSandbox\\Control\\Output<\\/SandboxFolder>\\s*<ReadOnly>false<\\/ReadOnly>/);
});

test('guest script launches an executable with argument data, not a shell command string', () => {
  const script = buildWindowsSandboxGuestScript();
  assert.match(script, /ConvertFrom-Json/);
  assert.match(script, /Quote-WindowsArgument/);
  assert.match(script, /System\\.Diagnostics\\.Process/);
  assert.match(script, /RedirectStandardOutput/);
  assert.match(script, /RedirectStandardError/);
  assert.doesNotMatch(script, /Invoke-Expression|cmd\\.exe\\s+\\/c/i);
});
