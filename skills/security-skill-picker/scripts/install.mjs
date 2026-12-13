#!/usr/bin/env node
// Install approved picks from plan.json: staged, pinned, checked against the skills.sh snapshot.
//
// Usage:
//   node install.mjs --plan .security-review/plan.json --sha256 <digest> [--only <skill id>]... [--repo .]
//
// Options:
//   --only <id>          install just these picks (repeatable); default is every pick
//
// Exit codes: 0 all installed, 1 something was refused or failed, 2 bad arguments.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { writeOutput } from './lib/output.mjs';
import { parseArgs } from 'node:util';
import { createSkillsClient } from './lib/skills-api.mjs';
import { installPicks, writeLock } from './lib/install.mjs';

const { values } = parseArgs({
  options: {
    sha256: { type: 'string' },
    plan: { type: 'string', default: '.security-review/plan.json' },
    repo: { type: 'string', default: '.' },
    only: { type: 'string', multiple: true, default: [] },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log('Usage: node install.mjs --plan plan.json --sha256 <approved plan digest> [--only id]...');
  process.exit(0);
}

const repoRoot = resolve(values.repo);
const raw = await readFile(values.plan);
if (createHash('sha256').update(raw).digest('hex') !== values.sha256) throw new Error('Missing or changed approved plan digest');
const plan = JSON.parse(raw);
if (!plan.policy?.fitChecked || plan.api?.includes('fixtures')) throw new Error('Cannot install a preview or fixture plan');
let picks = plan.picks ?? [];
if (values.only.length) {
  const wanted = new Set(values.only);
  const unknown = values.only.filter((id) => !picks.some((p) => p.skill.id === id));
  if (unknown.length) {
    console.error(`Not in the plan: ${unknown.join(', ')}`);
    process.exit(2);
  }
  picks = picks.filter((p) => wanted.has(p.skill.id));
}

const client = createSkillsClient();
const results = await installPicks({
  picks,
  repoRoot,
  client,
  minAuditAgeDays: plan.policy.minAuditAgeDays,
});
const lockFile = await writeLock(repoRoot, results);
await writeOutput(join(repoRoot, '.security-review', 'install.json'), `${JSON.stringify(results, null, 2)}\n`);

for (const r of results) {
  let line;
  if (r.status === 'installed') line = `installed  ${r.name} (${r.capability}) at ${r.commit?.slice(0, 12) ?? 'unpinned'}, ${r.verification}`;
  else if (r.status === 'reused') line = `reused     ${r.name} (${r.capability}): ${r.reason}`;
  else line = `${r.status.padEnd(10)} ${r.id} (${r.capability}): ${r.reason}`;
  console.log(line);
}
console.log(`Lock: ${lockFile}`);
process.exit(results.every((r) => r.status === 'installed' || r.status === 'reused') ? 0 : 1);
