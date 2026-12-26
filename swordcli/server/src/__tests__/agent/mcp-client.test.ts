import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

let home: string;
let moduleUnderTest: typeof import('../../agent/mcp-client.js');

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'sword-mcp-home-'));
  vi.stubEnv('HOME', home);
  vi.resetModules();
  moduleUnderTest = await import('../../agent/mcp-client.js');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

describe('shared MCP configuration', () => {
  it('uses the same machine-wide path the root TUI searches', async () => {
    const { mcpConfigPaths } = await import('../../../../../cli/mcpConfig.js');
    const candidates = mcpConfigPaths({ cwd: path.join(home, 'project'), env: process.env });

    expect(moduleUnderTest.MCP_CONFIG_PATH).toBe(path.join(home, '.config', 'sword', 'mcp.json'));
    expect(candidates).toContain(moduleUnderTest.MCP_CONFIG_PATH);
  });

  it('persists web-managed stdio servers with owner-only permissions', async () => {
    const config = {
      servers: [{
        name: 'docs',
        command: 'node',
        args: ['server.js'],
        env: { DOCS_TOKEN: '${env:DOCS_TOKEN}' },
        cwd: path.join(home, 'docs-server'),
      }],
    };

    moduleUnderTest.saveMcpConfig(config);
    expect(moduleUnderTest.loadMcpConfig()).toEqual(config);

    const raw = JSON.parse(await readFile(moduleUnderTest.MCP_CONFIG_PATH, 'utf8'));
    expect(raw).toEqual(config);
    if (process.platform !== 'win32') {
      expect((await stat(moduleUnderTest.MCP_CONFIG_PATH)).mode & 0o777).toBe(0o600);
    }
  });
});
