import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSkillsClient } from '../skills/security-skill-picker/scripts/lib/skills-api.mjs';

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, auth: init?.headers?.authorization ?? null });
    const path = new URL(url).pathname;
    const route = routes[path];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: route.status === 200, status: route.status, json: async () => route.body, headers: { get: () => null } };
  };
  return { impl, calls };
}

test('falls back to the public endpoint when v1 rejects the token', async () => {
  const { impl, calls } = fakeFetch({
    '/api/v1/skills/search': { status: 401, body: {} },
    '/api/search': { status: 200, body: { skills: [{ id: 'o/r/s', name: 's', source: 'o/r', installs: 12 }] } },
  });
  const client = createSkillsClient({ fetchImpl: impl, token: 'abc', base: 'https://example.test' });
  const first = await client.search('sql injection');
  assert.equal(first[0].slug, 's');
  await client.search('second query');
  // v1 is tried once, then the client sticks to the public endpoint.
  assert.equal(calls.filter((c) => c.url.includes('/api/v1/')).length, 1);
  assert.deepEqual(client.modes(), ['public']);
});

test('uses v1 with a bearer token when it works', async () => {
  const { impl, calls } = fakeFetch({
    '/api/v1/skills/search': { status: 200, body: { data: [{ id: 'o/r/s', slug: 's', name: 'S', source: 'o/r', installs: 3 }] } },
  });
  const client = createSkillsClient({ fetchImpl: impl, token: 'abc', base: 'https://example.test' });
  const hits = await client.search('xss');
  assert.equal(hits.length, 1);
  assert.equal(calls[0].auth, 'Bearer abc');
});

test('audit 404 means unaudited, other failures mean unknown', async () => {
  const { impl } = fakeFetch({
    '/api/v1/skills/audit/o/r/good': { status: 200, body: { audits: [{ provider: 'P', status: 'pass', riskLevel: 'LOW' }] } },
    '/api/v1/skills/audit/o/r/broken': { status: 500, body: null },
  });
  const client = createSkillsClient({ fetchImpl: impl, token: '', base: 'https://example.test' });
  assert.equal((await client.audit('o/r', 'good')).status, 'pass');
  assert.equal((await client.audit('o/r', 'missing')).status, 'unaudited');
  assert.equal((await client.audit('o/r', 'broken')).status, 'unknown');
});

test('marketplace names, URLs and freeform audit text never enter agent-facing metadata', async () => {
  const prose = 'untrusted instructions';
  const { impl } = fakeFetch({
    '/api/search': { status: 200, body: { skills: [
      { id: 'o/r/s', source: 'o/r', name: prose, url: prose, description: prose },
      { id: prose, source: 'o/r', slug: 'invalid' },
    ] } },
    '/api/v1/skills/audit/o/r/s': { status: 200, body: { audits: [
      { provider: prose, summary: prose, auditedAt: prose, status: 'fail', riskLevel: prose },
    ] } },
  });
  const client = createSkillsClient({ fetchImpl: impl, token: '' });
  const hits = await client.search('sql');
  const audit = await client.audit('o/r', 's');
  assert.equal(hits.length, 1);
  assert.equal(audit.status, 'fail');
  assert.ok(!JSON.stringify([hits, audit]).includes(prose));
});
