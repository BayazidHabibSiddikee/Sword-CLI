/**
 * Local, read-only source-code security checks.
 *
 * This is a lightweight heuristic scanner, not a substitute for Semgrep,
 * CodeQL, dependency auditing, or manual review. It performs no network I/O,
 * does not execute project code, and redacts detected secret values.
 */
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';

const SOURCE_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cs', '.go', '.h', '.hpp', '.java', '.js', '.jsx',
  '.mjs', '.cjs', '.kt', '.php', '.py', '.rb', '.rs', '.sh', '.bash',
  '.swift', '.ts', '.tsx', '.json', '.yaml', '.yml', '.toml', '.ini', '.pem', '.key',
  '.conf', '.properties', '.xml', '.tf'
]);
const SPECIAL_FILES = new Set(['Dockerfile', 'Makefile', '.env', '.env.local']);
const SKIP_DIRS = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'vendor', 'dist', 'build',
  'coverage', '.next', '.venv', 'venv', '__pycache__', '.sword'
]);

const RULES = [
  {
    id: 'SWORD001', title: 'Possible hardcoded credential', severity: 'high',
    category: 'secrets', confidence: 'medium',
    regex: /(?:api[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|password|passwd|secret)\s*[:=]\s*(?:(['"])([^'"\n]{12,})\1|([A-Za-z0-9_\-\/+=]{16,}))/i,
    remediation: 'Move the credential to a secret manager or environment variable, rotate it if real, and remove it from repository history.'
  },
  {
    id: 'SWORD002', title: 'Private key material in source', severity: 'critical',
    category: 'secrets', confidence: 'high',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    remediation: 'Remove the private key, revoke or rotate the associated credential, and purge exposed history where appropriate.'
  },
  {
    id: 'SWORD003', title: 'Dynamic code evaluation', severity: 'high',
    category: 'code-quality', confidence: 'medium',
    regex: /\beval\s*\(|\bnew\s+Function\s*\(/,
    remediation: 'Avoid evaluating dynamically constructed code. Use explicit parsers, allowlisted operations, or safe interpreters.'
  },
  {
    id: 'SWORD004', title: 'TLS certificate verification disabled', severity: 'high',
    category: 'transport-security', confidence: 'high',
    regex: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/,
    remediation: 'Restore certificate verification and configure a trusted CA instead of disabling TLS validation.'
  },
  {
    id: 'SWORD005', title: 'Subprocess invoked with shell=True', severity: 'high',
    category: 'command-execution', confidence: 'high',
    regex: /subprocess\.(?:run|Popen|call|check_call|check_output)\s*\([^\n]*shell\s*=\s*True/,
    remediation: 'Pass an argument array with shell disabled. Validate arguments and avoid concatenating untrusted input.'
  },
  {
    id: 'SWORD006', title: 'Potentially unsafe shell command construction', severity: 'medium',
    category: 'command-execution', confidence: 'low',
    regex: /\b(?:exec|execSync)\s*\(\s*(?:\x60[^\x60]*\$\{|[^,)]*\+\s*[a-z_$])/,
    remediation: 'Avoid building shell commands from variable input. Prefer spawn/execFile with a fixed executable and argument array.'
  },
  {
    id: 'SWORD007', title: 'Weak cryptographic hash', severity: 'medium',
    category: 'cryptography', confidence: 'medium',
    regex: /\b(?:md5|sha1)\s*\(/i,
    remediation: 'Use SHA-256 or a modern password-hashing scheme such as Argon2id or scrypt, depending on the purpose.'
  },
  {
    id: 'SWORD008', title: 'Potentially unsafe YAML deserialization', severity: 'medium',
    category: 'deserialization', confidence: 'medium',
    regex: /yaml\.(?:load|unsafeLoad)\s*\(/i,
    remediation: 'Use a safe YAML parser/schema and avoid constructing arbitrary language objects from untrusted YAML.'
  },
  {
    id: 'SWORD009', title: 'Unsafe C string function', severity: 'high',
    category: 'memory-safety', confidence: 'medium',
    regex: /\b(?:gets|strcpy|strcat|sprintf)\s*\(/,
    remediation: 'Use bounded alternatives and validate input lengths. Prefer safer APIs and compiler/runtime hardening.'
  },
  {
    id: 'SWORD010', title: 'Debug mode enabled in application configuration', severity: 'low',
    category: 'configuration', confidence: 'low',
    regex: /(?:DEBUG|debug)\s*[:=]\s*(?:true|1|['"]true['"])/,
    remediation: 'Ensure debug mode is disabled in production configuration and enabled only in local development.'
  }
];

const PLACEHOLDER_SECRET = /^(?:your[_ -]?.*|changeme|change[_ -]?me|example|dummy|test|placeholder|xxx+|<.*>)$/i;

function safeEvidence(line, rule) {
  let output = line.trim().slice(0, 240);
  if (rule.id === 'SWORD001') {
    output = output.replace(new RegExp(rule.regex.source, 'gi'), match => {
      const key = match.split(/[:=]/, 1)[0].trim();
      return key + '=[REDACTED]';
    });
  }
  if (rule.id === 'SWORD002') output = '[private key marker redacted]';
  return output;
}

function isCandidate(path) {
  const name = path.split(/[\\/]/).at(-1);
  return SPECIAL_FILES.has(name) || SOURCE_EXTENSIONS.has(extname(name).toLowerCase());
}

function ignoredPath(path) {
  return path.split(/[\\/]/).some(part => SKIP_DIRS.has(part)) ||
    /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|uv\.lock)$/.test(path);
}

export async function scanCodebase(rootPath, {
  maxFiles = 4000,
  maxFileBytes = 1024 * 1024
} = {}) {
  const root = await realpath(resolve(rootPath));
  const findings = [];
  const skipped = { ignored: 0, oversized: 0, binary: 0, unreadable: 0, symlink: 0, limit: 0 };
  let scannedFiles = 0;
  let visitedFiles = 0;

  async function walk(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      skipped.unreadable++;
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (scannedFiles >= maxFiles) { skipped.limit++; return; }
      const absolute = join(directory, entry.name);
      const rel = relative(root, absolute).split('\\').join('/');
      if (ignoredPath(rel)) { skipped.ignored++; continue; }
      if (entry.isSymbolicLink()) { skipped.symlink++; continue; }
      if (entry.isDirectory()) { await walk(absolute); continue; }
      if (!entry.isFile() || !isCandidate(absolute)) continue;
      visitedFiles++;
      try {
        const info = await lstat(absolute);
        if (info.size > maxFileBytes) { skipped.oversized++; continue; }
        const buffer = await readFile(absolute);
        if (buffer.includes(0)) { skipped.binary++; continue; }
        const source = buffer.toString('utf8');
        scannedFiles++;
        const lines = source.split(/\r?\n/);
        for (let index = 0; index < lines.length; index++) {
          const line = lines[index];
          for (const rule of RULES) {
            const match = line.match(rule.regex);
            if (!match) continue;
            if (rule.id === 'SWORD001' && PLACEHOLDER_SECRET.test(String(match[2] ?? match[3] ?? '').trim())) continue;
            const evidence = safeEvidence(line, rule);
            const fingerprint = createHash('sha256')
              .update([rel, rule.id, index + 1, evidence].join(':'))
              .digest('hex').slice(0, 16);
            findings.push({
              id: rule.id,
              fingerprint,
              title: rule.title,
              severity: rule.severity,
              category: rule.category,
              confidence: rule.confidence,
              file: rel,
              line: index + 1,
              evidence,
              remediation: rule.remediation
            });
          }
        }
      } catch {
        skipped.unreadable++;
      }
    }
  }

  await walk(root);
  const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  findings.sort((a, b) =>
    (order[a.severity] - order[b.severity]) ||
    a.file.localeCompare(b.file) || a.line - b.line || a.id.localeCompare(b.id)
  );
  const bySeverity = Object.fromEntries(
    ['critical', 'high', 'medium', 'low', 'info'].map(level =>
      [level, findings.filter(item => item.severity === level).length]
    )
  );
  return {
    schemaVersion: 1,
    scanner: 'SwordCLI Local Code Audit',
    generatedAt: new Date().toISOString(),
    root,
    scannedFiles,
    visitedFiles,
    skipped,
    summary: { findings: findings.length, bySeverity },
    findings,
    limitations: [
      'Heuristic pattern checks only; findings require human verification.',
      'No project code is executed and no network requests are made.',
      'Dependencies, dataflow, control-flow, and runtime behavior are not analyzed.',
      'This report is not a penetration test or a complete security assessment.'
    ]
  };
}
