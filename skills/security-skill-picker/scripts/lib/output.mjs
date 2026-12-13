import { lstat, mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export async function ensureDirectory(dir) {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a real directory: ' + dir);
}

// Replace the directory entry so pre-existing links cannot redirect the write.
export async function writeOutput(path, text) {
  const dir = dirname(path);
  await ensureDirectory(dir);
  const tmp = join(dir, '.' + randomUUID());
  await writeFile(tmp, text, { flag: 'wx', mode: 0o600 });
  await rename(tmp, path);
}
