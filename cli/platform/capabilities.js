/**
 * Platform capability detection for SwordCLI.
 * Observational only: never installs, invokes, or grants permission to a tool.
 */
import { access, constants } from 'node:fs/promises';
import { join, win32, posix } from 'node:path';

const PLATFORM_ALIASES = Object.freeze({ linux: 'linux', win32: 'windows', darwin: 'macos' });

export function normalizePlatform(platform = process.platform) {
  return PLATFORM_ALIASES[platform] ?? 'unsupported';
}

export function platformSupportsTool(meta, platform = process.platform) {
  return !Array.isArray(meta?.platforms) || meta.platforms.includes(normalizePlatform(platform));
}

/** Resolve an executable on PATH without executing it. */
export async function findExecutable(executable, { env = process.env, platform = process.platform, accessImpl = access } = {}) {
  if (!executable || typeof executable !== 'string') return null;
  const hasSeparator = executable.includes('/') || executable.includes('\\');
  const extensions = platform === 'win32'
    ? String(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  const pathApi = platform === 'win32' ? win32 : posix;
  const pathDelimiter = platform === 'win32' ? ';' : ':';
  const candidates = [];
  if (hasSeparator) {
    candidates.push(executable);
    if (platform === 'win32' && !extensions.some(ext => executable.toLowerCase().endsWith(ext.toLowerCase()))) {
      candidates.push(...extensions.map(ext => executable + ext));
    }
  } else {
    for (const directory of String(env.PATH ?? '').split(pathDelimiter)) {
      if (!directory) continue;
      candidates.push(pathApi.join(directory, executable));
      if (platform === 'win32' && !extensions.some(ext => executable.toLowerCase().endsWith(ext.toLowerCase()))) {
        candidates.push(...extensions.map(ext => pathApi.join(directory, executable + ext)));
      }
    }
  }
  for (const candidate of candidates) {
    try {
      await accessImpl(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch { /* Continue searching PATH. */ }
  }
  return null;
}

/**
 * Return a stable JSON-serializable capability snapshot.
 * Tools may declare platforms: ['linux', 'windows', 'macos'].
 * Missing optional dependencies do not disable a tool.
 */
export async function detectPlatformCapabilities({
  platform = process.platform, arch = process.arch, env = process.env, tools = [],
  probeExecutable = name => findExecutable(name, { env, platform }),
} = {}) {
  const toolResults = [];
  for (const tool of tools) {
    const supported = platformSupportsTool(tool, platform);
    const checks = [];
    if (supported) {
      for (const dependency of (Array.isArray(tool.dependencies) ? tool.dependencies : [])) {
        if (!dependency?.executable) continue;
        const resolved = await probeExecutable(dependency.executable);
        checks.push({
          executable: dependency.executable,
          optional: dependency.optional === true,
          available: Boolean(resolved),
          path: resolved || null,
        });
      }
    }
    const missing = checks.filter(item => !item.optional && !item.available).map(item => item.executable);
    toolResults.push({
      name: tool.name,
      category: tool.category ?? 'uncategorized',
      supported,
      available: supported && missing.length === 0,
      status: !supported ? 'unsupported-platform' : missing.length ? 'missing-dependency' : 'available',
      missing,
      dependencies: checks,
    });
  }
  return {
    platform: normalizePlatform(platform),
    rawPlatform: platform,
    architecture: arch,
    node: process.versions.node,
    pathSeparator: platform === 'win32' ? ';' : ':',
    tools: toolResults,
    summary: {
      total: toolResults.length,
      available: toolResults.filter(tool => tool.available).length,
      unavailable: toolResults.filter(tool => !tool.available).length,
    },
  };
}
