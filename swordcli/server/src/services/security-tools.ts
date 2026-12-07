import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb } from '../db/index.js';

const SCAN_TIMEOUT_MS = 180_000;
const VERSION_TIMEOUT_MS = 5_000;
const MAX_OUTPUT_BYTES = 2_000_000;
const SANDBOX_DIR = '/workspace';

export type SecurityScanner = 'semgrep' | 'gitleaks' | 'trivy';

interface ToolDefinition {
  name: string;
  binary: string;
  image?: string;
  dockerEntrypoint?: string;
  versionArgs: string[];
  purpose: string;
  execution: 'local-static' | 'disabled';
  policy: string;
}

export interface SecurityToolCapability {
  name: string;
  purpose: string;
  detected: boolean;
  version: string | null;
  executionAllowed: boolean;
  policy: string;
  reason: string | null;
}

export interface SecurityFinding {
  tool: SecurityScanner;
  ruleId: string;
  severity: string;
  title: string;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  evidence: string;
}

export interface SecurityScanResult {
  id: string;
  tool: SecurityScanner;
  workdir: string;
  status: 'succeeded' | 'failed';
  findings: SecurityFinding[];
  error: string | null;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
}

interface ProcessResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
  outputLimitReached: boolean;
}

const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'semgrep',
    binary: 'semgrep',
    image: 'semgrep/semgrep@sha256:04b2b602cba39cfa1fefc2b860cab08cbed0037ac665cbdeaad4b2da9e0c1368',
    dockerEntrypoint: 'semgrep',
    versionArgs: ['--version'],
    purpose: 'Static analysis with project-local rules',
    execution: 'local-static',
    policy: 'Runs in bubblewrap or a no-network Docker container with read-only workspace access; local rules only.',
  },
  {
    name: 'gitleaks',
    binary: 'gitleaks',
    image: 'ghcr.io/gitleaks/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f',
    dockerEntrypoint: 'gitleaks',
    versionArgs: ['version'],
    purpose: 'Secret detection in current workspace files',
    execution: 'local-static',
    policy: 'Runs in bubblewrap or a no-network Docker container; detected secret values are redacted before storage.',
  },
  {
    name: 'trivy',
    binary: 'trivy',
    image: 'aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36',
    dockerEntrypoint: 'trivy',
    versionArgs: ['--version'],
    purpose: 'Offline dependency vulnerability scan',
    execution: 'local-static',
    policy: 'Offline dependency scan in bubblewrap or Docker; cached database required and mounted read-only.',
  },
  {
    name: 'nmap',
    binary: 'nmap',
    versionArgs: ['--version'],
    purpose: 'Network and port scanner',
    execution: 'disabled',
    policy: 'Detection only. Target scanning is not exposed by the Security Lab.',
  },
  {
    name: 'tshark',
    binary: 'tshark',
    versionArgs: ['--version'],
    purpose: 'Packet capture analysis',
    execution: 'disabled',
    policy: 'Detection only. Packet capture and traffic collection are not exposed by the Security Lab.',
  },
];

const activeScans = new Set<string>();

export function isSecurityScanActive(): boolean {
  return activeScans.size > 0;
}

function findExecutable(command: string): string | null {
  const extensions = process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';')
    : [''];
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!directory) continue;
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return fs.realpathSync(candidate);
      } catch {
        continue;
      }
    }
  }
  return null;
}

function isVisibleInSandbox(executable: string): boolean {
  return ['/usr', '/bin', '/sbin', '/lib', '/lib64'].some((root) => {
    const relative = path.relative(root, executable);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
  });
}

