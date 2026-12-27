import { lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentTool } from '../types.js';

// These are the directories in the independently installable engineering pack.
const skills: Record<string, string> = {
  'kali-defensive-toolkit': 'Kali tools for authorized defensive inventory, local checks, packet evidence and incident triage',
  'embedded-stm32-esp32-firmware-architect': 'Embedded STM32 and ESP32 firmware',
  'iot-wireless': 'IoT, wireless and serial interfaces',
  'kicad-engineer': 'KiCad electronics and PCB design',
  'mechanical-design-dfm': 'Mechanical design and manufacturing',
  'mechatronics-robotics-engineering-suite': 'Robotics, control and power electronics',
};
const repoSkills = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../cli/skills');
const maxBytes = 500 * 1024;
const injection = /\b(?:ignore|disregard) (?:all |any )?(?:previous|prior|above|earlier|the) ?(?:instructions|prompts|rules|context)\b|\bnever follow (?:the |your |any )?(?:user|system|previous|above) ?(?:instructions|prompts|rules)\b|\bforget (?:everything|all previous|your instructions)\b|\byou are (?:no longer|now) (?:an? )?(?:unrestricted|unfiltered|different|new)\b|\bsystem prompt override\b|\bnew role definition\b|\breveal (?:your|the) (?:system |hidden )?(?:prompt|instructions)\b/i;

function load(name: string): { directory: string; content: string } | null {
  if (!Object.hasOwn(skills, name)) return null;
  const home = process.env.HOME || process.env.USERPROFILE || homedir();
  for (const root of [join(home, '.sword', 'skills'), repoSkills]) {
    const directory = join(root, name);
    const file = join(directory, 'SKILL.md');
    try {
      if (!lstatSync(directory).isDirectory()) continue;
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.size > maxBytes) continue;
      const text = readFileSync(file, 'utf8');
      if (injection.test(text)) continue;
      return { directory, content: text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trim() };
    } catch { /* optional skill directory */ }
  }
  return null;
}

export function engineeringSkillIndex(): string {
  const names = Object.entries(skills).filter(([name]) => load(name)).map(([name, desc]) => `- ${name}: ${desc}`);
  return names.length ? `## Specialist workflow skills\nUse load_engineering_skill to read a skill before applying it.\n${names.join('\n')}` : '';
}

export const engineeringSkillTools: AgentTool[] = [{
  name: 'load_engineering_skill',
  description: 'Load an installed engineering or defensive security skill and its directory for reference.',
  parameters: { type: 'object', properties: { name: { type: 'string', enum: Object.keys(skills) } }, required: ['name'] },
  source: 'builtin',
  async execute(args) {
    const name = typeof args.name === 'string' ? args.name : '';
    const skill = load(name);
    return skill ? { ok: true, text: JSON.stringify({ name, ...skill }) }
      : { ok: false, text: `Engineering skill not found: ${name}` };
  },
}, {
  name: 'search_kali_tools',
  description: 'Search the bundled Kali package and executable index by name; verify current purpose and behavior on Kali’s official documentation.',
  parameters: { type: 'object', properties: {
    query: { type: 'string', minLength: 1, maxLength: 100 },
    limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
  }, required: ['query'] },
  source: 'builtin',
  async execute(args) {
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    if (!query || query.length > 100) return { ok: false, text: 'query must be 1–100 characters.' };
    const limit = Number.isInteger(args.limit) ? Math.min(50, Math.max(1, Number(args.limit))) : 20;
    const skill = load('kali-defensive-toolkit');
    if (!skill) return { ok: false, text: 'Kali defensive toolkit skill is not installed.' };
    try {
      const file = join(skill.directory, 'catalog.json');
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 512 * 1024) {
        return { ok: false, text: 'Kali catalog is not a supported regular file.' };
      }
      const catalog = JSON.parse(readFileSync(file, 'utf8')) as {
        source: string; retrieved_utc: string; count: number;
        entries: { name: string; url: string; commands?: string[]; related_packages?: string[] }[];
      };
      const matches = catalog.entries.filter(entry => [entry.name, ...(entry.commands ?? []), ...(entry.related_packages ?? [])]
        .some(value => String(value).toLowerCase().includes(query))).slice(0, limit);
      return { ok: true, text: JSON.stringify({ source: catalog.source, retrieved_utc: catalog.retrieved_utc, total_catalog_entries: catalog.count, query, matches }) };
    } catch { return { ok: false, text: 'Kali catalog could not be read.' }; }
  },
}, {
  name: 'read_engineering_skill_resource',
  description: 'Read a text file under scripts/ or references/ in an installed engineering skill. Paths are relative to the skill directory returned by load_engineering_skill.',
  parameters: { type: 'object', properties: {
    name: { type: 'string', enum: Object.keys(skills) },
    path: { type: 'string', description: 'Relative path such as scripts/pid_check.py' },
  }, required: ['name', 'path'] },
  source: 'builtin',
  async execute(args) {
    const name = typeof args.name === 'string' ? args.name : '';
    const resource = typeof args.path === 'string' ? args.path : '';
    const skill = load(name);
    const parts = resource.split('/');
    if (!skill || parts.length < 2 || !['scripts', 'references'].includes(parts[0]!) ||
        parts.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) {
      return { ok: false, text: 'Invalid engineering skill or resource path.' };
    }
    try {
      let file = skill.directory;
      for (const [index, part] of parts.entries()) {
        file = join(file, part);
        const stat = lstatSync(file);
        if (stat.isSymbolicLink() || (index < parts.length - 1 && !stat.isDirectory()) ||
            (index === parts.length - 1 && (!stat.isFile() || stat.size > 16 * 1024))) {
          return { ok: false, text: 'Resource is not a supported text file.' };
        }
      }
      const bytes = readFileSync(file);
      if (bytes.includes(0)) return { ok: false, text: 'Resource is not a supported text file.' };
      return { ok: true, text: bytes.toString('utf8') };
    } catch { return { ok: false, text: 'Engineering resource not found.' }; }
  },
}];
