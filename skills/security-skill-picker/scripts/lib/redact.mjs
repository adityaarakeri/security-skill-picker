/**
 * Mask secret values in text, so a report can name a leaked key without
 * becoming a second copy of it. Keeps the first 4 characters and the length,
 * which is enough to find and rotate the key.
 */

const PATTERNS = [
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
const ASSIGNMENT = /((?:api[_-]?key|secret|token|passw(?:or)?d|client[_-]?secret|access[_-]?key)["']?\s*[:=]\s*["'])([^"'\s]{8,})(["'])/gi;

export function mask(value) {
  if (value.startsWith('[REDACTED')) return value;
  return `[REDACTED ${value.slice(0, 4)}... ${value.length} chars]`;
}

/** @returns {{text: string, count: number, kinds: string[]}} */
export function redactSecrets(text) {
  let count = 0;
  const kinds = new Set();
  let out = text;
  for (const { name, re } of PATTERNS) {
    out = out.replace(re, (m) => {
      count += 1;
      kinds.add(name);
      return mask(m);
    });
  }
  out = out.replace(ASSIGNMENT, (m, pre, value, post) => {
    if (value.startsWith('[REDACTED')) return m;
    count += 1;
    kinds.add('assigned secret');
    return `${pre}${mask(value)}${post}`;
  });
  return { text: out, count, kinds: [...kinds] };
}
