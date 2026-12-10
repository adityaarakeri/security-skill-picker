import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets } from '../skills/security-skill-picker/scripts/lib/redact.mjs';

test('masks known key formats and keeps a usable hint', () => {
  const input = [
    'aws: AKIAABCDEFGHIJKLMNOP',
    'gh: ghp_abcdefghijklmnopqrstuvwxyz0123456789AB',
    'anthropic: sk-ant-api03-abcdefghijklmnopqrstuvwxyz',
    'const password = "hunter2hunter2";',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----',
  ].join('\n');
  const { text, count } = redactSecrets(input);
  assert.equal(count, 5);
  assert.ok(!text.includes('AKIAABCDEFGHIJKLMNOP'));
  assert.ok(!text.includes('hunter2hunter2'));
  assert.ok(!text.includes('MIIabc'));
  assert.ok(text.includes('[REDACTED AKIA... 20 chars]'));
});

test('is idempotent and leaves ordinary text alone', () => {
  const once = redactSecrets('token = "abcdefghijklmnop"').text;
  const twice = redactSecrets(once);
  assert.equal(twice.text, once);
  assert.equal(twice.count, 0);
  assert.equal(redactSecrets('Use parameterized queries in src/db.js:4').count, 0);
});
