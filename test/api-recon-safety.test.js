import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { redactSensitive, redactHeaders, redactUrl } = require('../cli/skills/api-recon/scripts/redaction.cjs');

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


test('API recon redacts plain-text, structured, header, and URL credentials', () => {
  const plain = [
    'Authorization: Bearer bearer-secret-123',
    'Cookie: sid=session-secret; csrf=csrf-secret',
    'password=plain-password-secret',
    'token="quoted-token-secret"',
  ].join('\n');
  const safePlain = redactSensitive(plain);
  for (const secret of ['bearer-secret-123', 'session-secret', 'csrf-secret', 'plain-password-secret', 'quoted-token-secret']) {
    assert.ok(!safePlain.includes(secret), `plain-text secret leaked: ${secret}`);
  }

  const safeJson = redactSensitive(JSON.stringify({
    nested: { apiKey: 'json-api-secret' },
    password: 'json-password-secret',
    visible: 'ordinary-value',
  }));
  assert.ok(!safeJson.includes('json-api-secret'));
  assert.ok(!safeJson.includes('json-password-secret'));
  assert.ok(safeJson.includes('ordinary-value'));

  const safeHeaders = redactHeaders({
    Authorization: 'Bearer header-secret',
    Cookie: 'sid=cookie-secret',
    'X-Request-ID': 'request-123',
  });
  assert.equal(safeHeaders.Authorization, '[REDACTED]');
  assert.equal(safeHeaders.Cookie, '[REDACTED]');
  assert.equal(safeHeaders['X-Request-ID'], 'request-123');

  const safeUrl = redactUrl('https://example.test/api?token=url-secret&mode=read');
  assert.ok(!safeUrl.includes('url-secret'));
  assert.ok(safeUrl.includes('mode=read'));
});

test('API recon harvesters reject non-HTTP URL schemes', () => {
  const runtime = read('../cli/skills/api-recon/scripts/runtime_harvest.js');
  const staticHarvester = read('../cli/skills/api-recon/scripts/harvest_static.py');
  assert.ok(runtime.includes("!['http:', 'https:'].includes(base.protocol)"));
  assert.ok(runtime.includes("const launchArgs = ['--disable-dev-shm-usage']"));
  assert.ok(runtime.includes('if (cfg.noSandbox === true)'));
  assert.ok(runtime.includes('const requestHeaders = req.headers()'));
  assert.ok(runtime.includes('h: redactHeaders(requestHeaders)'));
  assert.ok(runtime.includes('const headers = { ...requestHeaders };'));
  assert.ok(!runtime.includes("const launchArgs = ['--no-sandbox'"));
  assert.ok(staticHarvester.includes('parsed.scheme not in ("http", "https")'));
});
