// Offline regression corpus. Labels describe review areas, not vulnerabilities.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';
import { fingerprintRepo } from '../skills/security-skill-picker/scripts/lib/fingerprint.mjs';
import { fixtureClient } from '../skills/security-skill-picker/scripts/lib/fixtures.mjs';
import { buildPlan } from '../skills/security-skill-picker/scripts/lib/select.mjs';

const fixtures = fileURLToPath(new URL('../test/fixtures/', import.meta.url));
const npm = (...deps) => ({ 'package.json': JSON.stringify({ dependencies: Object.fromEntries(deps.map(d => [d, '*'])) }) });
const cases = [
  ['llm-agent', 'dependencies agent-config llm-agents command-exec'],
  ['monorepo', 'dependencies sql web-api frontend graphql electron payments-webhooks'],
  ['native-lib', 'dependencies memory-safety'],
  ['node-sql-api', 'dependencies authn-authz sql web-api ci-cd containers'],
  ['python-no-sql', 'dependencies ssrf'],
  ['terraform-only', 'iac'],
  ['vue-store', 'dependencies frontend payments-webhooks', npm('vue', '@stripe/stripe-js')],
  ['uploads', 'dependencies web-api file-handling logging-pii', npm('fastify', '@fastify/multipart', 'pino')],
  ['cache', 'dependencies nosql', npm('redis')],
  ['xml-feed', 'dependencies xml-parsing ssrf', npm('xml2js', 'axios')],
  ['mailer', 'dependencies templating', npm('handlebars')],
  ['encrypted-store', 'dependencies crypto nosql', { 'requirements.txt': 'cryptography\npymongo\n' }],
  ['yaml-import', 'dependencies deserialization', { 'requirements.txt': 'PyYAML==6.0\n' }],
  ['helm', 'kubernetes', { 'Chart.yaml': 'apiVersion: v2\nname: api\nversion: 1.0.0\n' }],
  ['ios', 'mobile', { 'App.swift': 'import SwiftUI\n' }],
  ['ethereum', 'smart-contracts', { 'Token.sol': 'contract Token {}' }],
  ['api-schema', 'graphql', { 'api.graphql': 'type Query { name: String }' }],
  ['static-docs', '', { 'README.md': 'Example: pickle.loads(data)' }],
  ['migration', 'sql', { 'init.sql': 'CREATE TABLE users (id INTEGER);' }],
  ['sqlite-client', 'sql', { 'app.py': 'import sqlite3\ndb = sqlite3.connect("data.db")' }],
  ['comment-only', '', { 'index.js': '// No child_process required here.' }],
  ['python-http', 'web-api', { 'api.py': 'from http.server import HTTPServer, BaseHTTPRequestHandler\nHTTPServer(("", 8000), BaseHTTPRequestHandler).serve_forever()' }],
];

// In the invented catalog most publisher paths encode a single review area.
const shared = {
  'example-org/owasp/owasp-review': ['web-api', 'authn-authz'],
  'good-org/db/db-guard': ['sql'],
  'fresh-org/hooks/hook-guard': ['payments-webhooks'],
  'trusted-org/gql/gql-review': ['graphql'],
};
const catalog = loadCatalog();
const times = [];
let positives = 0, detected = 0, hits = 0, picks = 0, relevant = 0, blocked = 0;
const temp = await mkdtemp(join(tmpdir(), 'picker-benchmark-'));
try {
  for (const [name, labels, files] of cases) {
    const repo = files ? join(temp, name) : join(fixtures, 'repos', name);
    if (files) {
      await mkdir(repo);
      for (const [path, data] of Object.entries(files)) await writeFile(join(repo, path), data);
    }
    const expected = new Set(['secrets', ...labels.split(' ').filter(Boolean)]);
    const client = await fixtureClient(join(fixtures, 'skills-sh.json'));
    const start = performance.now();
    const profile = await fingerprintRepo(repo, catalog);
    const plan = await buildPlan({ profile, catalog, client, resolveCommit: client.resolveCommit,
      options: { now: Date.parse('2026-12-09T00:00:00Z') } });
    times.push(performance.now() - start);
    const found = Object.keys(profile.capabilities).filter(id => profile.capabilities[id].present);
    const covered = new Set();
    for (const { capability, skill } of plan.picks) {
      const matches = skill.id.startsWith('example-org/' + capability + '-skills/') || shared[skill.id]?.includes(capability);
      if (expected.has(capability) && matches) {
        relevant++;
        covered.add(capability);
      }
    }
    positives += expected.size;
    detected += found.length;
    hits += found.filter(id => expected.has(id)).length;
    picks += plan.picks.length;
    blocked += plan.blockedByAudit.length;
    const gaps = [...expected].filter(id => !covered.has(id));
    const extra = found.filter(id => !expected.has(id));
    console.log(name, 'uncovered:', gaps.join(',') || '-', 'unexpected:', extra.join(',') || '-');
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
const ratio = (a, b) => b ? a + '/' + b + ' (' + (100 * a / b).toFixed(2) + '%)' : 'n/a';
times.sort((a, b) => a - b);
const percentile = p => times[Math.ceil(times.length * p) - 1].toFixed(2);
console.log(cases.length, 'projects');
console.log('Detection precision', ratio(hits, detected));
console.log('Detection recall', ratio(hits, positives));
console.log('False positive rate', ratio(detected - hits, cases.length * catalog.capabilities.length - positives));
console.log('Pick relevance', ratio(relevant, picks));
console.log('Blocked by audit', blocked);
console.log('Fingerprint + plan (ms) p50', percentile(.5), 'p95', percentile(.95), process.version, process.platform, process.arch);
