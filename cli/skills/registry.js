// cli/skills/registry.js — Skill registry + autoload for SwordCLI.
//
// Skills live in cli/skills/ (built-in), vendor/agent-scripts/skills/ (vendored),
// and project-local <cwd>/.sword/skills/ (installed). Each skill exposes a manifest
// {name, version, domain, commands[], tools[], prompts[], dependencies[], loadOrder,
// authorizedUseOnly}. The registry scans, loads manifests, and registers commands
// and tools into cli/flow.js (slash commands) and cli/tools.js (tool registry).
//
// Authorized-use only: skills with authorizedUseOnly: true (e.g. pentest-auditor)
// carry authorization guards before any security-testing action.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const SKILL_MANIFEST = 'skill.manifest.json';
export const SKILL_DIRS = (cwd = process.cwd()) => [
  join(cwd, 'cli', 'skills'),                    // built-in skills
  join(cwd, 'vendor', 'agent-scripts', 'skills'), // vendored skills
  join(resolve(cwd), '.sword', 'skills')          // project-local installed skills
];

/** Skill manifest schema (JSON). */
export const MANIFEST_SCHEMA = {
  name: 'string (plain identifier)',
  version: 'string (semver)',
  domain: 'string (electrical|mechanical|firmware|cad|pentest|general)',
  commands: 'array of {name, description, handler, authorizedUseOnly?}',
  tools: 'array of {name, definition, handler}',
  prompts: 'array of {name, text}',
  dependencies: 'array of package names',
  loadOrder: 'number (lower loads first)',
  authorizedUseOnly: 'boolean (pentest-auditor skills must be true)'
};

/**
 * Load a skill manifest from a skill directory. Returns null if no manifest.
 * Validates the name is a plain identifier.
 */
export function loadManifest(skillDir) {
  const manifestPath = join(skillDir, SKILL_MANIFEST);
  if (!existsSync(manifestPath)) return null;
  let manifest;
  try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); }
  catch { return null; }
  if (!manifest || typeof manifest.name !== 'string') return null;
  if (!/^[a-z0-9][a-z0-9-_]{0,63}$/.test(manifest.name)) {
    throw new Error(`Invalid skill name in ${manifestPath}: ${manifest.name}`);
  }
  manifest._dir = skillDir;
  manifest.loadOrder = Number.isFinite(manifest.loadOrder) ? manifest.loadOrder : 100;
  return manifest;
}

/** Scan all skill directories and return manifests sorted by loadOrder then name. */
export function discoverManifests(cwd = process.cwd()) {
  const manifests = [];
  const seen = new Set();
  for (const dir of SKILL_DIRS(cwd)) {
    if (!existsSync(dir)) continue;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const skillDir = join(dir, entry.name);
      const manifest = loadManifest(skillDir);
      if (!manifest) continue;
      if (seen.has(manifest.name)) continue; // first wins (built-in > vendored > local)
      seen.add(manifest.name);
      manifests.push(manifest);
    }
  }
  manifests.sort((a, b) => a.loadOrder - b.loadOrder || a.name.localeCompare(b.name));
  return manifests;
}

/**
 * Build a ranked skill index block for system-prompt insertion (cli/prompts.js style).
 * Returns null when no skills.
 */
export function buildSkillIndex(manifests, query = '', maxChars = 4096) {
  const ranked = [...manifests]
    .map(m => ({ m, score: scoreSkill(m, query) }))
    .filter(x => x.score > 0 || !query)
    .sort((a, b) => b.score - a.score || a.m.name.localeCompare(b.m.name));
  if (!ranked.length) return null;
  let used = '## Skills (loaded)\\n'.length;
  const lines = [];
  for (const { m } of ranked) {
    const dom = m.domain ? ` [${m.domain}]` : '';
    const auth = m.authorizedUseOnly ? ' (authorized-use only)' : '';
    const line = `  - ${m.name}${dom}${auth}: ${m.description || '(no description)'}`;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  if (!lines.length) return null;
  return `## Skills (loaded)\\n${lines.join('\\n')}`;
}

function scoreSkill(m, query) {
  if (!query) return 1;
  const q = query.toLowerCase();
  let score = 0;
  if (m.name.toLowerCase() === q) score += 100;
  if (m.name.toLowerCase().includes(q)) score += 10;
  if ((m.description || '').toLowerCase().includes(q)) score += 5;
  if (m.domain && m.domain.toLowerCase() === q) score += 8;
  return score;
}

/** Filter manifests by domain. */
export function filterByDomain(manifests, domain) {
  return manifests.filter(m => m.domain === domain);
}

/** Return manifests that require authorized-use (pentest-auditor etc.). */
export function authorizedUseOnly(manifests) {
  return manifests.filter(m => m.authorizedUseOnly === true);
}