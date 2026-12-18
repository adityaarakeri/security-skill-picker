import { readdir, readFile, stat } from 'node:fs/promises';
import { changedPaths } from './changes.mjs';
import { basename, extname, join, relative, sep } from 'node:path';
import { sensitiveText, safeLabel } from './redact.mjs';
import { isManifest, parseManifest } from './manifests.mjs';

/** Folders that hold generated, vendored or tool-owned files. */
export const SKIP_DIRS = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', 'vendor', 'dist', 'build', 'out',
  '.next', '.nuxt', '.svelte-kit', '.output', '.venv', 'venv', 'env', '__pycache__', '.tox',
  '.mypy_cache', '.pytest_cache', '.ruff_cache', 'target', 'coverage', '.terraform', 'pods',
  '.gradle', '.idea', '.cache', '.turbo', '.parcel-cache', '.security-review',
]);

/**
 * Agent and editor config folders. We read their file names (hooks, settings,
 * MCP configs are attack surface) but never their contents for code patterns,
 * and we skip installed skills inside them, which are full of example code
 * for the very patterns we look for.
 */
const AGENT_DIRS = new Set(['.claude', '.agents', '.cursor', '.codex', '.windsurf', '.vscode', '.gemini']);
const INSTALLED_SKILLS_DIR = /(^|\/)\.(claude|agents|cursor|codex|windsurf|gemini)\/skills$/i;

/** Files we read for content signals. Markdown and docs are left out on purpose. */
export const CONTENT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rb', '.php', '.java', '.kt',
  '.kts', '.rs', '.cs', '.swift', '.scala', '.vue', '.svelte', '.astro', '.html', '.htm',
  '.ex', '.exs', '.sh', '.bash', '.ps1', '.yml', '.yaml', '.json', '.toml', '.ini', '.cfg',
  '.conf', '.properties', '.tf', '.env',
]);

const YAML_EXTENSIONS = new Set(['.yml', '.yaml']);

/** Lockfiles are large and full of hashes; their names already count as evidence. */
const SKIP_CONTENT_FILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'uv.lock',
  'cargo.lock', 'go.sum', 'gemfile.lock', 'composer.lock', 'pipfile.lock', 'bun.lockb',
]);
const MAX_EVIDENCE = 8;

/**
 * Scan a repository and report which catalog capabilities it contains.
 *
 * @param {string} root repository root
 * @param {ReturnType<import('./catalog.mjs').loadCatalog>} catalog
 * @param {{changedSince?: string, maxFiles?: number, maxFileBytes?: number, maxTotalBytes?: number}} [limits]
 */
