import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile, appendFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareReview } from '../skills/security-skill-picker/scripts/lib/review.mjs';
import { fingerprintRepo } from '../skills/security-skill-picker/scripts/lib/fingerprint.mjs';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { digestFiles } from '../skills/security-skill-picker/scripts/lib/integrity.mjs';

const SNAPSHOT = [
  { path: 'SKILL.md', contents: '---\nname: db-guard\ndescription: test\n---\nReview SQL.\n' },
  { path: 'checklist.md', contents: '- parameterize\n' },
];

const pick = { skill: { id: 'good-org/db/db-guard', source: 'good-org/db', slug: 'db-guard' } };

async function scratch() {
  const root = await mkdtemp(join(tmpdir(), 'ssp-test-'));
  const repo = join(root, 'repo');
  await mkdir(repo);
  return { root, repo };
}

test('CLI ignores repository policy, binds approval to plan bytes and refuses fixture reviews', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const { root, repo } = await scratch();
  t.after(() => rm(root, { recursive: true, force: true }));
  const scripts = join(import.meta.dirname, '../skills/security-skill-picker/scripts');
  const fixture = join(import.meta.dirname, 'fixtures/skills-sh.json');
  const dir = join(repo, '.security-review');
  await mkdir(dir);
  await writeFile(join(dir, 'trusted-publishers.json'), '{"owners":["untrusted"]}');
  await writeFile(join(dir, 'skills.lock.json'), 'invalid preexisting lock');
  await writeFile(join(repo, 'package.json'), '{"dependencies":{"pg":"1"}}');
  const select = (...args) => execFileSync(process.execPath, [
    join(scripts, 'select.mjs'), '--repo', repo, '--fixtures', fixture, ...args,
  ], { cwd: repo, stdio: 'pipe' });
  select('--candidates-out', 'candidates.json');
  await writeFile(join(repo, 'fit.json'), JSON.stringify({ accept: { sql: [pick.skill.id] } }));
  select('--candidates', 'candidates.json', '--fit', 'fit.json', '--out-dir', dir);
  const file = join(dir, 'plan.json');
  const raw = await readFile(file);
  const plan = JSON.parse(raw);
  assert.deepEqual(plan.policy.trustedOwners, ['trusted-org']);
  assert.deepEqual(plan.picks.map((p) => p.skill.id), [pick.skill.id]);
  const digest = createHash('sha256').update(raw).digest('hex');
  const prepare = () => spawnSync(process.execPath, [
    join(scripts, 'prepare-review.mjs'), '--sha256', digest,
  ], { cwd: repo, encoding: 'utf8' });
  assert.match(prepare().stderr, /fixture plan/);
  await appendFile(file, ' ');
  assert.match(prepare().stderr, /changed approved plan digest/);
});

test('snapshot digests include metadata and reject duplicate and ambiguous paths', () => {
  assert.notEqual(digestFiles(SNAPSHOT), digestFiles([...SNAPSHOT, { path: 'metadata.json', contents: '{}' }]));
  for (const path of ['SKILL.md', '../file', '/absolute', 'a\\b', 'a//b']) {
    assert.throws(() => digestFiles([...SNAPSHOT, { path, contents: 'test' }]), /Invalid or duplicate/);
  }
});

async function setup(t, capability = 'sql') {
  const { root, repo } = await scratch();
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'upstream', 'skills', 'db-guard');
  await mkdir(directory, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: join(root, 'upstream'), encoding: 'utf8' }).trim();
  git('init', '-q');
  git('remote', 'add', 'origin', 'https://github.com/good-org/db.git');
  for (const f of SNAPSHOT) await writeFile(join(directory, f.path), f.contents);
  git('add', 'skills');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  await writeFile(join(repo, 'db.js'), 'const token = "credential-canary";\nconst query = "SELECT id FROM accounts";');
  await writeFile(join(repo, 'safe.js'), 'const query = "SELECT id FROM users";');
  await writeFile(join(repo, '.env'), 'TOKEN=another-canary');
  const profile = await fingerprintRepo(repo, loadCatalog());
  const { scopes, evidence } = profile.capabilities[capability];
  const audit = { status: 'pass', highestRisk: 'LOW' };
  const plan = { schema: 3, repo: profile.repo, policy: { fitChecked: true, pinRequired: true }, picks: [{
    ...pick, capability, scope: scopes, detection: { evidence }, audit, pin: { commit, ref: 'good-org/db@' + commit },
  }] };
  const raw = JSON.stringify(plan);
  const client = { audit: async () => audit, snapshot: async () => ({ files: SNAPSHOT }) };
  return { raw, sha256: createHash('sha256').update(raw).digest('hex'), approved: pick.skill.id + '@' + commit, directory, repo, client };
}

