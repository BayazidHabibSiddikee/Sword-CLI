import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { engineeringSkillIndex, engineeringSkillTools } from '../../agent/tools/engineering-skills.js';

const homes: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

describe('shared engineering skill tool', () => {
  it('loads the Kali defensive workflow from the bundled skill directory', async () => {
    const result = await engineeringSkillTools[0]!.execute({ name: 'kali-defensive-toolkit' }, {
      workdir: os.tmpdir(), shellTimeoutMs: 1000, signal: new AbortController().signal,
    });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('official Kali Tools catalog');
    expect(result.text).toContain('does not launch live network probes');
    expect(engineeringSkillIndex()).toContain('kali-defensive-toolkit');
  });

  it('searches the bundled Kali package and command catalog', async () => {
    const search = engineeringSkillTools.find(tool => tool.name === 'search_kali_tools')!;
    const result = await search.execute({ query: 'testssl.sh', limit: 5 }, {
      workdir: os.tmpdir(), shellTimeoutMs: 1000, signal: new AbortController().signal,
    });
    expect(result.ok).toBe(true);
    const parsed = JSON.parse(result.text);
    expect(parsed.total_catalog_entries).toBe(778);
    expect(parsed.matches.some((entry: { name: string; commands: string[] }) => entry.name === 'testssl.sh' || entry.commands.includes('testssl'))).toBe(true);
  });

  it('loads a separately installed skill from the server home directory', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'server-engineering-'));
    homes.push(home);
    vi.stubEnv('HOME', home);
    const dir = path.join(home, '.sword', 'skills', 'kicad-engineer');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\r\nname: kicad-engineer\r\n---\r\nInstalled PCB instructions');
    const result = await engineeringSkillTools[0]!.execute({ name: 'kicad-engineer' }, {
      workdir: home, shellTimeoutMs: 1000, signal: new AbortController().signal,
    });
    expect(result.ok).toBe(true);
    expect(JSON.parse(result.text)).toMatchObject({ directory: dir, content: 'Installed PCB instructions' });
    expect(engineeringSkillIndex()).toContain('kicad-engineer');
  });

  it('rejects names outside the engineering catalog', async () => {
    const result = await engineeringSkillTools[0]!.execute({ name: '../../etc/passwd' }, {
      workdir: os.tmpdir(), shellTimeoutMs: 1000, signal: new AbortController().signal,
    });
    expect(result.ok).toBe(false);
  });

  it('reads skill resources while rejecting traversal and symlinks', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'server-engineering-resource-'));
    homes.push(home);
    vi.stubEnv('HOME', home);
    const dir = path.join(home, '.sword', 'skills', 'kicad-engineer');
    fs.mkdirSync(path.join(dir, 'references'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: kicad-engineer\n---\nPCB instructions');
    fs.writeFileSync(path.join(dir, 'references', 'guide.md'), 'PCB design reference');
    fs.writeFileSync(path.join(home, 'private.txt'), 'private');
    fs.symlinkSync(path.join(home, 'private.txt'), path.join(dir, 'references', 'link.md'));
    const ctx = { workdir: home, shellTimeoutMs: 1000, signal: new AbortController().signal };
    const read = engineeringSkillTools.find(tool => tool.name === 'read_engineering_skill_resource')!;
    expect(await read.execute({ name: 'kicad-engineer', path: 'references/guide.md' }, ctx))
      .toEqual({ ok: true, text: 'PCB design reference' });
    for (const resource of ['references/../../../../private.txt', '/etc/passwd', 'references/link.md']) {
      expect((await read.execute({ name: 'kicad-engineer', path: resource }, ctx)).ok).toBe(false);
    }
  });
});
