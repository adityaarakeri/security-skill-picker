#!/usr/bin/env node
// Mask secret values in review output files.
// Usage: node redact.mjs <file>... [--check]
//   --check  don't change anything, exit 1 if a file contains secrets

import { readFile } from 'node:fs/promises';
import { writeOutput } from './lib/output.mjs';
import { parseArgs } from 'node:util';
import { redactSecrets } from './lib/redact.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { check: { type: 'boolean', default: false } } });
if (positionals.length === 0) {
  console.error('Usage: node redact.mjs <file>... [--check]');
  process.exit(2);
}

let found = 0;
for (const file of positionals) {
  const text = await readFile(file, 'utf8');
  const { text: out, count, kinds } = redactSecrets(text);
  found += count;
  if (count === 0) {
    console.log(`clean     ${file}`);
  } else if (values.check) {
    console.log(`secrets   ${file}: ${count} (${kinds.join(', ')})`);
  } else {
    await writeOutput(file, out);
    console.log(`redacted  ${file}: ${count} (${kinds.join(', ')})`);
  }
}
process.exit(values.check && found > 0 ? 1 : 0);
