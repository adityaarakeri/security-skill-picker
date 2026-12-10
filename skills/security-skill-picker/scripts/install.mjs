#!/usr/bin/env node
// Install approved picks from plan.json: staged, pinned, checked against the skills.sh snapshot.
//
// Usage:
//   node install.mjs --plan .security-review/plan.json [--only <skill id>]... [--repo .]
//
// Options:
//   --only <id>          install just these picks (repeatable); default is every pick
//   --allow-unverified   install even if the skills.sh snapshot can't be fetched
//   --allow-unpinned     install picks that have no commit pin
//   --fixtures <file>    offline snapshots for tests
//
// Exit codes: 0 all installed, 1 something was refused or failed, 2 bad arguments.

import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createSkillsClient } from './lib/skills-api.mjs';
import { fixtureClient } from './lib/fixtures.mjs';
import { installPicks, writeLock } from './lib/install.mjs';

const { values } = parseArgs({
  options: {
    plan: { type: 'string', default: '.security-review/plan.json' },
    repo: { type: 'string', default: '.' },
    only: { type: 'string', multiple: true, default: [] },
    'allow-unverified': { type: 'boolean', default: false },
    'allow-unpinned': { type: 'boolean', default: false },
    fixtures: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log('Usage: node install.mjs --plan .security-review/plan.json [--only id]... [--repo .] [--allow-unverified] [--allow-unpinned]');
  process.exit(0);
}

const repoRoot = resolve(values.repo);
const plan = JSON.parse(await readFile(values.plan, 'utf8'));
let picks = plan.picks ?? [];
if (values.only.length) {
  const wanted = new Set(values.only);
  const unknown = values.only.filter((id) => !picks.some((p) => p.skill.id === id || p.skill.slug === id));
  if (unknown.length) {
    console.error(`Not in the plan: ${unknown.join(', ')}`);
    process.exit(2);
  }
  picks = picks.filter((p) => wanted.has(p.skill.id) || wanted.has(p.skill.slug));
}

const client = values.fixtures ? await fixtureClient(values.fixtures) : createSkillsClient();
const results = await installPicks({
  picks,
  repoRoot,
  client,
  allowUnverified: values['allow-unverified'],
  allowUnpinned: values['allow-unpinned'],
});
const lockFile = await writeLock(repoRoot, results);
await writeFile(join(repoRoot, '.security-review', 'install.json'), `${JSON.stringify(results, null, 2)}\n`);

for (const r of results) {
  let line;
  if (r.status === 'installed') line = `installed  ${r.name} (${r.capability}) at ${r.commit?.slice(0, 12) ?? 'unpinned'}, ${r.verification}`;
  else if (r.status === 'reused') line = `reused     ${r.name} (${r.capability}): ${r.reason}`;
  else line = `${r.status.padEnd(10)} ${r.id} (${r.capability}): ${r.reason}`;
  console.log(line);
}
console.log(`Lock: ${lockFile}`);
process.exit(results.every((r) => r.status === 'installed' || r.status === 'reused') ? 0 : 1);
