import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';
import { fingerprintRepo } from '../skills/security-skill-picker/scripts/lib/fingerprint.mjs';
import { buildPlan, collectCandidates, parseDescription, firstAuditAgeDays } from '../skills/security-skill-picker/scripts/lib/select.mjs';
import { fixtureClient } from '../skills/security-skill-picker/scripts/lib/fixtures.mjs';
import { installPicks } from '../skills/security-skill-picker/scripts/lib/install.mjs';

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

test('fit check: rejected skills are removed before the percentile is computed', async () => {
  const before = await plan('node-sql-api');
  assert.equal(before.picks.find((p) => p.capability === 'authn-authz').skill.id, 'example-org/owasp/owasp-review');
  const after = await plan('node-sql-api', { fit: { reject: { 'example-org/owasp/owasp-review': 'Django only; this is Express' } } });
  const authn = after.picks.find((p) => p.capability === 'authn-authz');
  assert.notEqual(authn.skill.id, 'example-org/owasp/owasp-review');
  // With the 90K outlier gone, the cut is computed among the skills that fit, so the new pick is inside it.
  assert.equal(authn.ranking.inTopDecile, true);
  assert.ok(after.fitRejected.some((r) => r.id === 'example-org/owasp/owasp-review' && r.reason.startsWith('Django')));
  assert.equal(after.policy.fitChecked, true);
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

test('verified skills from an earlier run are reused without searching', async () => {
  const client = await fixtureClient(fixturesPath);
  const counted = () => {
    const c = { ...client, searches: 0 };
    c.search = async (...a) => { c.searches += 1; return client.search(...a); };
    return c;
  };
  const locked = [{ name: 'db-guard', capability: 'sql', id: 'good-org/db/db-guard', source: 'good-org/db', slug: 'db-guard', commit: '1'.repeat(40), path: '.claude/skills/db-guard', status: 'ok' }];
  const withLock = counted();
  const p = await plan('node-sql-api', { locked }, withLock);
  const fresh = counted();
  await plan('node-sql-api', {}, fresh);

  const sql = p.picks.find((x) => x.capability === 'sql');
  assert.equal(sql.role, 'locked');
  assert.equal(sql.install, null);
  const sqlQueries = catalog.capabilities.find((c) => c.id === 'sql').queries.length;
  assert.equal(fresh.searches - withLock.searches, sqlQueries, 'the reused capability was not searched');

  const [r] = await installPicks({ picks: [sql], repoRoot: '/nonexistent', client });
  assert.equal(r.status, 'reused');
});

test('a reused skill whose audit now fails is dropped and reported', async () => {
  const locked = [{ name: 'sqli-scanner', capability: 'sql', id: 'bad-org/sqli/sqli-scanner', source: 'bad-org/sqli', slug: 'sqli-scanner', commit: '2'.repeat(40), path: 'x', status: 'ok' }];
  const p = await plan('node-sql-api', { locked, lockProblems: [{ name: 'other', capability: 'ci-cd', status: 'changed' }] });
  assert.notEqual(p.picks.find((x) => x.capability === 'sql').role, 'locked');
  assert.ok(p.lockIssues.some((l) => l.name === 'sqli-scanner' && /audit now fails/.test(l.issue)));
  assert.ok(p.lockIssues.some((l) => l.name === 'other' && /changed/.test(l.issue)));
});
