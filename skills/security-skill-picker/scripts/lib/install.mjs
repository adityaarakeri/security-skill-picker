import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile, access, lstat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { ensureDirectory, writeOutput } from './output.mjs';
import { firstAuditAgeDays } from './select.mjs';
import { isPinnable, collectInstalledFiles, compareWithSnapshot, digestFiles } from './integrity.mjs';

const execFileAsync = promisify(execFile);

/** The `skills` CLI version we install with. Pinned, because the installer is part of the supply chain too. */
export const DEFAULT_SKILLS_CLI_VERSION = '1.10.1';

/** Run the pinned `skills` CLI and return its stdout. */
export function defaultRunCli(args, { cwd }) {
  const version = process.env.SKILLS_CLI_VERSION || DEFAULT_SKILLS_CLI_VERSION;
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return execFileAsync(npx, ['-y', `skills@${version}`, ...args], {
    cwd,
    timeout: 180_000,
    maxBuffer: 16 * 1024 * 1024,
    shell: process.platform === 'win32',
  }).then((r) => r.stdout);
}

export async function installPicks({ picks, repoRoot, client, runCli = defaultRunCli, minAuditAgeDays = 0, tmpRoot = tmpdir() }) {
  const results = [];
  for (const pick of picks) {
    const base = { capability: pick.capability, id: pick.skill.id, slug: pick.skill.slug, source: pick.skill.source, commit: pick.pin?.commit ?? null };
    const { source, slug, commit } = base;
    const ref = source + '@' + commit;
    if (!isPinnable(source) || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(slug)
      || !/^[0-9a-f]{40}$/.test(commit) || pick.pin?.ref !== ref || pick.role === 'locked'
      || !/^[a-f0-9]{64}$/.test(pick.snapshotDigest)) {
      results.push({ ...base, status: 'refused', reason: 'invalid source, slug, commit pin or reviewed snapshot' });
      continue;
    }
    const addArgs = ['add', ref, '--skill', pick.skill.slug, '--agent', 'claude-code', '-y', '--json'];
    let stageDir;
    try {
      const audit = await client.audit(source, slug);
      const age = firstAuditAgeDays(audit, Date.now());
      if (!['pass', 'warn'].includes(audit.status) || audit.status !== pick.audit?.status
        || (minAuditAgeDays > 0 && (age === null || age < minAuditAgeDays))) {
        results.push({ ...base, status: 'refused', reason: 'audit changed, unavailable or below minimum age' });
        continue;
      }
      const snap = await client.snapshot(source, slug);
      if (!snap?.files?.some((f) => f.path === 'SKILL.md') || digestFiles(snap.files) !== pick.snapshotDigest) {
        results.push({ ...base, status: 'refused', reason: 'reviewed snapshot changed or unavailable' });
        continue;
      }
      await ensureDirectory(join(repoRoot, '.security-review'));
      const parent = join(repoRoot, '.security-review', 'skills');
      await ensureDirectory(parent);
      const dest = join(parent, pick.snapshotDigest);
      const existing = await lstat(dest).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
        return null;
      });
      if (existing && !existing.isDirectory()) throw new Error('Unexpected cache link or file');
      // Only run the CLI in an empty temporary project.
      stageDir = await mkdtemp(join(tmpRoot, 'ssp-stage-'));
      await mkdir(join(stageDir, '.claude'));
      const staged = await addAndRead(runCli, addArgs, stageDir);
      const files = await collectInstalledFiles(staged.path);
      const diff = compareWithSnapshot(files, snap.files);
      if (!diff.match) {
        results.push({ ...base, status: 'refused', reason: 'staged files differ from snapshot', diff });
        continue;
      }
      if (!existing) {
        await mkdir(dest);
        for (const file of files) {
          const target = join(dest, file.path);
          await mkdir(join(target, '..'), { recursive: true });
          await writeFile(target, file.contents, { flag: 'wx', mode: 0o600 });
        }
      }
      const local = await collectInstalledFiles(dest);
      if (!compareWithSnapshot(local, snap.files).match || digestFiles(local) !== pick.snapshotDigest) {
        results.push({ ...base, status: 'refused', reason: 'local files differ from reviewed snapshot' });
        continue;
      }
      results.push({
        ...base, status: existing ? 'reused' : 'installed', name: slug,
        path: relative(repoRoot, dest), digest: pick.snapshotDigest,
        verification: 'snapshot-match', verifiedVia: snap.via, audit: audit.status,
        reason: 'matches the current reviewed snapshot',
      });
    } catch (err) {
      results.push({ ...base, status: 'failed', reason: String(err?.message ?? err).slice(0, 500) });
    } finally {
      if (stageDir) await rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
  }
  return results;
}

async function addAndRead(runCli, args, cwd) {
  const stdout = await runCli(args, { cwd });
  let parsed;
  try {
    parsed = JSON.parse(String(stdout).trim() || '[]');
  } catch {
    throw new Error('the skills CLI did not return JSON');
  }
  const entry = (Array.isArray(parsed) ? parsed : [parsed]).find((e) => e && e.status === 'installed');
  if (!entry?.path) {
    const why = (Array.isArray(parsed) ? parsed : [parsed]).map((e) => e?.error ?? e?.reason).filter(Boolean).join('; ');
    throw new Error(`skills add did not install the skill${why ? `: ${why}` : ''}`);
  }
  const path = isAbsolute(entry.path) ? entry.path : resolve(cwd, entry.path);
  await access(path);
  const rel = relative(await realpath(cwd), await realpath(path));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('CLI path outside staging');
  return { name: entry.name, path };
}

/** Record this run’s results into .security-review/skills.lock.json. */
export async function writeLock(repoRoot, results) {
  const dir = join(repoRoot, '.security-review');
  const file = join(dir, 'skills.lock.json');
  await mkdir(dir, { recursive: true });
  const lock = { schema: 2, skills: {} };
  for (const r of results.filter((x) => ['installed', 'reused'].includes(x.status))) {
    lock.skills[r.source + '/' + r.slug] = {
      capability: r.capability,
      id: r.id,
      source: r.source,
      slug: r.slug,
      commit: r.commit,
      path: r.path,
      digest: r.digest,
      verification: r.verification,
      audit: r.audit,
      installedAt: new Date().toISOString(),
    };
  }
  await writeOutput(file, `${JSON.stringify(lock, null, 2)}\n`);
  return file;
}

/**
 * Check installed skills still match the lock. Catches `skills update`,
 * hand edits, or anything else that changed a skill after it was verified.
 */
export async function verifyLock(repoRoot) {
  const file = join(repoRoot, '.security-review', 'skills.lock.json');
  const lock = JSON.parse(await readFile(file, 'utf8'));
  const out = [];
  for (const [name, entry] of Object.entries(lock.skills ?? {})) {
    try {
      if (!/^[a-f0-9]{64}$/.test(entry.digest) || entry.path !== join('.security-review', 'skills', entry.digest)
        || entry.verification !== 'snapshot-match' || !/^[a-f0-9]{40}$/.test(entry.commit)) {
        out.push({ ...entry, name, status: 'invalid' });
        continue;
      }
      const dir = join(repoRoot, entry.path);
      if (await realpath(dir) !== join(await realpath(repoRoot), entry.path)) throw new Error('Unexpected link');
      const digest = digestFiles(await collectInstalledFiles(dir));
      out.push({ ...entry, name, status: digest === entry.digest ? 'ok' : 'changed' });
    } catch {
      out.push({ ...entry, name, status: 'missing' });
    }
  }
  return out;
}
