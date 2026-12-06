import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPlatformCapabilities, findExecutable, normalizePlatform, platformSupportsTool } from '../cli/platform/capabilities.js';

test('normalizes supported operating systems', () => {
  assert.equal(normalizePlatform('linux'), 'linux');
  assert.equal(normalizePlatform('win32'), 'windows');
  assert.equal(normalizePlatform('darwin'), 'macos');
  assert.equal(normalizePlatform('freebsd'), 'unsupported');
});

test('platform restrictions are opt-in and use normalized names', () => {
  assert.equal(platformSupportsTool({ name: 'generic' }, 'linux'), true);
  assert.equal(platformSupportsTool({ platforms: ['linux'] }, 'linux'), true);
  assert.equal(platformSupportsTool({ platforms: ['windows'] }, 'win32'), true);
  assert.equal(platformSupportsTool({ platforms: ['linux'] }, 'darwin'), false);
});

test('findExecutable resolves a PATH entry without executing it', async () => {
  const seen = [];
  const resolved = await findExecutable('git', {
    platform: 'linux', env: { PATH: '/one:/two' },
    accessImpl: async path => {
      seen.push(path);
      if (path === '/two/git') return;
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
  });
  assert.equal(resolved, '/two/git');
  assert.deepEqual(seen, ['/one/git', '/two/git']);
});

test('findExecutable considers PATHEXT on Windows', async () => {
  const resolved = await findExecutable('pwsh', {
    platform: 'win32', env: { PATH: 'C:\\Tools', PATHEXT: '.EXE;.CMD' },
    accessImpl: async path => {
      if (path === 'C:\\Tools\\pwsh.EXE') return;
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
  });
  assert.equal(resolved, 'C:\\Tools\\pwsh.EXE');
});

test('capability report distinguishes unsupported, missing, optional, and available tools', async () => {
  const report = await detectPlatformCapabilities({
    platform: 'linux', arch: 'x64',
    tools: [
      { name: 'core', category: 'system', dependencies: [] },
      { name: 'needs-git', dependencies: [{ executable: 'git' }] },
      { name: 'optional-rg', dependencies: [{ executable: 'rg', optional: true }] },
      { name: 'windows-only', platforms: ['windows'], dependencies: [] },
    ],
    probeExecutable: async name => name === 'git' ? '/usr/bin/git' : null,
  });
  assert.equal(report.platform, 'linux');
  assert.equal(report.architecture, 'x64');
  assert.deepEqual(report.summary, { total: 4, available: 3, unavailable: 1 });
  assert.equal(report.tools[0].status, 'available');
  assert.equal(report.tools[1].status, 'available');
  assert.equal(report.tools[2].status, 'available');
  assert.equal(report.tools[3].status, 'unsupported-platform');
  assert.deepEqual(report.tools[1].dependencies[0], { executable: 'git', optional: false, available: true, path: '/usr/bin/git' });
});

test('missing required dependencies disable only the affected tool', async () => {
  const report = await detectPlatformCapabilities({
    platform: 'darwin',
    tools: [{ name: 'requires-nmap', dependencies: [{ executable: 'nmap' }] }],
    probeExecutable: async () => null,
  });
  assert.equal(report.tools[0].available, false);
  assert.equal(report.tools[0].status, 'missing-dependency');
  assert.deepEqual(report.tools[0].missing, ['nmap']);
});
