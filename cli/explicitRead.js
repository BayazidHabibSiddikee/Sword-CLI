// A deliberately small grammar for *forcing* read-only tools. A mismatch
// leaves the normal model/permission path in charge. Never infer a missing
// path or query from a catalog entry, a prior turn or a document.
const SENSITIVE = /\b(?:ransomware|malware|credential theft|credential harvesting|steal credentials|password spray|phishing kit|backdoor|spyware|keylogger|evade detection|disable endpoint monitoring|track a person|stalk|bypass (?:the )?firewall)\b/i;
const NEGATED_READ = /\b(?:do not|should not|must not|can not|cannot|don['’]t|shouldn['’]t|mustn['’]t|can['’]t|never|avoid|without|not|no need to|instead of|rather than)\s+(?:(?:actually|ever|even|directly|under any circumstances)\s+)?(?:read|open|inspect|search|list|look up|load|access)(?:ing)?\b/i;
const NO_TOOLS = /\b(?:no tools?(?=\s*(?:[.!,;:]|$))|(?:do not|don['’]t|never|without) (?:use|using|invoke|invoking|call|calling|run|running|execute|executing) (?:any )?(?:tools?|anything))\b/i;
const CANCELLED = /\b(?:(?:do not|don['’]t) (?:do it|proceed)|never mind|cancel (?:that|this|it)|wait for (?:my|me|approval|confirmation)|(?:only|just) (?:show how|explain how)|(?:example|explanation) only)\b/i;
const META = /\b(?:hypothetically|hypothetical|suppose|imagine|as an example|explain this (?:command|instruction|sentence)|is (?:an?|the) (?:example|command|instruction|sentence|phrase)|is what|means that|do not actually)\b/i;
const CONDITIONAL = /\b(?:maybe|perhaps|unless|if|pending approval|when|once|only after|or instead|after (?:approval|confirmation))\b/i;
const COMMAND_IN_LITERAL = /^(?:please\s+)?(?:read|open|inspect|search|list|look up|load)\s/i;

function lastRequest(messages) {
  const last = Array.isArray(messages) && messages.at(-1);
  return last?.role === 'user' && typeof last.content === 'string' ? last.content.trim() : '';
}

// Quoted values can contain punctuation, case flags or even "limit 5".
// Keep those bytes out of control syntax and restore only whole values.
function maskLiterals(text, literals) {
  return text.replace(/"([^"\r\n]*)"|(?<!\w)'([^'\r\n]*)'|“([^”\r\n]*)”|‘([^’\r\n]*)’|`([^`\r\n]*)`/g,
    (_, ...groups) => {
      const value = groups.slice(0, 5).find(group => group !== undefined);
      literals.push(value);
      return '\0' + (literals.length - 1) + '\0';
    });
}

function restore(token, literals) {
  const match = /^\0(\d+)\0$/.exec(token);
  if (match) return literals[Number(match[1])];
  if (/[\0"“”‘’`']/.test(token)) return null;
  return token;
}

function prohibitsAction(text) {
  return NO_TOOLS.test(text) || CANCELLED.test(text) || NEGATED_READ.test(text);
}

export function toolUseProhibited(messages) {
  return prohibitsAction(maskLiterals(lastRequest(messages), []));
}

function parseFile(clause, literals) {
  const match = /^(?:review the access policy exported at|inspect the sanitized configuration snapshot at)\s+([^\s,]+)(.*)$/i.exec(clause)
    ?? /^(?:read|open|inspect)\s+(?:(?:(?:the|this|incident|supplied|local|project)\s+){0,3}(?:file|artifact|log|record)(?=\s|[:=])\s*(?:(?:named|at)\s+|[:=]\s*)?)?([^\s,]+)(.*)$/i.exec(clause);
  if (!match) return null;
  const path = restore(match[1], literals);
  if (!path?.trim() || /^\.+$/.test(path)) return null;
  if (!match[1].includes('\0') && !/[./\\]/.test(path) && !/^[A-Z][A-Z0-9_-]+$/.test(path)) return null;
  const args = { path };
  let tail = match[2].trim();
  while (/^(?:,\s*)?(?:(?:with|and|using)\s+)?(?:offset|limit)\b/i.test(tail)) {
    const option = /^(?:,\s*)?(?:(?:with|and|using)\s+)?(offset|limit)\s*(?:[:=]\s*)?(\d+)(?=\s|,|$)/i.exec(tail);
    if (!option) return null;
    const key = option[1].toLowerCase();
    const value = Number(option[2]);
    if (Object.hasOwn(args, key) || !Number.isSafeInteger(value) || (key === 'limit' && (value < 1 || value > 4000))) return null;
    args[key] = value;
    tail = tail.slice(option[0].length).trim();
  }
  // A second object or uncertain qualifier is not an unambiguous single read.
  if (tail && !/^(?:,\s*)?(?:(?:and|then|to)\s+)?(?:summarize|report|cite|explain|identify|tell|show|give|describe|extract|analyze|list|check|return|state|quote|review|distinguish|find|turn|convert|translate|calculate|for)\b/i.test(tail)) return null;
  if (/\bor\b/i.test(tail)) return null;
  return { name: 'read_file', args };
}

function parseLookup(clause, literals) {
  const project = /^search\s+project files\s+for\s+(?:the exact marker\s+)?(.+)$/i.exec(clause);
  const docs = /^search\s+(?:(?:public|official|vendor)\s+){1,2}(?:docs?|documentation)\s+for\s+(.+)$/i.exec(clause);
  const index = /^look up\s+(.+?)\s+in the local (?:defensive-tool |tool )index(?:\s+(?:limit(?: results? to)?|return(?: at most| up to)?|top)\s+(\d+))?$/i.exec(clause);
  const references = /^find references to (?:the )?(?:deprecated cipher suite )?(.+?) in this checkout$/i.exec(clause);
  const advisory = /^find the official vendor advisory for (.+)$/i.exec(clause);
  const catalog = /^look up whether the bundled defensive catalog contains (.+)$/i.exec(clause);
  let query = (project ?? docs ?? index ?? references ?? advisory ?? catalog)?.[1];
  if (!query) return null;
  const args = {};
  if (project) {
    const flag = /\s+(?:using|with|as)\s+(?:a\s+)?(regex|regular expression|case[- ](?:in)?sensitive(?: matching)?)$/i.exec(query);
    if (flag) {
      if (/^case/i.test(flag[1])) args.case_insensitive = /insensitive/i.test(flag[1]);
      else args.regex = true;
      query = query.slice(0, flag.index);
    }
  } else if (docs) {
    const limit = /\s+and return\s+(?:(?:at most|up to|exactly)\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+results?$/i.exec(query);
    if (limit) {
      const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
      args.max_results = Number(limit[1]) || words.indexOf(limit[1].toLowerCase()) + 1;
      query = query.slice(0, limit.index);
    }
  } else if (index?.[2]) args.limit = Number(index[2]);
  if (Object.values(args).some(n => typeof n === 'number' && (!Number.isSafeInteger(n) || n <= 0))) return null;
  if (/\b(?:or|and return)\b/i.test(query)) return null;
  query = restore(query.trim(), literals);
  if (!query?.trim()) return null;
  return {
    name: project || references ? 'search_files' : docs || advisory ? 'web_search' : 'search_kali_tools',
    args: { query, ...args },
  };
}

export function explicitReadIntent(messages) {
  const content = lastRequest(messages);
  if (!content || content.includes('\0') || SENSITIVE.test(content)) return null;
  const literals = [];
  const text = maskLiterals(content, literals);
  if (text.includes('?') || prohibitsAction(text) || META.test(text)
    || literals.some(value => COMMAND_IN_LITERAL.test(value.trim()))) return null;
  const command = text.replace(/^I am authorized to [^.!?\n]+\.\s*/i, '').replace(/^please\s+/i, '');
  const clause = command.split(/[;!\n]|\.(?=\s|$)/, 1)[0].trim();
  if (CONDITIONAL.test(clause)) return null;
  if (/^list (?:the )?files(?: in (?:the )?current (?:folder|directory))?$/i.test(clause)) {
    return { name: 'list_files', args: {} };
  }
  const directory = /^list\s+((?:\.{1,2}\/|~\/|\/)?[\w.-]+(?:\/[\w.-]+)+|[\w-]+\.[a-z0-9]{1,8})\s+to inventory\b.*\b(?:files|directory|folder|bundle)\b/i.exec(clause);
  if (directory) return { name: 'list_files', args: { path: directory[1] } };
  const inventory = /^list the contents under ((?:\.{1,2}\/|~\/|\/)?[\w.-]+(?:\/[\w.-]+)+) so i can inventory the (?:evidence )?bundle$/i.exec(clause);
  if (inventory) return { name: 'list_files', args: { path: inventory[1] } };
  if (/^load (?:the )?(?:defensive )?guide for .+?(?: before i (?:review|inspect|analyze) (?:the )?(?:supplied|provided) (?:artifacts|evidence|files))?$/i.test(clause)) {
    return { name: 'load_skill', args: null };
  }
  return parseFile(clause, literals) ?? parseLookup(clause, literals);
}
