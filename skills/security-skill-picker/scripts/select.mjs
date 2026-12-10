#!/usr/bin/env node
// Pick security review skills from skills.sh for a fingerprinted repo.
//
// Two stages, so Claude can judge fit before anything is ranked:
//   1. node select.mjs --profile .security-review/profile.json --candidates-out .security-review/candidates.json
//      (Claude reads candidates.json and writes .security-review/fit.json)
//   2. node select.mjs --profile .security-review/profile.json --fit .security-review/fit.json --out-dir .security-review
//
// Options:
//   --profile <file>       output of fingerprint.mjs (or --repo <dir> to fingerprint first)
//   --out-dir <dir>        write plan.json and plan.md here (default: print Markdown)
//   --candidates-out <f>   stage 1: write candidates with descriptions, then stop
//   --fit <file>           stage 2: {"reject": {"<skill id>": "reason"}} from Claude's fit check
//   --max <n> / --min <n>  pick limits (defaults 10 and 5)
//   --percentile <p>       install-count cut (default 90, i.e. top 10%)
//   --trust <owner>        trusted publisher (repeatable); also read from --trusted-file
//   --trusted-file <f>     JSON {"owners": [...]} (default .security-review/trusted-publishers.json if present)
//   --ignore-curated       don't treat skills.sh's curated first-party publishers as trusted
//   --min-audit-age <d>    block skills first audited fewer than d days ago (default 0, off)
//   --lock <file>          reuse verified skills from this lock (default .security-review/skills.lock.json)
//   --refresh              ignore the lock and pick everything again
//   --exclude <id>         skip a skill id, slug or source@slug (repeatable)
//   --force <cap>          treat a capability as present (repeatable)
//   --skip <cap>           ignore a capability (repeatable)
//   --allow-unaudited      let skills with no partner audit through (off by default)
//   --allow-unpinned       don't require a GitHub commit pin (off by default)
//   --fixtures <file>      offline mode for tests and demos

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadCatalog, DEFAULT_CATALOG_PATH } from './lib/catalog.mjs';
import { fingerprintRepo } from './lib/fingerprint.mjs';
import { buildPlan, collectCandidates } from './lib/select.mjs';
import { renderPlanMarkdown } from './lib/render.mjs';
import { createSkillsClient } from './lib/skills-api.mjs';
import { resolveCommit } from './lib/integrity.mjs';
import { fixtureClient } from './lib/fixtures.mjs';
import { verifyLock } from './lib/install.mjs';

