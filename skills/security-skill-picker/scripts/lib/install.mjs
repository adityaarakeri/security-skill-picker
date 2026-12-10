import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { collectInstalledFiles, compareWithSnapshot, digestFiles } from './integrity.mjs';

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

/**
 * Install approved picks safely:
 *  1. install into a throwaway staging folder, pinned to the plan's commit
 *  2. compare the staged files with the skills.sh snapshot (what the partners audited)
 *  3. only then install into the repo, and check it produced the same files
 *  4. record the result in .security-review/skills.lock.json
 *
 * @param {object} args
 * @param {object[]} args.picks picks from plan.json
 * @param {string} args.repoRoot
 * @param {{snapshot: Function}} args.client
 * @param {Function} [args.runCli] (args, {cwd}) => Promise<stdout>
 * @param {boolean} [args.allowUnverified] install even when the snapshot can't be fetched
 * @param {boolean} [args.allowUnpinned] install picks that have no commit pin
 */
export async function installPicks({ picks, repoRoot, client, runCli = defaultRunCli, allowUnverified = false, allowUnpinned = false, tmpRoot = tmpdir() }) {
  const results = [];
  for (const pick of picks) {
    const base = { capability: pick.capability, id: pick.skill.id, slug: pick.skill.slug, source: pick.skill.source, commit: pick.pin?.commit ?? null };
    if (pick.role === 'locked') {
      results.push({ ...base, status: 'reused', name: pick.skill.name, path: pick.installedPath, reason: 'verified in an earlier run and unchanged' });
      continue;
    }
    if (!pick.pin && !allowUnpinned) {
      results.push({ ...base, status: 'refused', reason: 'pick has no commit pin' });
      continue;
    }
    const ref = pick.pin ? pick.pin.ref : pick.skill.source;
    const addArgs = ['add', ref, '--skill', pick.skill.slug, '--agent', 'claude-code', '-y', '--json'];
    let stageDir;
    try {
      // 1. Stage.
      stageDir = await mkdtemp(join(tmpRoot, 'ssp-stage-'));
      await mkdir(join(stageDir, '.claude'), { recursive: true });
      const staged = await addAndRead(runCli, addArgs, stageDir);
      const stagedFiles = await collectInstalledFiles(staged.path);
      const stagedDigest = digestFiles(stagedFiles);

      // 2. Verify against what skills.sh audited.
      const snap = await client.snapshot(pick.skill.source, pick.skill.slug);
      let verification = 'snapshot-match';
      if (!snap) {
        if (!allowUnverified) {
          results.push({ ...base, status: 'refused', reason: 'could not fetch the skills.sh snapshot, so the files cannot be checked against what was audited' });
          continue;
        }
        verification = 'unverified';
      } else {
        const cmp = compareWithSnapshot(stagedFiles, snap.files);
        if (!cmp.match) {
          results.push({ ...base, status: 'refused', reason: 'files at the pinned commit differ from the skills.sh snapshot that was audited', diff: cmp });
          continue;
        }
      }

      // 3. Install for real and make sure it's the same content.
      const real = await addAndRead(runCli, addArgs, repoRoot);
      const realDigest = digestFiles(await collectInstalledFiles(real.path));
      if (realDigest !== stagedDigest) {
        await runCli(['remove', real.name, '--agent', 'claude-code', '-y'], { cwd: repoRoot }).catch(() => {});
        results.push({ ...base, status: 'refused', reason: 'the project install differs from the verified staging install; removed it' });
        continue;
      }
      results.push({
        ...base,
        status: 'installed',
        name: real.name,
        path: relative(repoRoot, real.path) || real.path,
        digest: realDigest,
        verification,
        verifiedVia: snap?.via ?? null,
        audit: pick.audit?.status ?? null,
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
  return { name: entry.name, path };
}

/** Merge install results into .security-review/skills.lock.json. */
export async function writeLock(repoRoot, results) {
  const dir = join(repoRoot, '.security-review');
  const file = join(dir, 'skills.lock.json');
  await mkdir(dir, { recursive: true });
  let lock = { schema: 1, skills: {} };
  try {
    lock = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    // new lock
  }
  for (const r of results.filter((x) => x.status === 'installed')) {
    lock.skills[r.name] = {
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
  await writeFile(file, `${JSON.stringify(lock, null, 2)}\n`);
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
      const digest = digestFiles(await collectInstalledFiles(join(repoRoot, entry.path)));
      out.push({ ...entry, name, status: digest === entry.digest ? 'ok' : 'changed' });
    } catch {
      out.push({ ...entry, name, status: 'missing' });
    }
  }
  return out;
}
