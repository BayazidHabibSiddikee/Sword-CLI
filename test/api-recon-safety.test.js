import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = relative => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

test('runtime API harvester defaults to offline mode and keeps TLS verification enabled', () => {
  const runtime = read('../cli/skills/api-recon/scripts/runtime_harvest.js');
  const staticHarvester = read('../cli/skills/api-recon/scripts/harvest_static.py');

  assert.ok(runtime.includes('c.forward = c.forward === true'));
  assert.ok(runtime.includes('Synthetic cookie/localStorage fixtures are allowed only for a loopback baseUrl'));
  assert.ok(runtime.includes('Live forwarding cannot be combined with synthetic identity, response stubs, or response rewriting'));
  assert.ok(runtime.includes('if (!n || (!n.fields?.length && !Object.keys(n.flags || {}).length)) return txt'));
  assert.ok(!runtime.includes("NODE_TLS_REJECT_UNAUTHORIZED = '0'"));
  assert.ok(!runtime.includes('--ignore-certificate-errors'));
  assert.ok(runtime.includes('OfflineWebSocket'));
  assert.ok(runtime.includes('OfflineEventSource'));
  assert.ok(staticHarvester.includes('ssl.create_default_context()'));
  assert.ok(!staticHarvester.includes('check_hostname = False'));
  assert.ok(!staticHarvester.includes('ssl.CERT_NONE'));
});

test('browser preload blocks unmatched API calls and live streams when offline', () => {
  const preload = read('../cli/skills/api-recon/scripts/preload.js');

  assert.ok(preload.includes('forward: false'));
  assert.ok(preload.includes('Live forwarding cannot be combined with synthetic API stubs or response rewriting'));
  assert.equal(preload.split('CONFIG.apiPattern.test(String(url)) && !CONFIG.forward').length - 1, 2);
  assert.ok(preload.includes('offline-mock'));
  assert.ok(preload.includes('if (!CONFIG.neutralize.fields.length && !Object.keys(CONFIG.neutralize.flags || {}).length) return text'));
  assert.ok(preload.includes('function redactHeaders('));
  assert.ok(preload.includes('function redactBody('));
  assert.ok(preload.includes('function redactUrl('));
  assert.ok(preload.includes('OfflineWebSocket'));
  assert.ok(preload.includes('OfflineEventSource'));
});