export async function fingerprintRepo(root, catalog, limits = {}) {
  const maxFiles = limits.maxFiles ?? 50_000;
  const maxFileBytes = limits.maxFileBytes ?? 1_000_000;
  const maxTotalBytes = limits.maxTotalBytes ?? 64_000_000;

  const excerpts = [];
  const secretRules = catalog.capabilities.find((c) => c.id === 'secrets')?.detect;
  const results = new Map(catalog.capabilities.map((c) => [c.id, newResult(c)]));
  const stats = { filesSeen: 0, filesContentScanned: 0, bytesScanned: 0, truncated: false, manifests: [] };

  const files = [];
  const dirs = [];
  const changes = limits.changedSince === undefined ? null : changedPaths(root, limits.changedSince);
  await walk(root, root, files, dirs, maxFiles, stats, changes?.paths);

  // 1. Directory signals, e.g. ".github/workflows" or "migrations".
  for (const relDir of dirs) {
    const norm = relDir.split(sep).join('/').toLowerCase();
    for (const cap of catalog.capabilities) {
      for (const want of cap.detect.dirs) {
        if (norm === want || norm.endsWith(`/${want}`)) addEvidence(results, cap.id, 'dir', relDir);
      }
    }
  }

  for (const rel of files) {
    const abs = join(root, rel);
    const name = basename(rel);
    const lowerName = name.toLowerCase();
    const ext = extname(lowerName);

    const relPosix = rel.split(sep).join('/');
    const inAgentDir = relPosix.split('/').slice(0, -1).some((part) => AGENT_DIRS.has(part.toLowerCase()));

    // 2. File name, extension, file name pattern and path signals.
    for (const cap of catalog.capabilities) {
      const d = cap.detect;
      if (d.files.has(lowerName)) addEvidence(results, cap.id, 'file', rel);
      else if (d.paths.some((re) => re.test(relPosix))) addEvidence(results, cap.id, 'file', rel);
      else if (inAgentDir) continue;
      else if (ext && d.extensions.has(ext)) addEvidence(results, cap.id, 'extension', rel);
      else if (d.filePatterns.some((re) => re.test(name))) addEvidence(results, cap.id, 'file', rel);
    }

    if (inAgentDir) continue;
    const wantsContent = CONTENT_EXTENSIONS.has(ext) || lowerName.startsWith('.env') || isManifest(name);
    if (!wantsContent || SKIP_CONTENT_FILES.has(lowerName)) continue;
    if (stats.bytesScanned >= maxTotalBytes) { stats.truncated = true; continue; }

    let text;
    try {
      const info = await stat(abs);
      if (info.size > maxFileBytes) continue;
      text = await readFile(abs, 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\u0000')) continue; // binary
    stats.bytesScanned += text.length;
    stats.filesContentScanned += 1;

    // Classify locally. Secret evidence contains only a location, never a value.
    const sensitive = sensitiveText(text) || /^(?:\.env|\.npmrc|credentials|id_rsa)|\.(?:pem|key|p12|pfx)$/i.test(name)
      || secretRules?.files.has(lowerName) || secretRules?.extensions.has(ext) || secretRules?.content.some((re) => re.test(text));
    if (sensitive && results.has('secrets')) addEvidence(results, 'secrets', 'sensitive-file', rel);

    // 3. Dependency signals from manifests.
    if (isManifest(name)) {
      stats.manifests.push(rel);
      const deps = parseManifest(name, text);
      for (const cap of catalog.capabilities) {
        for (const dep of deps) {
          if (cap.detect.dependencies.has(dep)) addEvidence(results, cap.id, 'dependency', `${dep} (${rel})`, rel);
        }
      }
    }

    // 4. Content signals. Manifests are skipped here so a dependency list
    // doesn't double count as code.
    if (!isManifest(name)) {
      for (const cap of catalog.capabilities) {
        const patterns = YAML_EXTENSIONS.has(ext) ? [...cap.detect.content, ...cap.detect.yamlContent] : cap.detect.content;
        for (const re of patterns) {
          const m = re.exec(text);
          if (m) {
            const line = text.slice(0, m.index).split('\n').length;
            if (limits.reviewCapability === cap.id && cap.id !== 'secrets' && !sensitive
              && safeLabel(rel) === rel && excerpts.length < MAX_EVIDENCE) {
              const start = Math.max(1, line - 4);
              const lines = text.split('\n').slice(start - 1, line + 4);
              excerpts.push({ path: rel, start, lines: lines.map((l) => l.slice(0, 240)) });
            }
            addEvidence(results, cap.id, 'content', `${rel}:${line}`, rel);
            break;
          }
        }
      }
    }
  }

  // Package roots: every folder holding a manifest. Evidence belongs to the
  // deepest package root above it, which is what makes monorepo scoping work.
  const packageRoots = [...new Set(stats.manifests.map((m) => {
    const parts = m.split(sep).join('/').split('/');
    parts.pop();
    return parts.join('/') || '.';
  }))].sort((a, b) => depth(b) - depth(a) || a.localeCompare(b));
  const ownerOf = (p) => packageRoots.find((root) => root === '.' || p === root || p.startsWith(`${root}/`)) ?? '.';

  const capabilities = {};
  for (const cap of catalog.capabilities) {
    const r = results.get(cap.id);
    const strongTypes = ['dir', 'file', 'extension', 'dependency'];
    // Look at every evidence type seen, not just the first few we kept.
    const hasStrong = [...r.types].some((t) => strongTypes.includes(t) && !cap.weakSignals.has(t));
    const hasAny = r.evidence.length > 0;
    let strength = 'none';
    if (hasStrong) strength = 'strong';
    else if (hasAny) strength = 'weak';
    else if (cap.baseline) strength = 'baseline';
    capabilities[cap.id] = {
      label: cap.label,
      priority: cap.priority,
      baseline: cap.baseline,
      present: strength !== 'none',
      strength,
      evidenceCount: r.count,
      evidence: r.evidence,
      scopes: [...new Set([...r.paths].map(ownerOf).map(safeLabel))].sort(),
    };
  }

  return {
    tool: 'security-skill-picker',
    schema: 1,
    ...(changes ? { partial: true, changedSince: changes.base } : {}),
    repo: safeLabel(basename(root)),
    ...(limits.reviewCapability ? { excerpts } : {}),
    scannedAt: new Date().toISOString(),
    stats: {
      filesSeen: stats.filesSeen,
      filesContentScanned: stats.filesContentScanned,
      bytesScanned: stats.bytesScanned,
      truncated: stats.truncated,
      manifests: stats.manifests.map(safeLabel),
    },
    packages: packageRoots.map(safeLabel).sort(),
    monorepo: packageRoots.length > 1,
    capabilities,
  };
}

function depth(p) {
  return p === '.' ? 0 : p.split('/').length;
}

function newResult() {
  return { evidence: [], count: 0, seen: new Set(), types: new Set(), paths: new Set() };
}

function addEvidence(results, id, type, detail, path = detail) {
  const r = results.get(id);
  const key = `${type}:${detail}`;
  if (r.seen.has(key)) return;
  r.seen.add(key);
  r.types.add(type);
  if (r.paths.size < 2000) r.paths.add(path.split(sep).join('/'));
  r.count += 1;
  if (r.evidence.length < MAX_EVIDENCE) r.evidence.push({ type, detail: safeLabel(detail) });
}

async function walk(root, dir, files, dirs, maxFiles, stats, paths) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (files.length >= maxFiles) { stats.truncated = true; return; }
    const abs = join(dir, entry.name);
    if (paths && !paths.has(relative(root, abs))) continue;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      const relDir = relative(root, abs);
      if (INSTALLED_SKILLS_DIR.test(relDir.split(sep).join('/'))) continue;
      dirs.push(relDir);
      await walk(root, abs, files, dirs, maxFiles, stats, paths);
    } else if (entry.isFile()) {
      stats.filesSeen += 1;
      files.push(relative(root, abs));
    }
  }
}
