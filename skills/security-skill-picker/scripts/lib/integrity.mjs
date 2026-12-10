import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Same exclusions the `skills` CLI applies before hashing. */
const EXCLUDE_FILES = new Set(['metadata.json']);
const EXCLUDE_DIRS = new Set(['.git', '__pycache__', '__pypackages__']);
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

/** Read every file in an installed skill folder, following the folder symlink the CLI may create. */
export async function collectInstalledFiles(dir) {
  const root = await realpath(dir);
  const out = [];
  await walk(root, '', out);
  return out;
}

async function walk(dir, prefix, out) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      await walk(join(dir, entry.name), `${prefix}${entry.name}/`, out);
    } else if (entry.isFile()) {
      if (EXCLUDE_FILES.has(entry.name)) continue;
      out.push({ path: `${prefix}${entry.name}`, contents: await readFile(join(dir, entry.name)) });
    }
    // Symlinks inside a skill are ignored on purpose: they could point anywhere.
  }
}

function normalize(contents) {
  const buf = Buffer.isBuffer(contents) ? contents : Buffer.from(String(contents), 'utf8');
  if (buf.includes(0) || !buf.includes('\r\n')) return buf;
  return Buffer.from(buf.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/** Stable digest of a set of files, for the lock file. */
export function digestFiles(files) {
  const entries = files
    .filter((f) => !isExcludedPath(f.path))
    .map((f) => ({ path: Buffer.from(f.path.split('\\').join('/'), 'utf8'), content: normalize(f.contents) }))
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

function isExcludedPath(path) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.some((part, i) => (i === parts.length - 1 ? EXCLUDE_FILES.has(part) : EXCLUDE_DIRS.has(part)));
}

/**
 * Compare installed files with the skills.sh snapshot, file by file.
 * Comparing files directly means we don't depend on how skills.sh computes its own hash.
 */
export function compareWithSnapshot(installed, snapshotFiles) {
  const want = new Map(snapshotFiles.filter((f) => !isExcludedPath(f.path)).map((f) => [f.path.split('\\').join('/'), sha256(normalize(f.contents))]));
  const have = new Map(installed.filter((f) => !isExcludedPath(f.path)).map((f) => [f.path, sha256(normalize(f.contents))]));
  const missing = [...want.keys()].filter((p) => !have.has(p));
  const extra = [...have.keys()].filter((p) => !want.has(p));
  const changed = [...want.keys()].filter((p) => have.has(p) && have.get(p) !== want.get(p));
  return { match: missing.length === 0 && extra.length === 0 && changed.length === 0, missing, extra, changed };
}
