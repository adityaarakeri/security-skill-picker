import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { normalizeSkill, summarizeAudits } from './skills-api.mjs';

/** Offline client for tests and demos: {"search": {"query": [...]}, "audits": {"source/slug": [...]}, "snapshots": {"source/slug": [{path, contents}]}, "commits": {"owner/repo": "sha"}} */
export async function fixtureClient(path) {
  const data = JSON.parse(await readFile(path, 'utf8'));
  return {
    async search(query) {
      return (data.search?.[query] ?? []).map(normalizeSkill).filter(Boolean);
    },
    async audit(source, slug) {
      const audits = data.audits?.[`${source}/${slug}`];
      if (!audits) return { status: 'unaudited', highestRisk: null, audits: [] };
      return summarizeAudits(audits);
    },
    async snapshot(source, slug) {
      const files = data.snapshots?.[`${source}/${slug}`];
      return files ? { files, hash: null, via: 'fixtures' } : null;
    },
    // Fixture commits are fake but stable: sha1 of the source name, or an explicit entry.
    async resolveCommit(source) {
      if (data.commits && source in data.commits) return data.commits[source];
      return createHash('sha1').update(source).digest('hex');
    },
    async curatedOwners() {
      return (data.curated ?? []).map((o) => o.toLowerCase());
    },
    modes: () => ['fixtures'],
  };
}
