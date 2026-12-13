import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';
import { fingerprintRepo } from '../skills/security-skill-picker/scripts/lib/fingerprint.mjs';
import { buildPlan, collectCandidates, parseDescription, firstAuditAgeDays } from '../skills/security-skill-picker/scripts/lib/select.mjs';
import { fixtureClient } from '../skills/security-skill-picker/scripts/lib/fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repos = join(here, 'fixtures', 'repos');
const fixturesPath = join(here, 'fixtures', 'skills-sh.json');
const catalog = loadCatalog();
const NOW = Date.parse('2026-12-09T00:00:00Z');

async function plan(repo, options = {}, clientOverride) {
  const profile = await fingerprintRepo(join(repos, repo), catalog);
  const client = clientOverride ?? (await fixtureClient(fixturesPath));
  return buildPlan({ profile, catalog, client, resolveCommit: client.resolveCommit, options: { now: NOW, ...options } });
}

test('a reject-only file cannot authorize selection', async () => {
  await assert.rejects(plan('node-sql-api', { fit: { reject: {} } }), /fit.accept/);
});

test('fit check stage 1 lists candidates with descriptions from the snapshot', async () => {
  const profile = await fingerprintRepo(join(repos, 'node-sql-api'), catalog);
  const client = await fixtureClient(fixturesPath);
  const out = await collectCandidates({ profile, catalog, client });
  const authn = out.capabilities.find((c) => c.capability === 'authn-authz');
  const owasp = authn.candidates.find((c) => c.id === 'example-org/owasp/owasp-review');
  assert.equal(owasp.description, 'General OWASP Top 10 review for Django apps.');
  assert.ok(authn.candidates.length <= 12);
  assert.ok(authn.stack.length > 0);
});

test('description parser handles plain, quoted and folded values', () => {
  assert.equal(parseDescription('---\nname: a\ndescription: Plain text.\n---\n'), 'Plain text.');
  assert.equal(parseDescription('---\ndescription: "Quoted"\n---\n'), 'Quoted');
  assert.equal(parseDescription('---\ndescription: |\n  line one\n  line two\nother: x\n---\n'), 'line one line two');
  assert.equal(parseDescription('no frontmatter'), null);
});

test('trusted publishers go first and are included from the top quartile', async () => {
  const plain = await plan('monorepo');
  assert.notEqual(plain.picks.find((p) => p.capability === 'graphql').skill.id, 'trusted-org/gql/gql-review');
  const trusted = await plan('monorepo', { trustedOwners: ['trusted-org'] });
  const gql = trusted.picks.find((p) => p.capability === 'graphql');
  assert.equal(gql.skill.id, 'trusted-org/gql/gql-review');
  assert.equal(gql.skill.trustedPublisher, true);
  assert.ok(gql.notes.some((n) => n.includes('trusted')));
});

test('curated owners come from the client', async () => {
  const client = await fixtureClient(fixturesPath);
  assert.deepEqual(await client.curatedOwners(), ['trusted-org']);
});

test('minimum audit age blocks brand new skills; otherwise they get a note', async () => {
  const noted = await plan('monorepo');
  const pay = noted.picks.find((p) => p.capability === 'payments-webhooks');
  assert.equal(pay.skill.id, 'fresh-org/hooks/hook-guard');
  assert.ok(pay.notes.some((n) => n.includes('first audited only 3 days ago')));
  const strict = await plan('monorepo', { minAuditAgeDays: 7 });
  assert.notEqual(strict.picks.find((p) => p.capability === 'payments-webhooks').skill.id, 'fresh-org/hooks/hook-guard');
  assert.ok(strict.blockedByAudit.some((b) => b.id === 'fresh-org/hooks/hook-guard' && /under the 7 day minimum/.test(b.reason)));
  assert.equal(firstAuditAgeDays({ audits: [] }, NOW), null);
});

test('monorepo picks are scoped to the packages that need them', async () => {
  const p = await plan('monorepo');
  assert.equal(p.monorepo, true);
  const scope = (cap) => p.picks.find((x) => x.capability === cap)?.scope;
  assert.deepEqual(scope('graphql'), ['services/billing']);
  assert.deepEqual(scope('electron'), ['apps/desktop']);
});

test('repository lock entries never supply a pick', async () => {
  const locked = [{ name: 'db-guard', capability: 'sql', id: 'fake', source: 'good-org/db', slug: 'db-guard',
    status: 'ok', verification: 'unverified', commit: null }];
  const p = await plan('node-sql-api', { locked });
  assert.ok(p.picks.every((x) => x.role !== 'locked' && x.skill.id !== 'fake'));
});

test('fit decisions are scoped, ordered and limited to the twelve shown, without searching twice', async () => {
  const profile = { repo: 'example', capabilities: { sql: { present: true }, api: { present: true } } };
  const catalog = { capabilities: ['sql', 'api'].map((id) => ({ id, queries: [id] })) };
  const pool = Array.from({ length: 13 }, (_, i) => ({ source: 'org/repo', slug: 's' + i, id: 's' + i, installs: 100 - i }));
  let reads = 0;
  const client = {
    search: async () => pool,
    snapshot: async () => {
      reads++;
      return { files: [{ path: 'SKILL.md', contents: '---\ndescription: Review\n---' }] };
    },
    audit: async () => ({ status: 'pass' }),
  };
  const candidates = await collectCandidates({ profile, catalog, client });
  assert.equal(reads, 12);
  client.search = async () => assert.fail('unexpected search');
  const build = (accept) => buildPlan({ profile, catalog, client, resolveCommit: async () => 'a'.repeat(40),
    options: { candidates, fit: { accept } } });
  assert.equal((await build({ sql: [] })).picks.length, 0);
  await assert.rejects(build({ sql: ['s12'] }), /unseen/);
  const reviewed = await build({ sql: ['s11', 's0'], api: ['s0'] });
  assert.deepEqual(reviewed.picks.map((p) => p.skill.id), ['s11', 's0']);
  assert.equal(reviewed.policy.fitChecked, true);
  assert.ok(reviewed.picks.every((p) => p.snapshotDigest.length === 64));
  candidates.capabilities[0].candidates[0].description = null;
  assert.equal((await build({ sql: ['s0'] })).picks.length, 0);
});
