import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

/** Default location of the capability catalog shipped with the skill. */
export const DEFAULT_CATALOG_PATH = join(here, '..', '..', 'references', 'capabilities.json');

/**
 * Load the capability catalog and precompile its regexes.
 * @param {string} [path]
 */
export function loadCatalog(path = DEFAULT_CATALOG_PATH) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(raw.capabilities)) {
    throw new Error(`Catalog at ${path} has no "capabilities" array`);
  }
  const ids = new Set();
  const capabilities = raw.capabilities.map((cap) => {
    if (!cap.id || ids.has(cap.id)) throw new Error(`Catalog: missing or duplicate id "${cap.id}"`);
    ids.add(cap.id);
    if (!Array.isArray(cap.queries) || cap.queries.length === 0) {
      throw new Error(`Catalog: capability "${cap.id}" needs at least one query`);
    }
    const d = cap.detect ?? {};
    return {
      id: cap.id,
      label: cap.label ?? cap.id,
      priority: Number(cap.priority ?? 0),
      baseline: Boolean(cap.baseline),
      // Evidence types that only make a capability "weak" here, e.g. an HTTP
      // client library alone doesn't mean there's an SSRF surface.
      weakSignals: new Set(cap.weakSignals ?? []),
      queries: cap.queries,
      detect: {
        files: new Set((d.files ?? []).map((f) => f.toLowerCase())),
        extensions: new Set((d.extensions ?? []).map((e) => e.toLowerCase())),
        dirs: (d.dirs ?? []).map((x) => x.toLowerCase().replace(/\/+$/, '')),
        filePatterns: (d.filePatterns ?? []).map((p) => new RegExp(p, 'i')),
        paths: (d.paths ?? []).map((p) => new RegExp(p, 'i')),
        dependencies: new Set((d.dependencies ?? []).map(normalizeDepName)),
        content: (d.content ?? []).map((p) => new RegExp(p, 'im')),
        yamlContent: (d.yamlContent ?? []).map((p) => new RegExp(p, 'm')),
      },
    };
  });
  return { version: raw.version ?? 1, capabilities };
}

/** Lowercase, and treat _ and . like - so Python names match however they're written. */
export function normalizeDepName(name) {
  const lower = String(name).trim().toLowerCase();
  // Go module paths and scoped npm packages keep their punctuation.
  if (lower.includes('/')) return lower;
  return lower.replace(/[_.]/g, '-');
}