const { values } = parseArgs({
  options: {
    profile: { type: 'string' },
    repo: { type: 'string' },
    'out-dir': { type: 'string' },
    'candidates-out': { type: 'string' },
    fit: { type: 'string' },
    catalog: { type: 'string', default: DEFAULT_CATALOG_PATH },
    max: { type: 'string', default: '10' },
    min: { type: 'string', default: '5' },
    percentile: { type: 'string', default: '90' },
    trust: { type: 'string', multiple: true, default: [] },
    'trusted-file': { type: 'string' },
    'ignore-curated': { type: 'boolean', default: false },
    'min-audit-age': { type: 'string', default: '0' },
    lock: { type: 'string' },
    refresh: { type: 'boolean', default: false },
    exclude: { type: 'string', multiple: true, default: [] },
    force: { type: 'string', multiple: true, default: [] },
    skip: { type: 'string', multiple: true, default: [] },
    'allow-unaudited': { type: 'boolean', default: false },
    'allow-unpinned': { type: 'boolean', default: false },
    fixtures: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || (!values.profile && !values.repo)) {
  console.log('Usage: node select.mjs (--profile profile.json | --repo .) [--candidates-out f | --fit f --out-dir d] [options]. See the header of this file for all options.');
  process.exit(values.help ? 0 : 2);
}

const catalog = loadCatalog(values.catalog);
const unknown = [...values.force, ...values.skip].filter((id) => !catalog.capabilities.some((c) => c.id === id));
if (unknown.length) {
  console.error(`Unknown capability id(s): ${unknown.join(', ')}. Known: ${catalog.capabilities.map((c) => c.id).join(', ')}`);
  process.exit(2);
}

const repoRoot = resolve(values.repo ?? '.');
const profile = values.profile
  ? JSON.parse(await readFile(values.profile, 'utf8'))
  : await fingerprintRepo(repoRoot, catalog);

const client = values.fixtures ? await fixtureClient(values.fixtures) : createSkillsClient();
const baseOptions = { exclude: values.exclude, force: values.force, skip: values.skip };

// Stage 1: candidates for the fit check.
if (values['candidates-out']) {
  const candidates = await collectCandidates({ profile, catalog, client, options: baseOptions });
  await mkdir(dirname(resolve(values['candidates-out'])), { recursive: true });
  await writeFile(values['candidates-out'], `${JSON.stringify(candidates, null, 2)}\n`);
  const n = candidates.capabilities.reduce((sum, c) => sum + c.candidates.length, 0);
  console.error(`Wrote ${values['candidates-out']}: ${n} candidates across ${candidates.capabilities.length} capabilities.`);
  process.exit(n === 0 && candidates.searchErrors.length > 0 ? 3 : 0);
}

// Stage 2: the plan.
const fit = values.fit ? JSON.parse(await readFile(values.fit, 'utf8')) : null;
const trusted = new Set(values.trust.map((o) => o.toLowerCase()));
const defaultTrusted = join(repoRoot, '.security-review', 'trusted-publishers.json');
const trustedFile = values['trusted-file'] ?? (existsSync(defaultTrusted) ? defaultTrusted : null);
if (trustedFile) {
  const t = JSON.parse(await readFile(trustedFile, 'utf8'));
  for (const o of t.owners ?? []) trusted.add(String(o).toLowerCase());
}
if (!values['ignore-curated'] && client.curatedOwners) {
  for (const o of await client.curatedOwners()) trusted.add(o);
}

let locked = [];
let lockProblems = [];
const lockPath = values.lock ?? join(repoRoot, '.security-review', 'skills.lock.json');
if (!values.refresh && existsSync(lockPath)) {
  const lockRepo = resolve(dirname(lockPath), '..');
  const statuses = await verifyLock(lockRepo);
  locked = statuses.filter((s) => s.status === 'ok');
  lockProblems = statuses.filter((s) => s.status !== 'ok');
}

const plan = await buildPlan({
  profile,
  catalog,
  client,
  resolveCommit: values.fixtures ? client.resolveCommit : (source) => resolveCommit(source),
  options: {
    ...baseOptions,
    maxPicks: toInt(values.max, 'max'),
    minPicks: toInt(values.min, 'min'),
    percentile: toInt(values.percentile, 'percentile'),
    minAuditAgeDays: toInt(values['min-audit-age'], 'min-audit-age'),
    allowUnaudited: values['allow-unaudited'],
    pinRequired: !values['allow-unpinned'],
    trustedOwners: trusted,
    fit,
    locked,
    lockProblems,
  },
});

const md = renderPlanMarkdown(plan);
if (values['out-dir']) {
  const dir = resolve(values['out-dir']);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'plan.json'), `${JSON.stringify(plan, null, 2)}\n`);
  await writeFile(join(dir, 'plan.md'), md);
  const reused = plan.picks.filter((p) => p.role === 'locked').length;
  console.error(`Wrote ${join(dir, 'plan.json')} and plan.md (${plan.picks.length} picks${reused ? `, ${reused} reused` : ''}).`);
} else {
  process.stdout.write(md);
}
if (plan.picks.length === 0 && plan.searchErrors.length > 0) process.exit(3);

function toInt(v, name) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n < 0) {
    console.error(`--${name} must be a non-negative integer`);
    process.exit(2);
  }
  return n;
}
