import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';
import { fingerprintRepo } from '../skills/security-skill-picker/scripts/lib/fingerprint.mjs';
import { buildPlan, percentileThreshold, installCommand } from '../skills/security-skill-picker/scripts/lib/select.mjs';
import { normalizeSkill, summarizeAudits } from '../skills/security-skill-picker/scripts/lib/skills-api.mjs';
import { fixtureClient } from '../skills/security-skill-picker/scripts/lib/fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repos = join(here, 'fixtures', 'repos');
const catalog = loadCatalog();
const fixturesPath = join(here, 'fixtures', 'skills-sh.json');

async function planFor(repo, options) {
  const profile = await fingerprintRepo(join(repos, repo), catalog);
  const client = await fixtureClient(fixturesPath);
  return buildPlan({ profile, catalog, client, resolveCommit: client.resolveCommit, options });
}

test('percentile uses nearest rank', () => {
  assert.equal(percentileThreshold([], 90), 0);
  assert.equal(percentileThreshold([5], 90), 5);
  assert.equal(percentileThreshold([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  assert.equal(percentileThreshold([3, 1, 2], 90), 3);
});

test('SQL repo gets a SQL skill, failing audit is blocked, fork is ignored', async () => {
  const plan = await planFor('node-sql-api');
  const sql = plan.picks.find((p) => p.capability === 'sql');
  assert.ok(sql, 'expected a SQL pick');
  assert.equal(sql.skill.id, 'good-org/db/db-guard');
  assert.equal(sql.audit.status, 'warn');
  assert.ok(plan.blockedByAudit.some((b) => b.id === 'bad-org/sqli/sqli-scanner'));
  assert.ok(!plan.picks.some((p) => p.skill.id.startsWith('fork/')));
});

test('a skill shared by two capabilities goes to the higher priority one', async () => {
  const plan = await planFor('node-sql-api');
  const owners = plan.picks.filter((p) => p.skill.id === 'example-org/owasp/owasp-review');
  assert.equal(owners.length, 1);
  assert.equal(owners[0].capability, 'authn-authz');
  assert.ok(plan.picks.some((p) => p.capability === 'web-api'));
});

test('repo without SQL never gets a SQL skill', async () => {
  const plan = await planFor('python-no-sql');
  assert.ok(!plan.picks.some((p) => p.capability === 'sql'));
  assert.ok(plan.notDetected.some((n) => n.capability === 'sql'));
});

test('pick cap is respected and the rest is reported', async () => {
  const plan = await planFor('node-sql-api', { maxPicks: 3, minPicks: 3 });
  assert.equal(plan.picks.length, 3);
  assert.ok(plan.overCap.length > 0);
  assert.deepEqual(plan.picks.map((p) => p.capability), ['secrets', 'dependencies', 'authn-authz']);
});

test('small repos are topped up toward the minimum with runner-ups', async () => {
  const plan = await planFor('terraform-only', { minPicks: 5 });
  const caps = new Set(plan.picks.map((p) => p.capability));
  assert.deepEqual([...caps].sort(), ['iac', 'secrets']);
  assert.ok(plan.picks.length > 2);
  assert.ok(plan.picks.some((p) => p.role === 'runner-up'));
  for (const p of plan.picks) assert.ok(p.ranking.inTopDecile);
});

test('--skip and --force change what is reviewed', async () => {
  const plan = await planFor('python-no-sql', { force: ['sql'], skip: ['secrets'] });
  assert.ok(plan.picks.some((p) => p.capability === 'sql' && p.notes.some((n) => n.includes('forced'))));
  assert.ok(!plan.picks.some((p) => p.capability === 'secrets'));
});

test('--exclude moves the next skill up', async () => {
  const plan = await planFor('node-sql-api', { exclude: ['good-org/db/db-guard'] });
  const sql = plan.picks.find((p) => p.capability === 'sql');
  assert.notEqual(sql.skill.id, 'good-org/db/db-guard');
});

test('entries with shell metacharacters are dropped', () => {
  assert.equal(normalizeSkill({ id: 'a/b;rm/c', name: 'c', source: 'a/b;rm', installs: 5 }), null);
  const ok = normalizeSkill({ id: 'a/b/c', name: 'c', source: 'a/b', installs: 5 });
  assert.equal(installCommand(ok), "npx skills add 'a/b' --skill 'c' --agent claude-code -y");
  assert.equal(installCommand(ok, 'abc123'), "npx skills add 'a/b@abc123' --skill 'c' --agent claude-code -y");
});

test('audit summary: fail beats warn, medium risk counts as warn', () => {
  assert.equal(summarizeAudits([]).status, 'unaudited');
  assert.equal(summarizeAudits([{ status: 'pass', riskLevel: 'LOW' }]).status, 'pass');
  assert.equal(summarizeAudits([{ status: 'pass', riskLevel: 'MEDIUM' }]).status, 'warn');
  assert.equal(summarizeAudits([{ status: 'warn' }, { status: 'fail' }]).status, 'fail');
});

test('unaudited skills are blocked by default and allowed on request', async () => {
  const strict = await planFor('node-sql-api');
  assert.ok(strict.blockedByAudit.some((b) => b.id === 'new-org/fresh/fresh-secrets' && b.reason === 'no partner audit yet'));
  assert.notEqual(strict.picks.find((p) => p.capability === 'secrets').skill.id, 'new-org/fresh/fresh-secrets');
  const loose = await planFor('node-sql-api', { allowUnaudited: true });
  assert.equal(loose.picks.find((p) => p.capability === 'secrets').skill.id, 'new-org/fresh/fresh-secrets');
});

test('skills that cannot be pinned to a commit are blocked', async () => {
  const plan = await planFor('node-sql-api');
  assert.ok(plan.blockedByAudit.some((b) => b.id === 'example.com/docker-hardening' && /pinned/.test(b.reason)));
  for (const p of plan.picks) {
    assert.match(p.pin.commit, /^[0-9a-f]{40}$/);
    assert.ok(p.install.includes(`@${p.pin.commit}`));
  }
});

test('a pick whose commit cannot be resolved is blocked', async () => {
  const profile = await fingerprintRepo(join(repos, 'node-sql-api'), catalog);
  const client = await fixtureClient(fixturesPath);
  const plan = await buildPlan({ profile, catalog, client, resolveCommit: async () => null });
  assert.equal(plan.picks.length, 0);
  assert.ok(plan.blockedByAudit.some((b) => b.reason === 'could not resolve a commit to pin'));
});

test('agent config and native code get their own skills', async () => {
  const agent = await planFor('llm-agent');
  assert.ok(agent.picks.some((p) => p.capability === 'agent-config'));
  const native = await planFor('native-lib');
  assert.ok(native.picks.some((p) => p.capability === 'memory-safety'));
});
