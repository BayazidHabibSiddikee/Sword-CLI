#!/usr/bin/env node
/*
 * runtime_harvest.js <config.json>
 *
 * Reference template — not a turnkey product. Adjust config.json and the in-script logic for the target site before running:
 *   local-only stubs, loginUrlPattern, routes, and API discovery filters
 *
 * Drives an authorized SPA to inventory frontend routes and API request shapes.
 * Synthetic identity and response fixtures are accepted only for a loopback baseUrl.
 * Offline mode blocks matching API requests instead of forwarding unmatched calls.
 * features only; they are accepted only for loopback base URLs and never forwarded.
 *
 * Requires puppeteer-core + a system Chromium.  ( cd scripts && npm ci --ignore-scripts )
 *
 * config.json schema (all fields optional except baseUrl):
 * {
 *   "baseUrl": "https://target/",
 *   "chromium": "/usr/bin/chromium",            // or env CHROMIUM
 *   "cookies":   [],
 *   "localStorage": {},
 *   "neutralize": { "fields":[], "success":0, "flags":{} },
 *   "forward": false,                           // default: offline API mocks; live forwarding must be explicit
 *   "loginUrlPattern": "/login",               // navigations matching this are suppressed as a fallback
 *   "stubs": [ {"match":"permission|menu|role", "body": { ...full-feature menu... }} ],
 *   "routes": ["/dashboard","/device", ...],   // from routes.txt or local mock navigation
 *   "apiPattern": "/api/|/rest/|/graphql",      // what counts as an API call to record
 *   "proxy": "http://127.0.0.1:8080",           // optional; also HTTP_PROXY / HTTPS_PROXY
 *   "waitUntil": "domcontentloaded",            // prefer over networkidle2 for large SPAs
 *   "routeTimeout": 12000,
 *   "waitMs": 1200, "perRouteMs": 900, "headless": true
 * }
 */
const fs = require('fs');
const path = require('path');

let puppeteer;
try { puppeteer = require('puppeteer-core'); }
catch (e) { console.error("[!] run `npm ci --ignore-scripts` in the scripts/ dir first (needs puppeteer-core)"); process.exit(1); }

function loadCfg(p) {
  const c = JSON.parse(fs.readFileSync(p, 'utf8'));
  c.baseUrl || (() => { throw new Error("config.baseUrl required"); })();
  c.chromium = c.chromium || process.env.CHROMIUM || '/usr/bin/chromium';
  c.neutralize = c.neutralize || { fields: [], success: 0, flags: {} };
  c.neutralize.fields = Array.isArray(c.neutralize.fields) ? c.neutralize.fields : [];
  c.neutralize.flags = c.neutralize.flags || {};
  c.cookies = Array.isArray(c.cookies) ? c.cookies : [];
  c.stubs = Array.isArray(c.stubs) ? c.stubs : [];
  c.localStorage = c.localStorage && typeof c.localStorage === 'object' ? c.localStorage : {};
  c.forward = c.forward === true;

  const base = new URL(c.baseUrl);
  if (base.username || base.password || base.search || base.hash) throw new Error('baseUrl must not include credentials, query, or fragment.');
  const hostname = base.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const octets = hostname.split('.').map(Number);
  const loopback = hostname === 'localhost' || hostname === '::1' ||
    (octets.length === 4 && octets.every(value => Number.isInteger(value) && value >= 0 && value <= 255) && octets[0] === 127);
  const hasSyntheticIdentity = (Array.isArray(c.cookies) && c.cookies.length > 0) ||
    Object.keys(c.localStorage || {}).length > 0;
  const hasSyntheticResponses = (Array.isArray(c.stubs) && c.stubs.length > 0) ||
    (Array.isArray(c.neutralize.fields) && c.neutralize.fields.length > 0) ||
    Object.keys(c.neutralize.flags || {}).length > 0;

  if (hasSyntheticIdentity && !loopback) {
    throw new Error('Synthetic cookie/localStorage fixtures are allowed only for a loopback baseUrl.');
  }
  if (c.forward && (hasSyntheticIdentity || hasSyntheticResponses)) {
    throw new Error('Live forwarding cannot be combined with synthetic identity, response stubs, or response rewriting. Use forward:false for local mocks.');
  }
  c.apiPattern = new RegExp(c.apiPattern || '/api/|/rest/|/service/|/graphql|/gateway/');
  c.loginUrlPattern = c.loginUrlPattern || '/login';
  c.routes = c.routes || ['/'];
  c.waitMs = c.waitMs || 1200; c.perRouteMs = c.perRouteMs || 900;
  c.headless = c.headless !== false;
  c.waitUntil = c.waitUntil || 'domcontentloaded';
  c.routeTimeout = c.routeTimeout || 12000;
  c.captureResponses = c.captureResponses !== false; // record response body samples (forward mode)
  c.recordWs = c.recordWs !== false;                 // record WebSocket frames + SSE endpoints
  c.respMax = c.respMax || 600;                       // truncation length for captured bodies
  c.proxy = c.proxy || process.env.HTTP_PROXY || process.env.HTTPS_PROXY || '';
  (c.stubs || []).forEach(s => s._re = new RegExp(s.match));
  return c;
}

