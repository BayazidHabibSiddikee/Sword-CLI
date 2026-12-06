import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = relative => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

test('runtime API harvester defaults to offline mode and keeps TLS verification enabled', () => {
  const runtime = read('../cli/skills/api-recon/scripts/runtime_harvest.js');
  const staticHarvester = read('../cli/skills/api-recon/scripts/harvest_static.py');

  assert.match(runtime, /c\.forward\s*=\s*c\.forward\s*===\s*true/);
  assert.match(runtime, /Synthetic cookie\/localStorage fixtures are allowed only for a loopback baseUrl/);
  assert.match(runtime, /Live forwarding cannot be combined with synthetic identity, response stubs, or response rewriting/);\n  assert.match(runtime, /if \(!n \|\| \(!n\\.fields\\?\\.length && !Object\\.keys\\(n\\.flags \\|\\| \\{\\}\\)\\.length\\)\\) return txt/);
  assert.doesNotMatch(runtime, /NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]0['"]/);
  assert.doesNotMatch(runtime, /--ignore-certificate-errors/);
  assert.match(runtime, /OfflineWebSocket/);
  assert.match(runtime, /OfflineEventSource/);
  assert.match(staticHarvester, /ssl\.create_default_context\(\)/);
  assert.doesNotMatch(staticHarvester, /check_hostname\s*=\s*False|verify_mode\s*=\s*ssl\.CERT_NONE/);
});

test('browser preload blocks unmatched API calls and live streams when offline', () => {
  const preload = read('../cli/skills/api-recon/scripts/preload.js');

  assert.match(preload, /forward:\s*false/);
  assert.match(preload, /Live forwarding cannot be combined with synthetic API stubs or response rewriting/);\n  assert.match(preload, /if \(!CONFIG\\.neutralize\\.fields\\.length && !Object\\.keys\\(CONFIG\\.neutralize\\.flags \\|\\| \\{\\}\\)\\.length\\) return text/);
  assert.equal((preload.match(/CONFIG\.apiPattern\.test\(String\(url\)\) && !CONFIG\.forward/g) || []).length, 2);
  assert.match(preload, /offline-mock/);
  assert.match(preload, /function redactHeaders\(/);
  assert.match(preload, /function redactBody\(/);
  assert.match(preload, /function redactUrl\(/);
  assert.match(preload, /OfflineWebSocket/);
  assert.match(preload, /OfflineEventSource/);
});
