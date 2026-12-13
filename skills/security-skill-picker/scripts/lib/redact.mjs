// Output masking is a final safeguard. Sensitive input files are withheld in full.

const PATTERNS = [
  { name: 'bearer credential', re: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi },
  { name: 'URL credentials', re: /[a-z][a-z0-9+.-]*:\/\/[^/\s]+@/gi },
  // Whole private key blocks.
  { name: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { name: 'AWS access key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'Anthropic or OpenAI key', re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'Stripe key', re: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g },
  { name: 'JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
];

// key = "value" style assignments: only the value is masked.
const ASSIGNMENT = /((?:api[_-]?key|secret|(?<!jsonweb)token|passw(?:or)?d|client[_-]?secret|access[_-]?key)["']?\s*[:=]\s*)(?!\[REDACTED\])(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi;
const MASK = '[REDACTED]';

/** @returns {{text: string, count: number, kinds: string[]}} */
export function redactSecrets(text) {
  let count = 0;
  const kinds = new Set();
  let out = text;
  for (const { name, re } of PATTERNS) {
    out = out.replace(re, () => {
      count += 1;
      kinds.add(name);
      return MASK;
    });
  }
  out = out.replace(ASSIGNMENT, (m, pre) => {
    if (m.slice(pre.length).trim() === MASK) return m;
    count += 1;
    kinds.add('assigned secret');
    return pre + MASK;
  });
  return { text: out, count, kinds: [...kinds] };
}

// Withhold entire files from the model when a detector fires, including values
// split across lines, unquoted assignments and credentials embedded in URLs.
export function sensitiveText(text) {
  return redactSecrets(text).count > 0
    || /(?:password|passwd|secret|(?<!jsonweb)token|credential|api[_-]?key|private[_-]?key|authorization|access[_-]?key)["'\x60\s]*[:=]|\bbearer\s+\S+|:\/\/[^/\s]+@|-----BEGIN .*PRIVATE KEY-----/i.test(text);
}

export function safeLabel(value) {
  return sensitiveText(value) || [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ? '[withheld]' : value;
}