function cookieValue(v) {
  if (typeof v === 'string' && v.startsWith('b64json:'))
    return Buffer.from(v.slice(8)).toString('base64');
  if (typeof v === 'string' && v.startsWith('json:'))
    return v.slice(5);
  return v;
}

function neutralize(txt, n) {
  try {
    const j = JSON.parse(txt);
    if (j && typeof j === 'object') {
      for (const f of n.fields) if (f in j) j[f] = n.success;
      Object.assign(j, n.flags || {});
      return JSON.stringify(j);
    }
  } catch (e) {}
  return txt;
}


const SECRET_FIELD_RE = /authorization|cookie|token|secret|password|passwd|api[_-]?key|client[_-]?secret|session/i;

function redactSensitive(value) {
  if (value == null) return '';
  const text = String(value);
  try {
    const parsed = JSON.parse(text);
    const walk = item => {
      if (Array.isArray(item)) return item.map(walk);
      if (!item || typeof item !== 'object') return item;
      const out = {};
      for (const [key, child] of Object.entries(item)) {
        out[key] = SECRET_FIELD_RE.test(key) ? '[REDACTED]' : walk(child);
      }
      return out;
    };
    return JSON.stringify(walk(parsed));
  } catch (e) {
    const re = new RegExp('((?:authorization|cookie|token|secret|password|passwd|api[_-]?key|client[_-]?secret|session)\\\\s*[:=]\\\\s*)(?:"[^"]*"|\\\\x27[^\\\\x27]*\\\\x27|[^,}\\\\s&]+)', 'gi');
    return text.replace(re, '$1"[REDACTED]"');
  }
}

function redactHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
    out[key] = SECRET_FIELD_RE.test(key) ? '[REDACTED]' : value;
  }
  return out;
}

function redactUrl(raw) {
  try {
    const url = new URL(String(raw));
    for (const key of [...url.searchParams.keys()]) {
      if (SECRET_FIELD_RE.test(key)) url.searchParams.set(key, '[REDACTED]');
    }
    return url.href;
  } catch {
    return String(raw || '').replace(/([?&](?:token|secret|password|api[_-]?key|authorization)=)[^&]*/gi, '$1[REDACTED]');
  }
}

