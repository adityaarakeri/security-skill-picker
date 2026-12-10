#!/usr/bin/env node
// Check that skills installed by install.mjs haven't changed since they were verified.
// Usage: node verify-lock.mjs [--repo .]
// Exit codes: 0 all match, 1 something changed or is missing, 2 no lock file.

import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { verifyLock } from './lib/install.mjs';

const { values } = parseArgs({ options: { repo: { type: 'string', default: '.' } } });

let results;
try {
  results = await verifyLock(resolve(values.repo));
} catch {
  console.error('No .security-review/skills.lock.json yet. Run the plan and install steps first.');
  process.exit(2);
}
for (const r of results) console.log(`${r.status.padEnd(8)} ${r.name} (${r.capability})`);
process.exit(results.every((r) => r.status === 'ok') ? 0 : 1);