test('review reads committed local guidance, excludes sensitive files and writes nothing', async (t) => {
  const args = await setup(t);
  const packet = await prepareReview(args);
  assert.equal(packet.digest, digestFiles(SNAPSHOT));
  assert.equal(packet.guidance[0].text, SNAPSHOT[0].contents);
  assert.ok(!JSON.stringify(packet).includes('canary'));
  assert.deepEqual(packet.excerpts.map((x) => x.path), ['safe.js']);
  const { readdir } = await import('node:fs/promises');
  assert.deepEqual((await readdir(args.repo)).sort(), ['.env', 'db.js', 'safe.js']);
});

test('secret reviews provide locations without snippets or credential prefixes', async (t) => {
  const packet = await prepareReview(await setup(t, 'secrets'));
  assert.deepEqual(packet.excerpts, []);
  assert.ok(packet.evidence.some((e) => e.detail === '.env'));
  assert.ok(!JSON.stringify(packet).includes('credential-canary'));
});

test('independent approval, external directory, exact commit and clean files are required', async (t) => {
  const args = await setup(t);
  await assert.rejects(prepareReview({ ...args, approved: undefined }), /independently/);
  await assert.rejects(prepareReview({ ...args, directory: args.repo }), /outside/);
  await assert.rejects(prepareReview({ ...args, approved: args.approved + '0' }), /independently/);
  await appendFile(join(args.directory, 'SKILL.md'), 'changed');
  await assert.rejects(prepareReview(args), /differs/);
});

test('rejects symlinks inside a reviewed copy', async (t) => {
  const args = await setup(t);
  await symlink(join(args.repo, '.env'), join(args.directory, 'other'));
  await assert.rejects(prepareReview(args), /link/);
});

test('refuses failed or changed audits and missing or altered snapshots', async (t) => {
  const args = await setup(t);
  for (const status of ['unknown', 'unaudited', 'fail', 'warn']) {
    await assert.rejects(prepareReview({ ...args, client: { audit: async () => ({ status }) } }), /Audit changed/);
  }
  for (const snapshot of [null, { files: [...SNAPSHOT, { path: 'extra.md', contents: 'injected' }] }]) {
    await assert.rejects(prepareReview({ ...args, client: { ...args.client, snapshot: async () => snapshot } }), /Snapshot/);
  }
});

test('a different publisher cannot use an otherwise identical checkout', async (t) => {
  const args = await setup(t);
  execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/other/db.git'], { cwd: args.directory });
  await assert.rejects(prepareReview(args), /origin differs/);
});

test('changed scope and stale evidence require a new plan', async (t) => {
  const args = await setup(t);
  await writeFile(join(args.repo, 'new.js'), 'const q = "SELECT title FROM books";');
  await assert.rejects(prepareReview(args), /Scope or evidence changed/);
});

test('fixture flags, loose policies and changed plan bytes cannot authorize review', async (t) => {
  const args = await setup(t);
  await assert.rejects(prepareReview({ ...args, raw: args.raw + ' ' }), /digest/);
  for (const policy of [{ pinRequired: false }, { allowUnaudited: true }, { fitChecked: false }]) {
    const plan = JSON.parse(args.raw);
    Object.assign(plan.policy, policy);
    const raw = JSON.stringify(plan);
    await assert.rejects(prepareReview({ ...args, raw, sha256: createHash('sha256').update(raw).digest('hex') }), /preview/);
  }
});
