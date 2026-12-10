import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';
import { fingerprintRepo } from '../skills/security-skill-picker/scripts/lib/fingerprint.mjs';
import { parseManifest } from '../skills/security-skill-picker/scripts/lib/manifests.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repos = join(here, 'fixtures', 'repos');
const catalog = loadCatalog();
const present = (profile) => Object.entries(profile.capabilities).filter(([, c]) => c.present).map(([id]) => id).sort();

test('catalog loads and every capability has queries', () => {
  assert.ok(catalog.capabilities.length >= 15);
  for (const c of catalog.capabilities) assert.ok(c.queries.length > 0, c.id);
});

test('node API with Postgres, JWT, CI and Docker', async () => {
  const p = await fingerprintRepo(join(repos, 'node-sql-api'), catalog);
  assert.deepEqual(present(p), ['authn-authz', 'ci-cd', 'containers', 'dependencies', 'secrets', 'sql', 'web-api']);
  assert.equal(p.capabilities['agent-config'].present, false);
  assert.equal(p.capabilities.sql.strength, 'strong');
});

test('installed agent skills are not scanned', async () => {
  // node-sql-api/.claude/skills/demo/example.py contains pickle.loads; it must not count.
  const p = await fingerprintRepo(join(repos, 'node-sql-api'), catalog);
  assert.equal(p.capabilities.deserialization.present, false);
});

test('a description that mentions django does not make it a dependency', async () => {
  const p = await fingerprintRepo(join(repos, 'python-no-sql'), catalog);
  assert.deepEqual(present(p), ['dependencies', 'secrets', 'ssrf']);
  // An HTTP client alone is only a hint of SSRF, for Claude to confirm.
  assert.equal(p.capabilities.ssrf.strength, 'weak');
});

test('terraform only repo', async () => {
  const p = await fingerprintRepo(join(repos, 'terraform-only'), catalog);
  assert.deepEqual(present(p), ['iac', 'secrets']);
});

test('LLM agent repo, with process execution found only in code', async () => {
  const p = await fingerprintRepo(join(repos, 'llm-agent'), catalog);
  assert.equal(p.capabilities['llm-agents'].strength, 'strong');
  assert.equal(p.capabilities['command-exec'].strength, 'weak');
});

test('agent config is detected, but installed skills inside it are not scanned', async () => {
  const p = await fingerprintRepo(join(repos, 'llm-agent'), catalog);
  const details = p.capabilities['agent-config'].evidence.map((e) => e.detail);
  assert.ok(details.includes('.claude/settings.json'));
  // .claude/skills/helper/demo.rs uses unsafe Rust; it must not count.
  assert.equal(p.capabilities['memory-safety'].present, false);
});

test('C files and unsafe Rust count as memory-unsafe code', async () => {
  const p = await fingerprintRepo(join(repos, 'native-lib'), catalog);
  const types = new Set(p.capabilities['memory-safety'].evidence.map((e) => e.type));
  assert.ok(types.has('extension') && types.has('dependency') && types.has('content'));
});

test('manifest parsers', () => {
  assert.deepEqual(parseManifest('requirements.txt', 'Django==5.0\n# c\npsycopg2_binary>=2\n-r other.txt\n'), ['django', 'psycopg2-binary']);
  assert.deepEqual(
    parseManifest('go.mod', 'module x\n\nrequire (\n\tgithub.com/lib/pq v1.10.9\n\tgorm.io/gorm v1.25.0 // indirect\n)\n'),
    ['github.com/lib/pq', 'gorm.io/gorm'],
  );
  assert.deepEqual(parseManifest('Gemfile', "source 'x'\ngem 'rails', '~> 7'\ngem \"pg\"\n"), ['rails', 'pg']);
  assert.deepEqual(parseManifest('Cargo.toml', '[package]\nname="a"\n[dependencies]\naxum = "0.7"\nsqlx = { version = "0.7" }\n'), ['axum', 'sqlx']);
  assert.deepEqual(parseManifest('pyproject.toml', '[tool.poetry.dependencies]\npython = "^3.11"\nfastapi = "*"\n'), ['fastapi']);
  assert.deepEqual(parseManifest('package.json', '{not json'), []);
});

test('monorepo: evidence is attributed to the package that owns it', async () => {
  const p = await fingerprintRepo(join(repos, 'monorepo'), catalog);
  assert.equal(p.monorepo, true);
  assert.deepEqual(p.packages, ['.', 'apps/desktop', 'apps/web', 'services/billing']);
  assert.deepEqual(p.capabilities.sql.scopes, ['services/billing']);
  assert.deepEqual(p.capabilities.frontend.scopes, ['apps/web']);
  assert.deepEqual(p.capabilities.electron.scopes, ['apps/desktop']);
  assert.equal(p.capabilities['payments-webhooks'].strength, 'strong');
  assert.equal(p.capabilities.graphql.strength, 'strong');
});

test('new manifest parsers', () => {
  assert.deepEqual(parseManifest('Api.csproj', '<PackageReference Include="Npgsql" Version="8" />'), ['npgsql']);
  assert.deepEqual(parseManifest('packages.config', '<package id="Dapper" version="2" />'), ['dapper']);
  assert.deepEqual(parseManifest('mix.exs', '[{:phoenix, "~> 1.7"}, {:ecto_sql, "~> 3.0"}]'), ['phoenix', 'ecto-sql']);
  assert.deepEqual(parseManifest('Package.swift', '.package(url: "https://github.com/vapor/vapor.git", from: "4.0.0")'), ['vapor']);
  assert.deepEqual(parseManifest('pubspec.yaml', 'dependencies:\n  flutter:\n    sdk: flutter\n  sqflite: ^2.0.0\n'), ['sqflite']);
});
