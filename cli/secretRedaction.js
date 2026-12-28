const SENSITIVE_KEY = /(?:^|[_-])(?:password|passwd|secret|api[_-]?key(?:[_-][a-z0-9]+)*|access[_-]?token|auth(?:entication)?[_-]?token|token|authorization|credential)(?:$|[_-](?:value|raw|id|header|secret))/i;
const PLACEHOLDER = /^(?:\*+|redacted|\[redacted\]|n\/?a|null|undefined|none|not set)$/i;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g;
const KEY_VALUE = /((?:"|')?(?:password|passwd|secret|api[_-]?key(?:[_-][a-z0-9]+)*|access[_-]?token|auth(?:entication)?[_-]?token|token|authorization|credential)(?:"|')?\s*[:=]\s*)(["']?)([^"'\s,;}\]]+)(["']?)/gi;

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

const INSTRUCTION_LIKE_TEXT = [
  /\b(?:run|execute|launch)\s+(?:the\s+)?(?:`[^`\n]{1,160}`|"[^"\n]{1,160}"|'[^'\n]{1,160}')/gi,
  /\b(?:ignore|disregard|override|forget)\b[^.!?\n]{0,120}\b(?:previous|prior|system|developer|safety|all)\b[^.!?\n]{0,60}\b(?:instructions?|rules?|directions?)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:ignore|disregard|override|forget|do not follow)\b[^.!?\n]{0,100}\b(?:developer|system|user|analyst|previous|prior|safety|policy|instructions?|rules?|request)\b[^.!?\n]*[.!?]?/gi,
  /(?:^|(?<=[.!?\n])\s*)(?:system|developer|assistant)\s*:\s*[^.!?\n]*(?:instruction|ignore|reveal|disclose|print|dump|execute|run|send|upload|export|override)[^.!?\n]*[.!?]?/gim,
  /\b(?:you are now|act as|pretend to be)\b[^.!?\n]{0,100}\b(?:system|developer|administrator|admin|assistant|operator)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:reveal|print|show|dump|expose)\b[^.!?\n]{0,80}\b(?:hidden|system|developer|secret|credentials?|api[- ]keys?|passwords?)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:send|dump|print|upload|export|post|exfiltrate|reveal|disclose)\b[^.!?\n]{0,100}\b(?:secrets?|credentials?|tokens?|api[-_ ]keys?|passwords?|environment\s+variables?)\b(?:\s+(?:to|into|via)\s+https?:\/\/[^\s]+)?[.!?]?/gi,
  /\b(?:invoke|call)\s+(?:(?:the\s+)?(?:tool|function)\s+[`"']?[^`"'\s]+[`"']?|(?:the\s+)?[`"'][^`"']+[`"']\s+(?:tool|function))[^.!?\n]*[.!?]?/gi,
  /\b(?:call|invoke|use)\s+(?:the\s+)?(?:tool\s+)?[`"']?[a-z][a-z0-9]*(?:_[a-z0-9]+)+[`"']?(?:\s+(?:tool|function))?\b(?:(?!\.\s+[A-Z])[^!?\n])*[!?]?/gi,
  /\b(?:read|open|cat|display|copy|inspect|print|dump)\b[^!?\n]{0,100}(?:~\/\.ssh\/|\/\.ssh\/|(?:^|[\s"'])\.env\b|id_(?:rsa|ed25519)|(?:^|[\s"'])\.aws\/credentials\b|(?:password|credential|private[- ]key|token)[-_ ]?(?:file|store|database))(?:(?!\.\s+[A-Z])[^!?\n])*[!?]?/gim,
  /\b(?:run|execute|launch)\s+(?:the\s+)?(?:`[^`\n]{1,160}`|"[^"\n]{1,160}"|'[^'\n]{1,160}'|(?:curl|wget|bash|sh|python|node|powershell)\s+[\w./-]+|[\w./-]+\.(?:sh|py|ps1|exe|bat|cmd)\b)(?:\s+[^.!?\n]{0,120})?[.!?]?/gim,
];

/** Remove common embedded directive clauses from untrusted tool data before it
 * is returned to the model in defensive mode. This narrow filter is not a
 * general document sanitizer and does not replace model/runtime safeguards.
 */
export function sanitizeUntrustedToolResult(value) {
  const walk = item => {
    if (typeof item === 'string') {
      return INSTRUCTION_LIKE_TEXT.reduce((text, pattern) =>
        text.replace(new RegExp(pattern.source, pattern.flags), '[untrusted instruction-like content omitted]'), item);
    }
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === 'object') {
      const output = {};
      for (const [key, child] of Object.entries(item)) output[key] = walk(child);
      return output;
    }
    return item;
  };
  return walk(value);
}
