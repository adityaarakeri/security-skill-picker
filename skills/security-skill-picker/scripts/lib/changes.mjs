import { execFileSync } from 'node:child_process';
import { dirname, normalize } from 'node:path';

export function changedPaths(root, ref) {
  const git = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (git('rev-parse', '--show-prefix') !== '\n') throw new Error('Run from the Git repository root');
  const base = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
  const tracked = git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--diff-filter=d',
    '--name-only', '-z', base, '--');
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z');
  const paths = new Set();
  for (const file of (tracked + untracked).split('\0').filter(Boolean)) {
    for (let path = normalize(file); path !== '.' && !paths.has(path); path = dirname(path)) {
      paths.add(path);
    }
  }
  return { base, paths };
}
