import { normalizeDepName } from './catalog.mjs';

/**
 * Pull dependency names out of a manifest. Parsers are deliberately loose:
 * a missed name costs less than a crash on an unusual file, and the
 * content scan is a second line of detection.
 *
 * @param {string} fileName base name of the manifest, e.g. "package.json"
 * @param {string} text file contents
 * @returns {string[]} normalized dependency names
 */
export function parseManifest(fileName, text) {
  const name = fileName.toLowerCase();
  let deps = [];
  try {
    if (name === 'package.json' || name === 'composer.json') deps = parseJsonDeps(text);
    else if (/^requirements.*\.txt$/.test(name) || name.endsWith('.in')) deps = parseRequirements(text);
    else if (name === 'pyproject.toml') deps = parsePyproject(text);
    else if (name === 'pipfile' || name === 'cargo.toml') deps = parseTomlDepSections(text);
    else if (name === 'go.mod') deps = parseGoMod(text);
    else if (name === 'gemfile') deps = parseGemfile(text);
    else if (name === 'pom.xml') deps = parsePom(text);
    else if (name === 'build.gradle' || name === 'build.gradle.kts') deps = parseGradle(text);
    else if (isDotnetProject(name) || name === 'directory.packages.props') deps = parseDotnet(text);
    else if (name === 'packages.config') deps = parsePackagesConfig(text);
    else if (name === 'mix.exs') deps = parseMix(text);
    else if (name === 'package.swift') deps = parseSwiftPackage(text);
    else if (name === 'pubspec.yaml') deps = parsePubspec(text);
  } catch {
    deps = [];
  }
  return [...new Set(deps.filter(Boolean).map(normalizeDepName))];
}

/** File names this module knows how to parse. */
export function isManifest(fileName) {
  const n = fileName.toLowerCase();
  return (
    n === 'package.json' ||
    n === 'composer.json' ||
    /^requirements.*\.txt$/.test(n) ||
    n === 'pyproject.toml' ||
    n === 'pipfile' ||
    n === 'cargo.toml' ||
    n === 'go.mod' ||
    n === 'gemfile' ||
    n === 'pom.xml' ||
    n === 'build.gradle' ||
    n === 'build.gradle.kts' ||
    isDotnetProject(n) ||
    n === 'directory.packages.props' ||
    n === 'packages.config' ||
    n === 'mix.exs' ||
    n === 'package.swift' ||
    n === 'pubspec.yaml'
  );
}

function isDotnetProject(n) {
  return n.endsWith('.csproj') || n.endsWith('.fsproj') || n.endsWith('.vbproj');
}

function parseJsonDeps(text) {
  const json = JSON.parse(text);
  const keys = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'require', 'require-dev'];
  return keys.flatMap((k) => Object.keys(json[k] ?? {}));
}

function parseRequirements(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, '').trim())
    .filter((line) => line && !line.startsWith('-'))
    .map((line) => line.match(/^([A-Za-z0-9_.-]+)/)?.[1]);
}

function parsePyproject(text) {
  const out = [];
  // PEP 621 style: dependencies = ["fastapi>=0.110", "sqlalchemy[asyncio]"].
  // Only read arrays that hold requirements, so a description that says
  // "a django helper" doesn't count as a dependency on django.
  let section = '';
  let collecting = false;
  let buffer = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header && !collecting) { section = header[1].toLowerCase(); continue; }
    if (!collecting) {
      const start = line.match(/^["']?([\w.-]+)["']?\s*=\s*\[(.*)$/);
      const holdsRequirements = start && (
        start[1] === 'dependencies' ||
        section === 'project.optional-dependencies' ||
        section === 'dependency-groups'
      );
      if (holdsRequirements) { collecting = true; buffer = start[2]; }
    } else {
      buffer += ` ${line}`;
    }
    if (collecting && /\]\s*(#.*)?$/.test(buffer.replace(/\[[^\]]*\]/g, ''))) {
      for (const m of buffer.matchAll(/["']([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(?:[<>=!~;@ ][^"']*)?["']/g)) {
        out.push(m[1]);
      }
      collecting = false;
      buffer = '';
    }
  }
  // Poetry style: [tool.poetry.dependencies] then name = "^1.0"
  out.push(...parseTomlDepSections(text));
  return out.filter((n) => n && n.toLowerCase() !== 'python');
}

function parseTomlDepSections(text) {
  const out = [];
  let inDeps = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const section = line.match(/^\[([^\]]+)\]$/);
    if (section) {
      inDeps = /(^|\.)(dependencies|dev-dependencies|packages|dev-packages|build-dependencies)$/i.test(section[1]) ||
        /\.group\.[^.]+\.dependencies$/i.test(section[1]);
      continue;
    }
    if (!inDeps) continue;
    const key = line.match(/^["']?([A-Za-z0-9_.-]+)["']?\s*=/);
    if (key && key[1].toLowerCase() !== 'python') out.push(key[1]);
  }
  return out;
}

function parseGoMod(text) {
  const out = [];
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*/, '').trim();
    if (/^require\s*\($/.test(line)) { inBlock = true; continue; }
    if (inBlock && line === ')') { inBlock = false; continue; }
    const single = line.match(/^require\s+(\S+)\s+\S+/);
    if (single) out.push(single[1]);
    else if (inBlock) {
      const m = line.match(/^(\S+)\s+v\S+/);
      if (m) out.push(m[1]);
    }
  }
  return out;
}

function parseGemfile(text) {
  return [...text.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)].map((m) => m[1]);
}

function parsePom(text) {
  return [...text.matchAll(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/g)].map((m) => m[1]);
}

function parseGradle(text) {
  return [...text.matchAll(/["']([\w.-]+):([\w.-]+)(?::[^"']*)?["']/g)].map((m) => m[2]);
}

function parseDotnet(text) {
  return [...text.matchAll(/<Package(?:Reference|Version)\s+Include\s*=\s*"([^"]+)"/gi)].map((m) => m[1]);
}

function parsePackagesConfig(text) {
  return [...text.matchAll(/<package\s+id\s*=\s*"([^"]+)"/gi)].map((m) => m[1]);
}

function parseMix(text) {
  return [...text.matchAll(/\{\s*:([a-z0-9_]+)\s*,/g)].map((m) => m[1]);
}

function parseSwiftPackage(text) {
  const out = [];
  for (const m of text.matchAll(/\.package\s*\(([^)]*)\)/g)) {
    const named = m[1].match(/name\s*:\s*"([^"]+)"/);
    const url = m[1].match(/url\s*:\s*"([^"]+?)(?:\.git)?"/);
    if (named) out.push(named[1]);
    else if (url) out.push(url[1].split('/').pop());
  }
  return out;
}

function parsePubspec(text) {
  const out = [];
  let inDeps = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw)) {
      inDeps = /^(dependencies|dev_dependencies|dependency_overrides):\s*$/.test(raw.trim());
      continue;
    }
    if (!inDeps) continue;
    const m = raw.match(/^ {2}([A-Za-z0-9_]+):/);
    if (m && m[1] !== 'flutter' && m[1] !== 'sdk') out.push(m[1]);
  }
  return out;
}
