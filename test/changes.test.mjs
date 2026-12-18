import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('partial scan includes staged, unstaged and new files, skips links and cannot authorize planning', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'picker-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd });
  const write = (file, text = '') => writeFileSync(join(cwd, file), text);
  git('init', '-q');
  write('.gitignore', 'ignored.js\n');
  for (const name of ['Dockerfile', 'delete.js', 'a.js', 'b.js']) write(name);
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base');
  write('a.js', '1');
  git('add', 'a.js');
  write('b.js', '2');
  write('ignored.js');
  rmSync(join(cwd, 'delete.js'));
  mkdirSync(join(cwd, 'new folder'));
  write('new folder/package.json', '{"dependencies":{"pg":"1"}}');
  symlinkSync('Dockerfile', join(cwd, 'link.js'));
  const run = (script, ...args) => spawnSync(process.execPath, [
    join(import.meta.dirname, '../skills/security-skill-picker/scripts', script + '.mjs'), ...args,
  ], { cwd, encoding: 'utf8' });
  const scan = run('fingerprint', '--changed-since', 'HEAD');
  assert.equal(scan.status, 0, scan.stderr);
  const profile = JSON.parse(scan.stdout);
  assert.equal(profile.partial, true);
  assert.equal(profile.stats.filesSeen, 3);
  assert.equal(profile.capabilities.sql.present, true);
  assert.equal(profile.capabilities.containers.present, false);
  write('profile.json', scan.stdout);
  assert.equal(run('select', '--profile', 'profile.json').status, 2);
  assert.notEqual(run('fingerprint', '--changed-since', 'unknown-ref').status, 0);
});
