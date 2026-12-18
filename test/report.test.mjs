import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'picker-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'plan.json');
  const pick = { capability: 'sql', skill: { id: 'private-id' }, audit: { status: 'warn' }, pin: null };
  const plan = {
    tool: 'security-skill-picker', schema: 3, policy: { fitChecked: false },
    picks: [pick, pick], skipped: [{ capability: 'secrets', reason: '<private>' }],
    overCap: [], searchErrors: [], blockedByAudit: [],
  };
  writeFileSync(file, JSON.stringify(plan));
  const run = (...args) => spawnSync(process.execPath,
    ['skills/security-skill-picker/scripts/report.mjs', '--plan', file, ...args], { encoding: 'utf8' });
  return { run, file, plan, dir };
}

test('summary keeps untrusted text private and counts distinct capabilities', t => {
  const { run } = fixture(t);
  const result = run();
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Preview only · 2 picks · 1 capability with picks · 1 gap/);
  assert.match(result.stdout, /check audit/);
  assert.doesNotMatch(result.stdout, /private/);
});

test('previous plan comparison tracks new gaps and changed selections', t => {
  const { run, plan, dir } = fixture(t);
  const previous = join(dir, 'previous.json');
  plan.picks[0].skill.id = 'other-private-id';
  plan.skipped = [];
  writeFileSync(previous, JSON.stringify(plan));
  const result = run('--format', 'json', '--compare', previous);
  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stdout, /private/);
  const data = JSON.parse(result.stdout);
  assert.equal(data.previous.gaps, 0);
  assert.equal(data.current.gaps, 1);
  assert.equal(data.capabilities.find(c => c.id === 'sql').changed, true);
  assert.equal(data.capabilities.find(c => c.id === 'secrets').previous, 'absent');
});

test('invalid plans and symlink inputs fail without reflecting their contents', t => {
  const { run, plan, file, dir } = fixture(t);
  const link = join(dir, 'linked');
  symlinkSync(file, link);
  assert.equal(run('--compare', link).status, 1);
  plan.picks[0].capability = '<private>';
  writeFileSync(file, JSON.stringify(plan));
  const result = run();
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.doesNotMatch(result.stderr, /private/);
});