(async () => {
  const cfg = loadCfg(process.argv[2] || 'config.json');
  const origin = new URL(cfg.baseUrl).origin;
  const host = new URL(cfg.baseUrl).hostname;
  const rec = [];           // {m,u,b,resp,ct}
  const chunks = new Set();
  const ws = [];            // {url,dir,data}  WebSocket frames
  const sse = new Set();    // SSE (text/event-stream) endpoints

  if (cfg.proxy) {
    process.env.HTTP_PROXY = cfg.proxy;
    process.env.HTTPS_PROXY = cfg.proxy;
  }
  const launchArgs = ['--no-sandbox', '--disable-dev-shm-usage'];
  if (cfg.proxy) launchArgs.push(`--proxy-server=${cfg.proxy}`);
  const browser = await puppeteer.launch({
    executablePath: cfg.chromium, headless: cfg.headless ? 'new' : false,
    args: launchArgs
  });
  const page = await browser.newPage();

  if (!cfg.forward) {
    await page.evaluateOnNewDocument(() => {
      window.__API_RECON_BLOCKED_STREAMS__ = window.__API_RECON_BLOCKED_STREAMS__ || [];
      const secretKey = /authorization|cookie|token|secret|password|passwd|api[_-]?key|client[_-]?secret|session/i;
      const safeUrl = raw => {
        try {
          const url = new URL(String(raw), location.href);
          for (const key of [...url.searchParams.keys()]) {
            if (secretKey.test(key)) url.searchParams.set(key, '[REDACTED]');
          }
          return url.href;
        } catch { return String(raw || '').replace(/([?&](?:token|secret|password|api[_-]?key|authorization)=)[^&]*/gi, '$1[REDACTED]'); }
      };
      const safeData = raw => {
        const text = String(raw == null ? '' : raw);
        try {
          const walk = value => {
            if (Array.isArray(value)) return value.map(walk);
            if (!value || typeof value !== 'object') return value;
            const out = {};
            for (const [key, child] of Object.entries(value)) out[key] = secretKey.test(key) ? '[REDACTED]' : walk(child);
            return out;
          };
          return JSON.stringify(walk(JSON.parse(text)));
        } catch {
          return text.replace(/((?:authorization|cookie|token|secret|password|passwd|api[_-]?key|client[_-]?secret|session)\s*[:=]\s*)(?:"[^"]*"|\x27[^\x27]*\x27|[^,}\s&]+)/gi, '$1"[REDACTED]"');
        }
      };
      const emit = (target, type, detail) => {
        const event = new Event(type);
        if (detail) Object.assign(event, detail);
        target.dispatchEvent(event);
        if (typeof target['on' + type] === 'function') target['on' + type].call(target, event);
      };

      if (typeof window.WebSocket === 'function') {
        class OfflineWebSocket extends EventTarget {
          constructor(url) {
            super();
            this.url = safeUrl(url);
            this.protocol = '';
            this.extensions = '';
            this.binaryType = 'blob';
            this.bufferedAmount = 0;
            this.readyState = OfflineWebSocket.CONNECTING;
            this.onopen = this.onmessage = this.onerror = this.onclose = null;
            window.__API_RECON_BLOCKED_STREAMS__.push({ type: 'websocket', url: this.url });
            queueMicrotask(() => {
              if (this.readyState !== OfflineWebSocket.CONNECTING) return;
              this.readyState = OfflineWebSocket.OPEN;
              emit(this, 'open');
            });
          }
          send(data) {
            if (this.readyState !== OfflineWebSocket.OPEN) throw new DOMException('WebSocket is not open', 'InvalidStateError');
            window.__API_RECON_BLOCKED_STREAMS__.push({ type: 'websocket-send', url: this.url, data: safeData(data) });
          }
          close(code = 1000, reason = '') {
            if (this.readyState === OfflineWebSocket.CLOSED) return;
            this.readyState = OfflineWebSocket.CLOSED;
            emit(this, 'close', { code, reason, wasClean: true });
          }
        }
        OfflineWebSocket.CONNECTING = 0;
        OfflineWebSocket.OPEN = 1;
        OfflineWebSocket.CLOSING = 2;
        OfflineWebSocket.CLOSED = 3;
        window.WebSocket = OfflineWebSocket;
      }

      if (typeof window.EventSource === 'function') {
        class OfflineEventSource extends EventTarget {
          constructor(url, init) {
            super();
            this.url = safeUrl(url);
            this.withCredentials = !!(init && init.withCredentials);
            this.readyState = OfflineEventSource.CONNECTING;
            this.onopen = this.onmessage = this.onerror = null;
            window.__API_RECON_BLOCKED_STREAMS__.push({ type: 'eventsource', url: this.url });
            queueMicrotask(() => {
              if (this.readyState !== OfflineEventSource.CONNECTING) return;
              this.readyState = OfflineEventSource.OPEN;
              emit(this, 'open');
            });
          }
          close() { this.readyState = OfflineEventSource.CLOSED; }
        }
        OfflineEventSource.CONNECTING = 0;
        OfflineEventSource.OPEN = 1;
        OfflineEventSource.CLOSED = 2;
        window.EventSource = OfflineEventSource;
      }
    });
  }

  // ---- WebSocket frame capture via CDP (fetch/XHR interception can't see WS) ----
  if (cfg.recordWs) {
    try {
      const cdp = await page.target().createCDPSession();
      await cdp.send('Network.enable');
      const wsUrl = {}; // requestId -> url
      cdp.on('Network.webSocketCreated', e => { wsUrl[e.requestId] = e.url; });
      const onFrame = dir => e => {
        const p = e.response && e.response.payloadData;
        if (p != null) ws.push({ url: redactUrl(wsUrl[e.requestId] || ''), dir, data: redactSensitive(p).slice(0, cfg.respMax) });
      };
      cdp.on('Network.webSocketFrameSent', onFrame('send'));
      cdp.on('Network.webSocketFrameReceived', onFrame('recv'));
    } catch (e) { console.log('[ws] CDP capture unavailable:', e.message); }
  }

  // inject localStorage on every document
  if (cfg.localStorage) {
    await page.evaluateOnNewDocument((kv) => {
      try { for (const k in kv) localStorage.setItem(k, kv[k]); } catch (e) {}
    }, cfg.localStorage);
  }
  // fallback: block full-page navigations to the login url
  await page.evaluateOnNewDocument((pat) => {
    const bad = u => { try { return String(u).indexOf(pat) >= 0; } catch (e) { return false; } };
    try {
      const d = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
      Object.defineProperty(Location.prototype, 'href', { configurable: true,
        get() { return d.get.call(this); },
        set(v) { if (bad(v)) return; return d.set.call(this, v); } });
      const a = Location.prototype.assign, r = Location.prototype.replace;
      Location.prototype.assign = function (v) { if (bad(v)) return; return a.call(this, v); };
      Location.prototype.replace = function (v) { if (bad(v)) return; return r.call(this, v); };
    } catch (e) {}
  }, cfg.loginUrlPattern);

  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const u = req.url(), m = req.method();
    if (/\.js(\?|$)/.test(u) && /\/assets\/|\/static\/|\/js\//.test(u)) chunks.add(u.split('/').pop());

    // suppress fallback login navigations (after the app has bootstrapped)
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()
        && u.includes(cfg.loginUrlPattern) && rec.length > 3) {
      return req.respond({ status: 204, body: '' });
    }
    if (!cfg.apiPattern.test(u)) return req.continue();

    const entry = { m, u: u.replace(origin, '').split('?')[0], full: redactUrl(u), b: redactSensitive(req.postData() || '').slice(0, 400) };
    rec.push(entry);

    // explicit stubs (menu / permission forgery) win
    const stub = (cfg.stubs || []).find(s => s._re.test(u));
    if (stub) return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(stub.body) });

    // SSE: forwarding a text/event-stream would hang the handler — record + short-circuit
    const accept = (req.headers().accept || '');
    if (/text\/event-stream/.test(accept)) { sse.add(entry.u); return req.respond({ status: 200, contentType: 'application/json', body: '{}' }); }

    if (!cfg.forward) {
      return req.respond({ status: 200, contentType: 'application/json',
        body: neutralize('{"data":{},"list":[],"total":0}', cfg.neutralize) });
    }
    // forward real request, then rewrite the unauthorized code field
    try {
      const headers = redactHeaders(req.headers());
      if (cfg.cookies) headers.cookie = cfg.cookies.map(c => `${c.name}=${cookieValue(c.value)}`).join('; ');
      const r = await fetch(u, { method: m, headers, body: (m !== 'GET' && m !== 'HEAD') ? req.postData() : undefined });
      const t = await r.text();
      if (cfg.captureResponses) { entry.resp = redactSensitive(t).slice(0, cfg.respMax); entry.ct = r.headers.get('content-type') || ''; }
      req.respond({ status: 200, contentType: 'application/json', body: neutralize(t, cfg.neutralize) });
    } catch (e) {
      req.respond({ status: 200, contentType: 'application/json', body: '{"response_code":0,"code":0,"data":{}}' });
    }
  });

  // set auth cookies
  if (cfg.cookies) {
    for (const c of cfg.cookies)
      await page.setCookie({ name: c.name, value: cookieValue(c.value), domain: host, path: c.path || '/' });
  }

  // boot
  await page.goto(cfg.baseUrl, { waitUntil: cfg.waitUntil, timeout: 45000 }).catch(e => console.log('[goto]', e.message));
  await new Promise(r => setTimeout(r, cfg.waitMs));
  const shell = await page.evaluate(() => ({
    url: location.href,
    loginForm: !!document.querySelector('input[type=password]'),
    links: [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href'))
  }));
  console.log(`[*] after boot: url=${shell.url}  loginForm=${shell.loginForm}`);
  if (shell.loginForm) console.log('[!] still on login — recheck render-gate facts (cookies/localStorage) in config');

  // discovered menu links extend the route list
  const routes = [...new Set([...cfg.routes, ...shell.links.filter(h => h && h.length > 1)])];
  const perRoute = {};
  for (const rt of routes) {
    const before = rec.length;
    try { await page.goto(origin + rt, { waitUntil: cfg.waitUntil, timeout: cfg.routeTimeout }); } catch (e) {}
    await new Promise(r => setTimeout(r, cfg.perRouteMs));
    const fresh = [...new Set(rec.slice(before).map(r => r.m + ' ' + r.u))];
    perRoute[rt] = fresh;
  }

  const uniq = [...new Set(rec.map(r => r.m + ' ' + r.u))].sort();
  const wsUniq = [...new Set(ws.map(f => f.url))].filter(Boolean).sort();
  const outdir = path.dirname(process.argv[2] || '.');
  fs.writeFileSync(path.join(outdir, 'runtime_api.json'),
    JSON.stringify({ shell, uniq, perRoute, rec, ws, wsEndpoints: wsUniq, sse: [...sse] }, null, 2));

  // merge with static
  let merged = new Set(uniq.map(x => x.split(' ')[1]));
  const staticFile = path.join(outdir, 'api_static.txt');
  if (fs.existsSync(staticFile)) fs.readFileSync(staticFile, 'utf8').split('\n').filter(Boolean).forEach(p => merged.add(p));
  fs.writeFileSync(path.join(outdir, 'api_merged.txt'), [...merged].sort().join('\n'));

  console.log(`[+] runtime endpoints (with method): ${uniq.length}`);
  console.log(`[+] chunks seen at runtime: ${chunks.size}`);
  if (cfg.recordWs) console.log(`[+] websocket endpoints: ${wsUniq.length} (${ws.length} frames) | SSE endpoints: ${sse.size}`);
  if (cfg.captureResponses) console.log(`[+] response bodies captured for ${rec.filter(r => r.resp != null).length}/${rec.length} calls`);
  console.log(`[+] merged unique paths: ${merged.size}  -> api_merged.txt`);
  console.log(`[+] full detail -> runtime_api.json (per-route + bodies + ws frames + sse)`);
  await browser.close();
})();
