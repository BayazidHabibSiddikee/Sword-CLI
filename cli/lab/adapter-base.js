/**
 * cli/lab/adapter-base.js — Shared utilities for all Engineering Lab adapters.
 *
 * Provides:
 *  - spawnTool(bin, args, opts)  safe subprocess runner with timeout + bounded output
 *  - probeVersion(bin, args)      get version string from --version call
 *  - isAvailable(bin)             check if executable exists on PATH
 *  - boundOutput(s, max)          truncate + mark output
 *  - labResult(opts)              canonical LabResult factory
 */

import { spawn } from 'node:child_process';
import { statSync, existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';

export const OUTPUT_LIMIT = 32000;  // chars per stream

/** True if `bin` is a resolvable executable. */
export function isAvailable(bin) {
  if (!bin) return false;
  // Absolute or relative path
  if (bin.includes('/') || bin.includes('\\')) return existsSync(bin);
  // Search PATH
  const paths = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const dir of paths) {
    try { if (statSync(join(dir, bin)).isFile()) return true; } catch { /* next */ }
  }
  return false;
}

/**
 * Run a tool subprocess with timeout and bounded stdout/stderr.
 * Returns { stdout, stderr, exitCode, timedOut, truncated }.
 * Never throws — errors are returned as { error } in stdout.
 */
export function spawnTool(bin, args, {
  cwd = process.cwd(),
  timeoutMs = 60000,
  signal = null,
  env = process.env,
  // Extra env vars to merge on top (caller-provided overrides).
  // We inherit the full process environment so ROS_DOMAIN_ID, AMENT_PREFIX_PATH,
  // PYTHONPATH, KICAD_TEMPLATE_DIR, etc. are available to subprocesses.
  extraEnv = {},
} = {}) {
  return new Promise(resolve => {
    if (!isAvailable(bin)) {
      resolve({ stdout: '', stderr: `${bin}: command not found`, exitCode: 127, timedOut: false, truncated: false, available: false });
      return;
    }
    let stdout = '', stderr = '';
    let timedOut = false, truncated = false;

    // Inherit full environment, then apply overrides. This preserves
    // ROS 2 sourcing, Python virtualenvs, and tool-specific paths.
    const childEnv = { ...env, ...extraEnv };

    const child = spawn(bin, args, {
      cwd, shell: false, detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv,
    });

    child.stdout.on('data', d => {
      const s = stdout + d.toString();
      if (s.length > OUTPUT_LIMIT) { truncated = true; stdout = s.slice(-OUTPUT_LIMIT); }
      else stdout = s;
    });
    child.stderr.on('data', d => {
      const s = stderr + d.toString();
      if (s.length > OUTPUT_LIMIT) { truncated = true; stderr = s.slice(-OUTPUT_LIMIT); }
      else stderr = s;
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }, timeoutMs);
    timer.unref?.();

    signal?.addEventListener('abort', () => {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }, { once: true });

    child.once('error', err => {
      clearTimeout(timer);
      resolve({ stdout, stderr: err.message, exitCode: null, timedOut: false, truncated, available: false });
    });
    child.once('close', code => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code, timedOut, truncated, available: true });
    });
  });
}

/**
 * Get version string from a tool (best-effort, 2 s timeout).
 * Returns the version string or null.
 */
export async function probeVersion(bin, versionArgs = ['--version']) {
  if (!isAvailable(bin)) return null;
  const r = await spawnTool(bin, versionArgs, { timeoutMs: 2000 });
  const out = (r.stdout + r.stderr).trim();
  // Extract first line that looks like a version
  const match = out.match(/\d+\.\d+[\.\d]*/);
  return match ? match[0] : (out.split('\n')[0].slice(0, 80) || null);
}

/** Canonical LabResult factory. */
export function labResult({ adapter, action, spawnResult, payload = null, error = null, toolVersion = null }) {
  const r = spawnResult ?? {};
  // A null exit code means the process was killed (timeout, signal, cancellation).
  // It must NEVER be treated as success — only exit code 0 is success.
  const killedOrCancelled = r.exitCode === null && r.available !== false;
  const ok = !error && !r.timedOut && !killedOrCancelled && r.exitCode === 0 && r.available !== false;
  const derivedError = error
    ?? (r.timedOut ? `${adapter} ${action} timed out`
        : killedOrCancelled ? `${adapter} ${action} was killed (signal/cancellation)`
        : (!ok && r.available !== false ? (r.stderr || r.stdout || 'Tool exited non-zero').trim().slice(0, 300)
        : null));
  return Object.freeze({
    ok: derivedError ? false : ok,
    adapter,
    action,
    durationMs: r.durationMs ?? 0,
    stdout:    (r.stdout ?? '').slice(-OUTPUT_LIMIT),
    stderr:    (r.stderr ?? '').slice(-OUTPUT_LIMIT),
    exitCode:  r.exitCode ?? null,
    timedOut:  Boolean(r.timedOut),
    killed:    killedOrCancelled,
    truncated: Boolean(r.truncated),
    available: r.available !== false,
    payload,
    error:     derivedError,
    toolVersion: toolVersion ?? null,
  });
}