function sandboxArgs(
  executable: string,
  args: string[],
  workdir?: string,
  outputDir?: string,
  trivyCacheDir?: string,
): string[] {
  const result = [
    '--unshare-all',
    '--die-with-parent',
    '--ro-bind-try', '/usr', '/usr',
    '--ro-bind-try', '/bin', '/bin',
    '--ro-bind-try', '/sbin', '/sbin',
    '--ro-bind-try', '/lib', '/lib',
    '--ro-bind-try', '/lib64', '/lib64',
    '--dir', '/etc',
    '--dev', '/dev',
    '--proc', '/proc',
    '--tmpfs', '/tmp',
    '--dir', '/tmp/scan-output',
    '--dir', '/trivy-cache',
    '--dir', SANDBOX_DIR,
    '--setenv', 'HOME', '/tmp',
    '--setenv', 'TMPDIR', '/tmp',
    '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    '--setenv', 'LANG', 'C.UTF-8',
    '--setenv', 'SEMGREP_SEND_METRICS', 'off',
    '--setenv', 'TRIVY_CACHE_DIR', '/trivy-cache',
  ];
  if (workdir) result.push('--ro-bind', workdir, SANDBOX_DIR);
  if (outputDir) result.push('--bind', outputDir, '/tmp/scan-output');
  if (trivyCacheDir) result.push('--ro-bind', trivyCacheDir, '/trivy-cache');
  result.push('--chdir', SANDBOX_DIR, '--', executable, ...args);
  return result;
}

