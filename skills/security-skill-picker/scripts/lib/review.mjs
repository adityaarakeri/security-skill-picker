import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath } from 'node:fs/promises';
import { relative, isAbsolute, sep } from 'node:path';
import { collectReviewedFiles, digestFiles, isPinnable } from './integrity.mjs';
import { firstAuditAgeDays } from './select.mjs';
import { sensitiveText } from './redact.mjs';
import { loadCatalog } from './catalog.mjs';
import { fingerprintRepo } from './fingerprint.mjs';

const run = promisify(execFile);

function inside(root, dir) {
  const path = relative(root, dir);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

// The operator supplies a previously reviewed Git checkout and a separate pin.
// Read Git objects, never invoke checkout, filters, hooks or reviewer scripts.
async function reviewedFiles(root, directory, source, commit) {
  const dir = await realpath(directory);
  if (inside(root, dir)) throw new Error('Reviewer must be outside the target repository');
  const git = async (...args) => {
    try {
      const { stdout } = await run('git', ['--no-replace-objects', ...args], {
        cwd: dir, timeout: 15000, maxBuffer: 2_000_000, encoding: 'buffer',
        env: { PATH: process.env.PATH, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
      });
      return stdout;
    } catch {
      throw new Error('Cannot read the reviewed Git checkout');
    }
  };
  const origin = (await git('config', '--local', '--get', 'remote.origin.url')).toString().trim();
  if (!['https://github.com/', 'git@github.com:', 'ssh://git@github.com/']
    .some((prefix) => origin === prefix + source || origin === prefix + source + '.git')) {
    throw new Error('Reviewer origin differs from approved publisher and repository');
  }
  if ((await git('rev-parse', 'HEAD')).toString().trim() !== commit) throw new Error('Reviewer commit changed');
  const tree = (await git('ls-tree', '-rz', commit, '--', '.')).toString().split('\0').filter(Boolean);
  if (!tree.length || tree.length > 200) throw new Error('Empty or oversized reviewer tree');
  const files = [];
  let size = 0;
  for (const entry of tree) {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t([^\r\n\t]+)$/.exec(entry);
    if (!match) throw new Error('Unsupported reviewer entry or link');
    const contents = await git('cat-file', 'blob', match[1]);
    size += contents.length;
    if (size > 4_000_000) throw new Error('Oversized reviewer content');
    files.push({ path: match[2], contents });
  }
  if (digestFiles(files) !== digestFiles(await collectReviewedFiles(dir))) throw new Error('Local reviewer differs from approved Git tree');
  return files;
}

export async function prepareReview({ raw, sha256, approved, directory, repo, client }) {
  if (createHash('sha256').update(raw).digest('hex') !== sha256) throw new Error('Missing or changed approved plan digest');
  const plan = JSON.parse(raw);
  if (plan.schema !== 3 || !plan.policy?.fitChecked || plan.api?.includes('fixtures')
    || plan.policy.allowUnaudited || !plan.policy.pinRequired) throw new Error('Cannot use preview, legacy or fixture plan');
  const pick = plan.picks.find((p) => p.skill.id + '@' + p.pin?.commit === approved);
  if (!pick || !directory || !isAbsolute(directory)) throw new Error('Provide an independently approved full ID@commit and local directory');
  const { source, slug, id } = pick.skill;
  const commit = pick.pin.commit;
  if (!isPinnable(source) || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(slug)
    || id !== source + '/' + slug || !/^[a-f0-9]{40}$/.test(commit) || pick.pin.ref !== source + '@' + commit) {
    throw new Error('Invalid reviewer identity');
  }
  const root = await realpath(repo);
  const files = await reviewedFiles(root, directory, source, commit);
  const digest = digestFiles(files);
  const audit = await client.audit(source, slug);
  const age = firstAuditAgeDays(audit, Date.now());
  if (!['pass', 'warn'].includes(audit.status) || audit.status !== pick.audit.status
    || (audit.highestRisk ?? null) !== (pick.audit.highestRisk ?? null)
    || (plan.policy.minAuditAgeDays > 0 && (age === null || age < plan.policy.minAuditAgeDays))) {
    throw new Error('Audit changed, unavailable or below minimum age');
  }
  const snapshot = await client.snapshot(source, slug);
  if (!snapshot?.files || digestFiles(snapshot.files) !== digest) throw new Error('Snapshot unavailable or differs from independent Git tree');
  const guidance = files.filter((f) => f.path === 'SKILL.md' || /^references\/.+\.md$/i.test(f.path))
    .map((f) => {
      const markdown = f.contents.toString('utf8');
      if (markdown.includes('-----BEGIN') || markdown.includes('\0')) throw new Error('Unsafe reviewer Markdown');
      const lines = markdown.split('\n');
      const withheld = new Set();
      for (let i = 0; i < lines.length; i++) {
        if (sensitiveText(lines[i])) {
          withheld.add(i);
          withheld.add(i + 1);
        }
      }
      const text = lines.map((line, i) => withheld.has(i) ? '[withheld]' : line).join('\n');
      return { path: f.path, text };
    });
  if (!guidance.some((f) => f.path === 'SKILL.md') || guidance.some((f) => sensitiveText(f.text) || sensitiveText(f.path))) {
    throw new Error('Missing or sensitive reviewer guidance');
  }
  const profile = await fingerprintRepo(root, loadCatalog(), { reviewCapability: pick.capability });
  const capability = profile.capabilities[pick.capability];
  if (!capability || plan.repo !== profile.repo || JSON.stringify(pick.scope) !== JSON.stringify(capability.scopes)
    || JSON.stringify(pick.detection.evidence) !== JSON.stringify(capability.evidence)) {
    throw new Error('Scope or evidence changed. Rebuild the plan');
  }
  return { id, commit, digest, audit: audit.status, capability: pick.capability, scopes: capability.scopes,
    evidence: capability.evidence, excerpts: profile.excerpts, truncated: profile.stats.truncated, guidance };
}
