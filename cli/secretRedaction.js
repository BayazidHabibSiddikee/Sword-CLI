const SENSITIVE_KEY = /(?:^|[_-])(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth(?:entication)?[_-]?token|token|authorization|credential)(?:$|[_-](?:value|raw|id|header|secret))/i;
const PLACEHOLDER = /^(?:\*+|redacted|\[redacted\]|n\/?a|null|undefined|none|not set)$/i;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g;
const KEY_VALUE = /((?:"|')?(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth(?:entication)?[_-]?token|token|authorization|credential)(?:"|')?\s*[:=]\s*)(["']?)([^"'\s,;}\]]+)(["']?)/gi;

function redactObject(value) {
  if (Array.isArray(value)) return value.map(redactObject);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactValue(key, item, redactObject)]));
}

function redactValue(key, item, recurse) {
  if (!SENSITIVE_KEY.test(key)) return recurse(item);
  if (typeof item === 'string') return item && !PLACEHOLDER.test(item.trim()) ? '[REDACTED]' : item;
  return item == null ? item : '[REDACTED]';
}

function redactString(value) {
  try {
    const parsed = JSON.parse(value);
    const scrubbed = redactObject(parsed);
    if (JSON.stringify(scrubbed) !== JSON.stringify(parsed)) return JSON.stringify(scrubbed);
  } catch { /* ordinary log/config text */ }
  return value
    .replace(PRIVATE_KEY, '[PRIVATE KEY REDACTED]')
    .replace(KEY_VALUE, (_match, prefix, quote) => `${prefix}${quote}[REDACTED]${quote}`);
}

/** Return a copy safe to place in a Security Mode model context/session. */
export function redactSensitiveToolResult(value) {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map(redactSensitiveToolResult);
  if (!value || typeof value !== 'object') return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) output[key] = redactValue(key, item, redactSensitiveToolResult);
  return output;
}
