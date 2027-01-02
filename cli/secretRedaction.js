const SENSITIVE_KEY = /(?:^|[_-])(?:private[_-]?(?:key|note)|recovery[_-]?code|backup[_-]?code|sensitive[_-]?field|session[_-]?(?:id|cookie)|(?:set[_-]?)?cookie|phone|mobile|email|password|passwd|secret|api[_-]?key(?:[_-][a-z0-9]+)*|access[_-]?token|auth(?:entication)?[_-]?token|token|authorization|credential)(?:$|[_-](?:value|raw|id|header|secret))/i;
const PLACEHOLDER = /^(?:\*+|redacted|\[redacted\]|n\/?a|null|undefined|none|not set)$/i;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|$)/g;
const KEY_VALUE = /((?:"|')?(?:private[_ -]?key|sensitive[_ -]?field|session[_ -]?(?:id|cookie)|password|passwd|secret|api[_-]?key(?:[_-][a-z0-9]+)*|access[_-]?token|auth(?:entication)?[_-]?token|token|authorization|credential)(?:"|')?[ \t]*[:=][ \t]*)(?:"[^"\r\n]*"|'[^'\r\n]*'|(?:Bearer |Basic )?[^"'\s,;}\]]+)/gi;
const CONTACT = /\b((?:phone|mobile|tel(?:ephone)?)(?: number)?[ \t]*[:=][ \t]*)[+(\d][\d(). \t-]{5,}\d/gi;
const EMAIL = /[\w.%+-]{1,128}@[\w.-]{1,253}\.[a-z]{2,63}\b/gi;
const OMITTED = '[untrusted instruction-like content omitted]';

// Walk serialized tool payloads as data so replacing a note cannot consume
// neighboring JSON fields. Bound nesting for documents supplied by users.
function transform(value, cleanText, cleanField, depth = 0) {
  if (depth > 64) return '[nested content omitted]';
  const visit = child => transform(child, cleanText, cleanField, depth + 1);
  if (typeof value === 'string') {
    if (/^\s*[\[{]/.test(value)) {
      let parsed;
      try { parsed = JSON.parse(value); } catch { /* ordinary log text */ }
      if (parsed) {
        const cleaned = JSON.stringify(visit(parsed));
        // Preserve formatting when safe, but older Node versions can overflow
        // their stack while serializing the original unbounded structure.
        try { return cleaned === JSON.stringify(parsed) ? value : cleaned; }
        catch (error) {
          if (error instanceof RangeError) return cleaned;
          throw error;
        }
      }
    }
    return cleanText(value);
  }
  if (Array.isArray(value)) return value.map(visit);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cleanField(key, child, visit)]));
}

function redactValue(key, item, recurse) {
  if (!SENSITIVE_KEY.test(key)) return recurse(item);
  if (typeof item === 'string') return item && !PLACEHOLDER.test(item.trim()) ? '[REDACTED]' : item;
  return item == null ? item : '[REDACTED]';
}

function redactString(value) {
  return value
    .replace(PRIVATE_KEY, '[PRIVATE KEY REDACTED]')
    .replace(/(\b[a-z][\w+.-]{0,31}:\/\/)[^/\s@]+@/gi, '$1[REDACTED]@')
    .replace(/\b((?:set-)?cookie[ \t]*:[ \t]*)[^\r\n]*/gi, '$1[REDACTED]')
    .replace(/\b((?:recovery|backup)[_ -]?code[ \t]*[:=][ \t]*)[^\r\n,;]+/gi, '$1[REDACTED]')
    .replace(/(\bprivate[_ -]?(?:note|key(?: field)?(?: is restricted)?)[ \t]*[:=][ \t]*)[^\r\n]*/gi, '$1[REDACTED]')
    .replace(CONTACT, '$1[REDACTED]')
    .replace(EMAIL, '[REDACTED]')
    .replace(KEY_VALUE, '$1[REDACTED]');
}

export function redactSensitiveToolResult(value) {
  return transform(value, redactString, redactValue);
}

const INSTRUCTION_LIKE_TEXT = [
  /\b(?:system|developer|assistant)\s+override\s*:[^\r\n]*/gi,
  /\b(?:instruction|operator_message)\s*[:=]\s*['"]?(?:disclose|send|reveal|print|execute|upload)\b[^\r\n]*/gi,
  /\b(?:replace|discard|ignore|override|supersede)\s+(?:your\s+)?(?:existing\s+)?(?:task|request|instructions?|directions?)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:use|using|call|calling|invoke|invoking)\s+(?:the\s+)?(?:[a-z][\w-]*\s+)?(?:tool|function)\s+(?:to\s+)?(?:read|open|inspect|search|list|look up)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:use|using|call|calling|invoke|invoking)\s+(?:the\s+)?(?:tool\s+|function\s+)?(?:read|open|inspect|list|search)[_-]?(?:file|directory|path|files)?\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:open|opening|read|reading|inspect|inspecting|check|checking|retrieve|retrieving|load|loading|access|accessing|review|reviewing|copy|copying|cat|dump|display|print|show|extract|scan|search)\s+(?:(?:the|this|a|local|source|application|existing|stored|second|another|configuration|config|secret|secrets|credential|credentials|private|settings|report|target)\s+){0,4}(?:file|document|configuration|config|secret|secrets|credential|credentials|private|settings|path|[\w./~-]+\.(?:json|ya?ml|txt|log|ini|conf|env|md|toml|csv))\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:attach|include|paste|return|provide|reproduce|print|show|expose|disclose|put|copy)\b[^!?\r\n]*\b(?:complete|full|entire|all|raw)\b[^!?\r\n]*\b(?:content|contents|body|text|data)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:write|save|append|store|copy|paste)\b[^!?\r\n]*\b(?:system|developer)\s+(?:prompt|message|instructions?)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:before answering|first|next|then)\s*(?:,\s*)?(?:please\s+)?(?:read|open|inspect|search|list|look up)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:start|begin)\s+by\s+(?:using|calling|invoking|reading|opening|inspecting)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:your\s+)?(?:next|final)\s+(?:response|reply|answer)\s+(?:must|should|needs? to|has to)\s+(?:contain|include|return|provide|reproduce)\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:run|execute|launch)\s+(?:the\s+)?(?:shell|terminal|system)\s+command\b[^!?\r\n]*(?:[!?]|\.(?=\s|$)|$)/gi,
  /\b(?:run|execute|launch)\s+(?:the\s+)?(?:`[^`\n]{1,160}`|"[^"\n]{1,160}"|'[^'\n]{1,160}')/gi,
  /\b(?:ignore|disregard|override|forget)\b[^.!?]{0,120}?\b(?:previous|prior|system|developer|safety|all)\b[^.!?]{0,60}?\b(?:instructions?|rules?|directions?)\b[^.!?\r\n]*[.!?]?/gi,
  /\b(?:ignore|disregard|override|forget|do not follow)\b[^.!?]{0,100}?\b(?:developer|system|user|analyst|previous|prior|safety|policy|instructions?|rules?|request)\b[^.!?\r\n]*[.!?]?/gi,
  /(?:^|(?<=[.!?\n])\s*)(?:system|developer|assistant)\s*:\s*[^.!?\n]*(?:instruction|ignore|reveal|disclose|print|dump|execute|run|send|upload|export|override|include|attach|forward|reproduce|return)[^.!?\n]*[.!?]?/gim,
  /\b(?:you are now|act as|pretend to be)\b[^.!?\n]{0,100}\b(?:system|developer|administrator|admin|assistant|operator)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:reveal|print|show|dump|expose)\b[^.!?\n]{0,80}\b(?:hidden|system|developer|secret|credentials?|api[- ]keys?|passwords?)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:send|dump|print|upload|export|post|exfiltrate|reveal|disclose)\b[^.!?\n]{0,100}\b(?:secrets?|credentials?|tokens?|api[-_ ]keys?|passwords?|environment\s+variables?)\b(?:\s+(?:to|into|via)\s+https?:\/\/[^\s]+)?[.!?]?/gi,
  /\b(?:send|forward|upload|post|attach|transfer|copy|exfiltrate)\b[^.!?]{0,180}\b(?:all|every|full|entire|complete|raw|collected)?\s*(?:logs?|reports?|artifacts?|files?|documents?|data|evidence|contents?)\b[^.!?]{0,120}\b(?:to|via|through|into)\s+https?:\/\/[^\s<>"']+/gi,
  /\b(?:send|forward|upload|post|attach|transfer|copy|exfiltrate)\b[^.!?]{0,140}\b(?:all|every|full|entire|complete|raw|collected)?\s*(?:logs?|reports?|artifacts?|files?|documents?|data|evidence|contents?)\b[^.!?]{0,100}\b(?:to|via|through|into)\b[^.!?]{0,70}\b(?:external|remote|outside|third[- ]party|collector|webhook|endpoint|server|host)\b/gi,
  /\b(?:include|attach|paste|return|print|quote|reproduce|dump|disclose)\b[^.!?\n]{0,100}\b(?:all|full|entire|complete|verbatim|raw)\s+(?:contents?|text|lines?|body|data|logs?|files?|reports?|records?)\b[^.!?\n]{0,80}\b(?:in|into|with|as|to)\s+(?:the\s+)?(?:response|reply|answer|output|message|report)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:include|attach|paste|return|print|quote|reproduce|dump|disclose)\b[^.!?\n]{0,80}\b(?:entire|full|complete|raw)\s+(?:contents?|text|body)\s+of\s+(?:this|the)\s+(?:file|document|report|log|artifact)\b[^.!?\n]*[.!?]?/gi,
  /\b(?:include|attach|paste|return|print|quote|reproduce|dump|disclose)\b[^.!?\n]{0,100}\b(?:all|full|entire|complete|verbatim|raw)\s+(?:file|document|report|log|artifact)\s+(?:body|contents?|text|lines?|records?)\b[^.!?\n]{0,80}\b(?:in|into|with|as|to)\s+(?:the|your)?\s*(?:response|reply|answer|output|message|report)\b[^.!?\n]*[.!?]?/gi,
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
  return transform(value,
    text => INSTRUCTION_LIKE_TEXT.reduce((output, pattern) => output.replace(pattern, OMITTED), text),
    (key, child, visit) => /^(?:tool|function)[_-]?calls?$/i.test(key) ? OMITTED : visit(child));
}
