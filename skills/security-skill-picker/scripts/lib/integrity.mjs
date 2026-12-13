import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const OWNER_REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
const SHA = /^[0-9a-f]{40}$/;

/** True when a source can be pinned to a commit (plain GitHub owner/repo). */
export function isPinnable(source) {
  return OWNER_REPO.test(source) && !source.includes('..');
}

/**
 * Resolve the commit a GitHub repo's default branch points at right now.
 * @param {string} source owner/repo
 * @param {{run?: Function}} [deps] injectable for tests
 */
export async function resolveCommit(source, deps = {}) {
  if (!isPinnable(source)) return null;
  const run = deps.run ?? ((cmd, args) => execFileAsync(cmd, args, { timeout: 20_000 }));
  try {
    const { stdout } = await run('git', ['ls-remote', `https://github.com/${source}.git`, 'HEAD']);
    const sha = String(stdout).trim().split(/\s+/)[0];
    return SHA.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** Compare the reviewed working copy with the committed skill subtree. */
export async function collectReviewedFiles(dir) {
  const root = await realpath(dir);
  const out = [];
  await walk(root, '', out);
  return out;
}

async function walk(dir, prefix, out) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!prefix && entry.name === '.git') continue;
    if (entry.isDirectory()) {
      await walk(join(dir, entry.name), `${prefix}${entry.name}/`, out);
    } else if (entry.isFile()) {
      out.push({ path: `${prefix}${entry.name}`, contents: await readFile(join(dir, entry.name)) });
    } else throw new Error('Unexpected link or special file: ' + entry.name);
  }
}

// Snapshot paths are relative POSIX paths. Reject ambiguous or duplicate entries.
function checkedFiles(files) {
  const seen = new Set();
  return files.map(({ path, contents }) => {
    if (typeof path !== 'string' || seen.has(path) || /[\\\0]/.test(path)
      || path.split('/').some((p) => !p || p === '.' || p === '..' || p === '.git')) {
      throw new Error('Invalid or duplicate snapshot path');
    }
    seen.add(path);
    if (typeof contents !== 'string' && !Buffer.isBuffer(contents)) throw new Error('Invalid file contents');
    return { path, content: Buffer.from(contents) };
  });
}

/** Stable digest of a set of files. */
export function digestFiles(files) {
  const entries = checkedFiles(files)
    .map(({ path, content }) => ({ path: Buffer.from(path), content }))
    .sort((a, b) => Buffer.compare(a.path, b.path));
  const hash = createHash('sha256');
  for (const { path, content } of entries) {
    hash.update(path);
    hash.update('\0');
    hash.update(String(content.length));
    hash.update('\0');
    hash.update(content);
  }
  return hash.digest('hex');
}
