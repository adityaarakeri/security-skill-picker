/**
 * Small client for the skills.sh directory.
 *
 * Two ways in:
 *  - v1 API (/api/v1/...): documented, expects a Vercel OIDC token.
 *  - public search (/api/search): the endpoint the `skills` CLI itself calls
 *    for `npx skills find`. Used when no token is set or v1 refuses us.
 *
 * Both return a similar skill shape; normalizeSkill() flattens the differences.
 */

const DEFAULT_BASE = 'https://skills.sh';
const SAFE_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,255}$/;

/**
 * @param {{fetchImpl?: typeof fetch, token?: string, base?: string, timeoutMs?: number}} [opts]
 */
export function createSkillsClient(opts = {}) {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const token = opts.token ?? process.env.VERCEL_OIDC_TOKEN ?? '';
  const base = (opts.base ?? DEFAULT_BASE).replace(/\/+$/, '');
  const timeoutMs = opts.timeoutMs ?? 10_000;
  let v1Usable = Boolean(token);
  const modesUsed = new Set();

  async function getJson(path, { auth = false } = {}) {
    const headers = { accept: 'application/json', 'user-agent': 'security-skill-picker' };
    if (auth && token) headers.authorization = `Bearer ${token}`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(`${base}${path}`, { headers, signal: controller.signal, redirect: 'error' });
        if (res.status === 429 && attempt === 0) {
          const wait = Math.min(Number(res.headers?.get?.('retry-after') ?? 2), 30) * 1000;
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
        const body = res.ok ? await res.json() : null;
        return { status: res.status, body };
      } finally {
        clearTimeout(timer);
      }
    }
    return { status: 429, body: null };
  }

  /**
   * Search the directory.
   * @param {string} query
   * @param {{limit?: number}} [o]
   * @returns {Promise<ReturnType<typeof normalizeSkill>[]>}
   */
  async function search(query, o = {}) {
    const limit = o.limit ?? 50;
    if (v1Usable) {
      try {
        const q = new URLSearchParams({ q: query, limit: String(limit) });
        const { status, body } = await getJson(`/api/v1/skills/search?${q}`, { auth: true });
        if (status === 401 || status === 403 || status === 404) {
          v1Usable = false; // fall through to the public endpoint for the rest of the run
        } else if (body && Array.isArray(body.data)) {
          modesUsed.add('v1');
          return body.data.map(normalizeSkill).filter(Boolean);
        }
      } catch {
        v1Usable = false;
      }
    }
    const q = new URLSearchParams({ q: query });
    const { status, body } = await getJson(`/api/search?${q}`);
    if (!body) throw new Error(`skills.sh search for "${query}" failed with HTTP ${status}`);
    modesUsed.add('public');
    const list = Array.isArray(body.skills) ? body.skills : Array.isArray(body.data) ? body.data : [];
    return list.slice(0, limit).map(normalizeSkill).filter(Boolean);
  }

  /**
   * Fetch partner security audits for one skill and boil them down.
   * @returns {Promise<{status: 'pass'|'warn'|'fail'|'unaudited'|'unknown', highestRisk: string|null, audits: object[]}>}
   */
  async function audit(source, slug) {
    const path = `/api/v1/skills/audit/${source.split('/').map(encodeURIComponent).join('/')}/${encodeURIComponent(slug)}`;
    try {
      const { status, body } = await getJson(path, { auth: true });
      if (status === 404) return { status: 'unaudited', highestRisk: null, audits: [] };
      if (!body || !Array.isArray(body.audits)) return { status: 'unknown', highestRisk: null, audits: [] };
      return summarizeAudits(body.audits);
    } catch {
      return { status: 'unknown', highestRisk: null, audits: [] };
    }
  }

  /**
   * The files skills.sh holds for a skill at lookup time.
   * Tries the v1 detail endpoint, then the download endpoint the `skills` CLI uses.
   * @returns {Promise<{files: {path: string, contents: string}[], hash: string|null, via: string}|null>}
   */
  async function snapshot(source, slug) {
    const enc = (s) => s.split('/').map(encodeURIComponent).join('/');
    try {
      const { body } = await getJson(`/api/v1/skills/${enc(source)}/${encodeURIComponent(slug)}`, { auth: true });
      if (body && Array.isArray(body.files)) return { files: body.files, hash: body.hash ?? null, via: 'v1-detail' };
    } catch {
      // fall through
    }
    const [owner, repo] = source.split('/');
    try {
      const { body } = await getJson(`/api/download/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(slug)}`);
      if (body && Array.isArray(body.files)) return { files: body.files, hash: null, via: 'download' };
    } catch {
      // fall through
    }
    return null;
  }

  /** Owners skills.sh lists as official first-party publishers. Empty if unavailable. */
  async function curatedOwners() {
    try {
      const { body } = await getJson('/api/v1/skills/curated', { auth: true });
      const groups = Array.isArray(body) ? body : body?.owners ?? body?.data ?? body?.groups ?? [];
      return groups.map((g) => String(g?.owner ?? '').toLowerCase()).filter((o) => /^[a-z0-9][a-z0-9-]*$/.test(o));
    } catch {
      return [];
    }
  }

  return { search, audit, snapshot, curatedOwners, modes: () => [...modesUsed] };
}

const RISK_ORDER = ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** Reduce several partner audits to one verdict: any fail wins, then any warn or medium+ risk. */
export function summarizeAudits(audits) {
  const cleaned = audits.map((a) => ({
    provider: ['Snyk', 'Socket', 'Gen Agent Trust Hub'].includes(a.provider) ? a.provider : 'other',
    status: ['pass','warn','fail'].includes(String(a.status).toLowerCase()) ? a.status.toLowerCase() : 'unknown',
    riskLevel: RISK_ORDER.includes(String(a.riskLevel).toUpperCase()) ? String(a.riskLevel).toUpperCase() : null,
    auditedAt: Number.isFinite(Date.parse(a.auditedAt)) ? new Date(a.auditedAt).toISOString() : null,
  }));
  const highestRisk = cleaned.reduce((acc, a) => {
    const i = RISK_ORDER.indexOf(a.riskLevel);
    return i > RISK_ORDER.indexOf(acc) ? a.riskLevel : acc;
  }, null);
  let status = 'unaudited';
  if (cleaned.length > 0) status = 'pass';
  if (cleaned.some((a) => a.status === 'warn') || RISK_ORDER.indexOf(highestRisk) >= 2) status = 'warn';
  if (cleaned.some((a) => !['pass', 'warn', 'fail'].includes(a.status))) status = 'unknown';
  if (cleaned.some((a) => a.status === 'fail')) status = 'fail';
  return { status, highestRisk, audits: cleaned };
}

/**
 * Flatten v1 and public search results into one shape.
 * Never forward arbitrary names or URLs from search responses.
 */
export function normalizeSkill(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? '');
  const name = String(raw.name ?? '');
  const slug = String(raw.slug ?? (id.includes('/') ? id.split('/').pop() : name));
  const source = String(raw.source ?? '');
  const installSource = String(raw.installUrl ?? source);
  if (!slug || !source || !SAFE_TOKEN.test(id || source + '/' + slug) || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(slug) || !SAFE_TOKEN.test(source)) {
    return null;
  }
  return {
    id: id || `${source}/${slug}`,
    name: slug,
    slug,
    source,
    installSource: installSource === source ? source : 'unsupported',
    installs: Number.isSafeInteger(Number(raw.installs)) && Number(raw.installs) > 0 ? Number(raw.installs) : 0,
    isDuplicate: raw.isDuplicate === true,
    url: `https://skills.sh/${source}/${slug}`,
  };
}
