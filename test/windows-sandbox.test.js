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

test('npm CLI JavaScript path is normalized to node.exe', () => {
  const npmCli = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js';
  const normalized = normalizeWindowsCommand({
    command: 'npm',
    args: ['--version'],
    commandPath: npmCli,
    nodeExecutable: node,
  });
  assert.equal(normalized.executable, node);
  assert.deepEqual(normalized.args, [npmCli, '--version']);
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
  assert.ok(config.includes('<Networking>Disable</Networking>'));
  assert.ok(config.includes('<ClipboardRedirection>Disable</ClipboardRedirection>'));
  assert.ok(config.includes('<PrinterRedirection>Disable</PrinterRedirection>'));
  assert.ok(config.includes('<AudioInput>Disable</AudioInput>'));
  assert.ok(config.includes('<VideoInput>Disable</VideoInput>'));
  assert.ok(config.includes('C:\\Project&amp;Workspace'));
  assert.ok(config.includes('<HostFolder>C:\\Program Files\\nodejs</HostFolder>\n      <SandboxFolder>C:\\SwordSandbox\\Tools\\tool-0</SandboxFolder>\n      <ReadOnly>true</ReadOnly>'));
  assert.ok(config.includes('<HostFolder>C:\\Temp\\input</HostFolder>\n      <SandboxFolder>C:\\SwordSandbox\\Control\\Input</SandboxFolder>\n      <ReadOnly>true</ReadOnly>'));
  assert.ok(config.includes('<HostFolder>C:\\Temp\\output</HostFolder>\n      <SandboxFolder>C:\\SwordSandbox\\Control\\Output</SandboxFolder>\n      <ReadOnly>false</ReadOnly>'));
});

test('guest script launches an executable with argument data, enforces timeout and avoids shell evaluation', () => {
  const script = buildWindowsSandboxGuestScript();
  assert.ok(script.includes('ConvertFrom-Json'));
  assert.ok(script.includes('Quote-WindowsArgument'));
  assert.ok(script.includes('Add-Backslashes'));
  assert.ok(script.includes("$Value -notmatch '[\\s\"]'"));
  assert.ok(script.includes('System.Diagnostics.Process'));
  assert.ok(script.includes('RedirectStandardOutput'));
  assert.ok(script.includes('RedirectStandardError'));
  assert.ok(script.includes('WaitForExit($timeoutMs)'));
  assert.ok(script.includes('taskkill.exe'));
  assert.ok(!script.includes('Invoke-Expression'));
  assert.ok(!script.includes('cmd.exe /c'));
});
