#!/usr/bin/env node
// Scan a repository and print which security-relevant capabilities it has.
//
// Usage: node fingerprint.mjs [repo-dir] [--changed-since <ref>] [--out profile.json] [--catalog path]

import { resolve } from 'node:path';
import { writeOutput } from './lib/output.mjs';
import { parseArgs } from 'node:util';
import { loadCatalog, DEFAULT_CATALOG_PATH } from './lib/catalog.mjs';
import { fingerprintRepo } from './lib/fingerprint.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'changed-since': { type: 'string' },
    out: { type: 'string' },
    catalog: { type: 'string', default: DEFAULT_CATALOG_PATH },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log('Usage: node fingerprint.mjs [repo-dir] [--changed-since <ref>] [--out profile.json] [--catalog capabilities.json]');
  process.exit(0);
}

const root = resolve(positionals[0] ?? '.');
const catalog = loadCatalog(values.catalog);
const profile = await fingerprintRepo(root, catalog, { changedSince: values['changed-since'] });
if (profile.partial) console.error('Partial scan of changed files only. Run a full scan before planning.');
const json = `${JSON.stringify(profile, null, 2)}\n`;

if (values.out) {
  await writeOutput(values.out, json);
  const present = Object.entries(profile.capabilities).filter(([, c]) => c.present);
  console.error(`Wrote ${values.out}`);
  console.error(`Scanned ${profile.stats.filesSeen} files${profile.stats.truncated ? ' (truncated, repo is large)' : ''}.`);
  console.error(`Present: ${present.map(([id, c]) => `${id}${c.strength === 'weak' ? '?' : ''}`).join(', ') || 'none'}`);
} else {
  process.stdout.write(json);
}
