'use strict';

const SECRET_FIELD_RE = /authorization|cookie|token|secret|password|passwd|api[_-]?key|client[_-]?secret|session/i;

// Redact structured JSON recursively, then fall back to conservative text
// handling for form bodies, headers embedded in logs, and non-JSON responses.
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
  } catch {
    const pattern = /((?:authorization|cookie)\\s*[:=]\\s*)[^\\r\\n,}]+|((?:token|secret|password|passwd|api[_-]?key|client[_-]?secret|session)\\s*[:=]\\s*)(?:"[^"]*"|'[^']*'|[^,}\\s&]+)/gi;
    return text.replace(pattern, (_match, headerPrefix, fieldPrefix) =>
      `${headerPrefix || fieldPrefix}"[REDACTED]"`
    );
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
    return String(raw || '').replace(
      /([?&](?:token|secret|password|api[_-]?key|authorization)=)[^&]*/gi,
      '$1[REDACTED]'
    );
  }
}

module.exports = { redactSensitive, redactHeaders, redactUrl };