function runProcess(
  command: string,
  args: string[],
  timeoutMs: number,
  cwd = '/',
  reportFile?: string,
  dockerCidFile?: string,
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let totalBytes = 0;
    let timedOut = false;
    let outputLimitReached = false;
    let containerStopRequested = false;
    const child = spawn(command, args, {
      cwd,
      env: { PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const terminate = () => {
      if (dockerCidFile && !containerStopRequested) {
        containerStopRequested = true;
        stopDockerContainer(command, dockerCidFile);
      }
      child.kill('SIGKILL');
    };
    const timeout = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    timeout.unref();
    const reportMonitor = reportFile
      ? setInterval(() => {
          try {
            if (fs.statSync(reportFile).size > MAX_OUTPUT_BYTES) {
              outputLimitReached = true;
              terminate();
            }
          } catch (error) {
            if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return;
            outputLimitReached = true;
            terminate();
          }
        }, 100)
      : null;

    const collect = (target: 'stdout' | 'stderr') => (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_OUTPUT_BYTES) {
        outputLimitReached = true;
        terminate();
        return;
      }
      if (target === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', collect('stdout'));
    child.stderr.on('data', collect('stderr'));
    child.once('error', (error) => {
      clearTimeout(timeout);
      if (reportMonitor) clearInterval(reportMonitor);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (reportMonitor) clearInterval(reportMonitor);
      resolve({ stdout, stderr, code, timedOut, outputLimitReached });
    });
  });
}

function stopDockerContainer(docker: string, cidFile: string): void {
  try {
    const containerId = fs.readFileSync(cidFile, 'utf8').trim();
    if (!/^[a-f0-9]{64}$/i.test(containerId)) return;
    const result = spawnSync(docker, ['--context', 'default', 'kill', containerId], {
      timeout: 5000,
      env: { PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' },
      stdio: 'ignore',
    });
    if (result.error || result.status !== 0) {
      console.error('[security] failed to stop timed-out scanner container:', result.error?.message ?? result.status);
    }
  } catch (error) {
    console.error('[security] failed to read timed-out scanner container ID:', error);
  }
}

function dockerMount(pathname: string, target: string, readonly: boolean): string[] {
  if (!path.isAbsolute(pathname) || /[,\r\n]/.test(pathname)) {
    throw new Error('Docker scanner mount path is invalid');
  }
  return [
    '--mount',
    `type=bind,source=${pathname},target=${target}${readonly ? ',readonly' : ''}`,
  ];
}

export function buildDockerRunArgs(
  image: string,
  args: string[],
  entrypoint: string,
  options: {
    workspace?: string;
    outputDir?: string;
    trivyCacheDir?: string;
    cidFile: string;
  },
): string[] {
  if (!/^[a-z0-9][a-z0-9./:_-]*(?:@sha256:[a-f0-9]{64})?$/i.test(image)) {
    throw new Error('Docker scanner image is invalid');
  }
  if (!/^[a-z0-9._/-]+$/i.test(entrypoint)) throw new Error('Docker scanner entrypoint is invalid');
  const uid = process.getuid?.() ?? 1000;
  const gid = process.getgid?.() ?? 1000;
  const result = [
    '--context', 'default',
    'run', '--rm', '--pull=never',
    '--network', 'none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=64',
    '--memory=1g',
    '--cpus=1',
    '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m',
    '--user', `${uid}:${gid}`,
    '--env', 'HOME=/tmp',
    '--env', 'TMPDIR=/tmp',
    '--env', 'SEMGREP_SEND_METRICS=off',
    '--env', 'SEMGREP_ENABLE_VERSION_CHECK=0',
    '--cidfile', options.cidFile,
    '--entrypoint', entrypoint,
  ];
  if (options.workspace) {
    result.push(...dockerMount(options.workspace, SANDBOX_DIR, true), '--workdir', SANDBOX_DIR);
  }
  if (options.outputDir) {
    result.push(...dockerMount(options.outputDir, '/tmp/scan-output', false));
  }
  if (options.trivyCacheDir) {
    result.push(...dockerMount(options.trivyCacheDir, '/trivy-cache', true));
    result.push('--env', 'TRIVY_CACHE_DIR=/trivy-cache');
  }
  result.push(image, ...args);
  return result;
}

async function localDockerAvailable(): Promise<boolean> {
  const docker = findExecutable('docker');
  if (!docker) return false;
  try {
    const context = await runProcess(docker, [
      '--context', 'default', 'context', 'inspect', 'default',
      '--format', '{{(index .Endpoints "docker").Host}}',
    ], VERSION_TIMEOUT_MS);
    if (context.code !== 0 || !context.stdout.trim().startsWith('unix://')) return false;
    const info = await runProcess(docker, [
      '--context', 'default', 'info', '--format', '{{.ServerVersion}}',
    ], VERSION_TIMEOUT_MS);
    return info.code === 0 && Boolean(info.stdout.trim());
  } catch {
    return false;
  }
}

async function dockerImageAvailable(image: string): Promise<boolean> {
  const docker = findExecutable('docker');
  if (!docker) return false;
  try {
    const result = await runProcess(docker, ['--context', 'default', 'image', 'inspect', image], VERSION_TIMEOUT_MS);
    return result.code === 0;
  } catch {
    return false;
  }
}

async function runDockerIsolated(
  image: string,
  entrypoint: string,
  args: string[],
  timeoutMs: number,
  workdir?: string,
  outputDir?: string,
  trivyCacheDir?: string,
): Promise<ProcessResult> {
  const docker = findExecutable('docker');
  if (!docker) throw new Error('Docker scanner execution requires the Docker CLI; no fallback is permitted');
  const cidDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swordcli-scan-container-'));
  fs.chmodSync(cidDir, 0o700);
  const cidFile = path.join(cidDir, 'container.cid');
  try {
    return await runProcess(
      docker,
      buildDockerRunArgs(image, args, entrypoint, { workspace: workdir, outputDir, trivyCacheDir, cidFile }),
      timeoutMs,
      '/',
      outputDir ? path.join(outputDir, 'report.json') : undefined,
      cidFile,
    );
  } finally {
    try {
      fs.rmSync(cidDir, { recursive: true, force: true });
    } catch (error) {
      console.error('[security] failed to remove Docker scan metadata directory:', error);
    }
  }
}

async function runIsolated(
  executable: string,
  args: string[],
  timeoutMs: number,
  workdir?: string,
  outputDir?: string,
  trivyCacheDir?: string,
): Promise<ProcessResult> {
  const bwrap = findExecutable('bwrap');
  if (process.platform !== 'linux' || !bwrap) {
    throw new Error('Isolated scanner execution requires Linux and bubblewrap (bwrap); no fallback is permitted');
  }
  if (!isVisibleInSandbox(executable)) {
    throw new Error('The scanner executable is outside the sandboxed system paths; execution is disabled');
  }
  return runProcess(
    bwrap,
    sandboxArgs(executable, args, workdir, outputDir, trivyCacheDir),
    timeoutMs,
    '/',
    outputDir ? path.join(outputDir, 'report.json') : undefined,
  );
}

async function sandboxAvailable(): Promise<boolean> {
  const bwrap = findExecutable('bwrap');
  const trueCommand = findExecutable('true');
  if (process.platform !== 'linux' || !bwrap || !trueCommand || !isVisibleInSandbox(trueCommand)) return false;
  try {
    const probe = await runIsolated(trueCommand, [], VERSION_TIMEOUT_MS);
    return probe.code === 0 && !probe.timedOut;
  } catch {
    return false;
  }
}

export async function listSecurityToolCapabilities(): Promise<SecurityToolCapability[]> {
  const bubblewrapAvailable = await sandboxAvailable();
  const dockerAvailable = await localDockerAvailable();
  const capabilities: SecurityToolCapability[] = [];

  for (const definition of TOOL_DEFINITIONS) {
    const executable = findExecutable(definition.binary);
    const dockerImagePresent = definition.image && dockerAvailable
      ? await dockerImageAvailable(definition.image)
      : false;
    const backend = definition.execution !== 'local-static'
      ? null
      : bubblewrapAvailable && executable && isVisibleInSandbox(executable)
        ? 'bubblewrap'
        : dockerImagePresent
          ? 'docker'
          : null;
    let version: string | null = null;
    let reason: string | null = null;
    let executionAllowed = backend !== null;

    if (backend) {
      try {
        const probe = backend === 'bubblewrap'
          ? await runIsolated(executable!, definition.versionArgs, VERSION_TIMEOUT_MS)
          : await runDockerIsolated(definition.image!, definition.dockerEntrypoint!, definition.versionArgs, VERSION_TIMEOUT_MS);
        if (probe.code === 0 && !probe.timedOut) {
          version = (probe.stdout || probe.stderr).trim().split('\n')[0]?.slice(0, 160) || null;
        } else {
          executionAllowed = false;
          reason = probe.timedOut ? 'Version check timed out' : 'Version check failed';
        }
      } catch (error) {
        executionAllowed = false;
        reason = error instanceof Error ? error.message : String(error);
      }
    } else if (definition.execution === 'local-static') {
      reason = executable || dockerAvailable
        ? 'No scanner image or working isolated execution backend is available'
        : 'Scanner binary and Docker CLI are not installed';
    }

    if (definition.execution === 'disabled') {
      executionAllowed = false;
      reason = executable || dockerImagePresent
        ? 'Detected, but execution is disabled by the Security Lab policy'
        : 'Not installed';
    }

    if (definition.name === 'trivy' && executionAllowed && !findTrivyCache()) {
      executionAllowed = false;
      reason = 'No cached vulnerability database; offline scans will not download one';
    }

    capabilities.push({
      name: definition.name,
      purpose: definition.purpose,
      detected: Boolean(executable || dockerImagePresent),
      version,
      executionAllowed,
      policy: definition.policy,
      reason,
    });
  }
  return capabilities;
}

function relativeEvidencePath(rawPath: unknown): string {
  if (typeof rawPath !== 'string' || rawPath.length === 0) return '(workspace)';
  const resolved = path.posix.resolve(SANDBOX_DIR, rawPath);
  const relative = path.posix.relative(SANDBOX_DIR, resolved);
  if (!relative || relative === '.') return '(workspace)';
  if (relative === '..' || relative.startsWith('../') || path.posix.isAbsolute(relative)) return '(outside workspace)';
  return relative;
}

function safeText(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240);
}

function safeLine(value: unknown): number | null {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function safeSeverity(value: unknown): string {
  const severity = String(value ?? 'unknown').toLowerCase();
  return ['critical', 'high', 'medium', 'low', 'info', 'unknown'].includes(severity) ? severity : 'unknown';
}

function makeFinding(
  tool: SecurityScanner,
  ruleId: unknown,
  severity: unknown,
  title: unknown,
  filePath: unknown,
  lineStart: unknown,
  lineEnd: unknown,
): SecurityFinding {
  const relativePath = relativeEvidencePath(filePath);
  const start = safeLine(lineStart);
  const end = safeLine(lineEnd);
  const location = `${relativePath}${start ? `:${start}${end && end !== start ? `-${end}` : ''}` : ''}`;
  const safeRule = safeText(ruleId, tool);
  return {
    tool,
    ruleId: safeRule,
    severity: safeSeverity(severity),
    title: safeText(title, safeRule),
    filePath: relativePath,
    lineStart: start,
    lineEnd: end,
    evidence: `Finding location: ${location}; source content and secret values are not stored.`,
  };
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function normalizeScannerReport(tool: SecurityScanner, report: unknown): SecurityFinding[] {
  const findings: SecurityFinding[] = [];

  if (tool === 'semgrep') {
    const root = record(report);
    if (!Array.isArray(root.results)) throw new Error('Semgrep JSON report has no results array');
    const results = root.results;
    for (const value of results) {
      const item = record(value);
      const start = record(item.start);
      const end = record(item.end);
      const extra = record(item.extra);
      findings.push(makeFinding(
        tool,
        item.check_id,
        extra.severity,
        item.check_id,
        item.path,
        start.line,
        end.line,
      ));
    }
  } else if (tool === 'gitleaks') {
    if (!Array.isArray(report)) throw new Error('Gitleaks JSON report is not an array');
    const results = report;
    for (const value of results) {
      const item = record(value);
      findings.push(makeFinding(
        tool,
        item.RuleID,
        'high',
        `Potential secret: ${safeText(item.RuleID, 'secret detector')}`,
        item.File,
        item.StartLine,
        item.EndLine,
      ));
    }
  } else {
    const root = record(report);
    if (!Object.hasOwn(root, 'Results') || (root.Results !== null && !Array.isArray(root.Results))) {
      throw new Error('Trivy JSON report has no results array');
    }
    const results = Array.isArray(root.Results) ? root.Results : [];
    for (const value of results) {
      const result = record(value);
      const target = result.Target;
      for (const [field, type] of [
        ['Vulnerabilities', 'vulnerability'],
        ['Misconfigurations', 'misconfiguration'],
        ['Secrets', 'secret'],
      ] as const) {
        const items = Array.isArray(result[field]) ? result[field] as unknown[] : [];
        for (const value of items) {
          const item = record(value);
          const metadata = record(item.CauseMetadata);
          const start = record(metadata.StartLine);
          const end = record(metadata.EndLine);
          const ruleId = item.VulnerabilityID ?? item.ID ?? item.RuleID ?? type;
          const detail = type === 'vulnerability' && item.PkgName
            ? `${String(item.PkgName).slice(0, 100)}${item.InstalledVersion ? ` ${String(item.InstalledVersion).slice(0, 80)}` : ''}`
            : ruleId;
          findings.push(makeFinding(
            tool,
            ruleId,
            item.Severity,
            `${type}: ${safeText(detail, type)}`,
            target,
            item.StartLine ?? start.Start,
            item.EndLine ?? end.End,
          ));
        }
      }
    }
  }
  return findings;
}

function findSemgrepConfig(workdir: string): string | null {
  const candidates = [
    '.semgrep.yml',
    '.semgrep.yaml',
    'semgrep.yml',
    'semgrep.yaml',
    '.semgrep/rules.yml',
    '.semgrep/rules.yaml',
  ];
  for (const candidate of candidates) {
    const absolute = path.join(workdir, candidate);
    try {
      if (fs.lstatSync(absolute).isFile()) return path.posix.join(SANDBOX_DIR, candidate);
    } catch {
      continue;
    }
  }
  return null;
}

function scanArgs(tool: SecurityScanner, workdir: string): string[] {
  if (tool === 'semgrep') {
    const config = findSemgrepConfig(workdir);
    if (!config) throw new Error('Semgrep requires a local .semgrep.yml or semgrep.yml rules file; remote rules are not fetched');
    return ['scan', '--config', config, '--json', '--metrics=off', '--disable-version-check', SANDBOX_DIR];
  }
  if (tool === 'gitleaks') {
    return [
      'detect', '--no-git', '--source', SANDBOX_DIR, '--redact',
      '--report-format', 'json', '--report-path', '/tmp/scan-output/report.json',
      '--no-banner', '--exit-code', '0',
    ];
  }
  return [
    'fs', '--offline-scan', '--skip-db-update', '--skip-java-db-update',
    '--skip-check-update', '--scanners', 'vuln',
    '--format', 'json', '--output', '/tmp/scan-output/report.json', '--exit-code', '0',
    '--no-progress', SANDBOX_DIR,
  ];
}

function findTrivyCache(): string | undefined {
  const candidate = path.join(os.homedir(), '.cache', 'trivy');
  try {
    const cacheDir = fs.realpathSync(candidate);
    if (
      !fs.statSync(cacheDir).isDirectory() ||
      !fs.statSync(path.join(cacheDir, 'db', 'trivy.db')).isFile() ||
      !fs.statSync(path.join(cacheDir, 'db', 'metadata.json')).isFile()
    ) return undefined;
    return cacheDir;
  } catch {
    return undefined;
  }
}

function updateScanFailure(id: string, error: string, startedMs: number): SecurityScanResult {
  const finishedAt = new Date().toISOString();
  const durationMs = Math.max(0, Date.now() - startedMs);
  getDb().prepare(`
    UPDATE security_scans SET status = 'failed', error = ?, finished_at = ?, duration_ms = ?
    WHERE id = ?
  `).run(error.slice(0, 500), finishedAt, durationMs, id);
  const scan = getDb().prepare('SELECT * FROM security_scans WHERE id = ?').get(id) as Record<string, unknown>;
  return {
    id,
    tool: scan.tool as SecurityScanner,
    workdir: String(scan.workdir),
    status: 'failed',
    findings: [],
    error: String(scan.error),
    startedAt: String(scan.started_at),
    finishedAt,
    durationMs,
  };
}

export function recoverInterruptedSecurityScans(): void {
  const now = new Date().toISOString();
  getDb().prepare(`
    UPDATE security_scans SET status = 'failed',
      error = 'Server restarted before the local scan completed',
      finished_at = ?, duration_ms = MAX(0, (julianday(?) - julianday(started_at)) * 86400000)
    WHERE status = 'running'
  `).run(now, now);
}

export async function executeLocalSecurityScan(input: {
  id: string;
  tool: SecurityScanner;
  workdir: string;
}): Promise<SecurityScanResult> {
  const { id, tool } = input;
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  if (activeScans.size > 0) throw new Error('Another local security scan is already running');
  activeScans.add(id);

  try {
    const canonicalWorkdir = fs.realpathSync(input.workdir);
    if (!fs.statSync(canonicalWorkdir).isDirectory()) throw new Error('Selected scan path is not a directory');
    const definition = TOOL_DEFINITIONS.find((item) => item.name === tool);
    if (!definition || definition.execution !== 'local-static') {
      throw new Error('This tool is not enabled for local static scanning');
    }
    if (tool === 'trivy' && !findTrivyCache()) {
      throw new Error('Trivy offline scanning requires a cached vulnerability database; network updates are disabled');
    }
    const executable = findExecutable(definition.binary);
    const bubblewrapAvailable = await sandboxAvailable();
    const dockerAvailable = await localDockerAvailable();
    const dockerImagePresent = definition.image && dockerAvailable
      ? await dockerImageAvailable(definition.image)
      : false;
    const backend = bubblewrapAvailable && executable && isVisibleInSandbox(executable)
      ? 'bubblewrap'
      : dockerImagePresent
        ? 'docker'
        : null;
    if (!backend) {
      throw new Error(`${definition.name} requires a working bubblewrap sandbox or a preloaded isolated Docker scanner image`);
    }
    const reportDir = tool === 'semgrep'
      ? null
      : fs.mkdtempSync(path.join(os.tmpdir(), 'swordcli-security-report-'));
    if (reportDir) fs.chmodSync(reportDir, 0o700);
    try {
      const scanArguments = scanArgs(tool, canonicalWorkdir);
      const trivyCacheDir = tool === 'trivy' ? findTrivyCache() : undefined;
      const result = backend === 'bubblewrap'
        ? await runIsolated(
          executable!,
          scanArguments,
          SCAN_TIMEOUT_MS,
          canonicalWorkdir,
          reportDir ?? undefined,
          trivyCacheDir,
        )
        : await runDockerIsolated(
          definition.image!,
          definition.dockerEntrypoint!,
          scanArguments,
          SCAN_TIMEOUT_MS,
          canonicalWorkdir,
          reportDir ?? undefined,
          trivyCacheDir,
        );
      if (result.timedOut) return updateScanFailure(id, 'Scanner exceeded the 180-second execution limit', startedMs);
      if (result.outputLimitReached) return updateScanFailure(id, 'Scanner output exceeded the 2 MB limit', startedMs);
      if (result.code !== 0) return updateScanFailure(id, `Scanner exited with status ${result.code ?? 'unknown'}`, startedMs);

      let parsedReport: unknown;
      try {
        const reportText = reportDir
          ? fs.readFileSync(path.join(reportDir, 'report.json'), 'utf8')
          : result.stdout;
        if (Buffer.byteLength(reportText, 'utf8') > MAX_OUTPUT_BYTES) {
          return updateScanFailure(id, 'Scanner report exceeded the 2 MB limit', startedMs);
        }
        parsedReport = JSON.parse(reportText);
      } catch {
        return updateScanFailure(id, 'Scanner returned invalid or missing JSON; raw output was discarded', startedMs);
      }
      const findings = normalizeScannerReport(tool, parsedReport);
      const finishedAt = new Date().toISOString();
      const durationMs = Math.max(0, Date.parse(finishedAt) - startedMs);
      const db = getDb();
      db.transaction(() => {
        const insert = db.prepare(`
          INSERT INTO security_findings
            (scan_id, tool, rule_id, severity, title, file_path, line_start, line_end, evidence)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const finding of findings) {
          insert.run(
            id, finding.tool, finding.ruleId, finding.severity, finding.title,
            finding.filePath, finding.lineStart, finding.lineEnd, finding.evidence,
          );
        }
        db.prepare(`
          UPDATE security_scans SET status = 'succeeded', findings_count = ?,
            finished_at = ?, duration_ms = ?, error = NULL
          WHERE id = ?
        `).run(findings.length, finishedAt, durationMs, id);
      }).immediate();

      return {
        id,
        tool,
        workdir: canonicalWorkdir,
        status: 'succeeded',
        findings,
        error: null,
        startedAt,
        finishedAt,
        durationMs,
      };
    } finally {
      if (reportDir) {
        try {
          fs.rmSync(reportDir, { recursive: true, force: true });
        } catch (error) {
          console.error('[security] failed to remove temporary report directory:', error);
        }
      }
    }
  } catch (error) {
    return updateScanFailure(
      id,
      error instanceof Error ? error.message : 'Local scanner failed',
      startedMs,
    );
  } finally {
    activeScans.delete(id);
  }
}

export function securitySandboxDescription(): string {
  return 'Scanner isolation requires working bubblewrap or a local Docker daemon with a preloaded scanner image; scans have no network, read-only workspace access, resource limits, and no host credentials. Missing isolation fails closed.';
}
