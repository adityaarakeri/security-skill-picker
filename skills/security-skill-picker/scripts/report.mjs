#!/usr/bin/env node
import { constants, openSync, fstatSync, closeSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadCatalog } from './lib/catalog.mjs';

const usage = 'Usage: node report.mjs --plan plan.json [--compare previous-plan.json] [--format markdown|json]';
const catalog = loadCatalog().capabilities;
const known = new Set(catalog.map(c => c.id));

function requireValid(ok) {
  if (!ok) throw new Error('Invalid plan');
}

function readPlan(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    requireValid(stat.isFile() && stat.size <= 16 * 1024 * 1024);
    return JSON.parse(readFileSync(fd, 'utf8'));
  } finally {
    closeSync(fd);
  }
}

// Only catalog labels, counts and fixed status strings leave this process.
function summarize(plan) {
  requireValid(plan.tool === 'security-skill-picker' && plan.schema === 3 &&
    typeof plan.policy.fitChecked === 'boolean');
  const rows = new Map();
  for (const key of ['skipped', 'overCap', 'picks', 'blockedByAudit', 'searchErrors']) {
    requireValid(Array.isArray(plan[key]));
    for (const item of plan[key]) requireValid(known.has(item.capability));
  }
  for (const item of plan.skipped) {
    rows.set(item.capability, { status: item.reason === 'skipped on request (--skip)' ? 'excluded' : 'gap' });
  }
  for (const item of plan.overCap) rows.set(item.capability, { status: 'over limit' });
  for (const pick of plan.picks) {
    const row = rows.get(pick.capability) ?? { status: 'recommended', selections: [] };
    requireValid(row.selections && typeof pick.skill.id === 'string' &&
      ['pass', 'warn', 'unaudited'].includes(pick.audit.status) &&
      (pick.pin === null || /^[a-f0-9]{40}$/.test(pick.pin.commit)));
    row.selections.push(JSON.stringify([pick.skill.id, pick.pin?.commit, pick.audit.status]));
    if (pick.audit.status !== 'pass' || !pick.pin) row.caution = true;
    rows.set(pick.capability, row);
  }
  return {
    rows,
    totals: {
      fitChecked: plan.policy.fitChecked,
      picks: plan.picks.length,
      recommended: [...rows.values()].filter(r => r.selections).length,
      gaps: [...rows.values()].filter(r => ['gap', 'over limit'].includes(r.status)).length,
      blocked: plan.blockedByAudit.length,
      searchErrors: plan.searchErrors.length,
    },
  };
}

function report(current, previous) {
  const capabilities = [];
  for (const { id, label } of catalog) {
    const now = current.rows.get(id);
    const before = previous?.rows.get(id);
    if (!now && !before) continue;
    const row = { id, label, status: now?.status ?? 'absent', caution: Boolean(now?.caution) };
    if (previous) {
      row.previous = before?.status ?? 'absent';
      row.changed = JSON.stringify(now) !== JSON.stringify(before);
    }
    capabilities.push(row);
  }
  return { current: current.totals, previous: previous?.totals, capabilities };
}

function markdown(data) {
  const count = (n, singular, plural = singular + 's') => n + ' ' + (n === 1 ? singular : plural);
  const summary = t => [
    t.fitChecked ? 'Fit checked' : 'Preview only', count(t.picks, 'pick'),
    count(t.recommended, 'capability', 'capabilities') + ' with picks', count(t.gaps, 'gap'),
    count(t.blocked, 'blocked skill'), count(t.searchErrors, 'search error'),
  ].join(' · ');
  const lines = ['# Security skill coverage', '', summary(data.current)];
  if (data.previous) lines.push('', 'Previous — ' + summary(data.previous));
  lines.push('', 'This summarizes recommendations only. No review or approval is implied.', '');
  for (const row of data.capabilities) {
    const change = row.changed ? (row.previous === row.status ? ' (selection changed)' : ' (was ' + row.previous + ')') : '';
    lines.push('- ' + row.label + ' — ' + row.status + change +
      (row.caution ? ' · check audit or missing pin' : ''));
  }
  return lines.join('\n');
}

try {
  const { values } = parseArgs({ options: {
    plan: { type: 'string' }, compare: { type: 'string' },
    format: { type: 'string', default: 'markdown' }, help: { type: 'boolean' },
  } });
  if (values.help) console.log(usage);
  else {
    requireValid(values.plan && ['json', 'markdown'].includes(values.format));
    const data = report(summarize(readPlan(values.plan)),
      values.compare === undefined ? undefined : summarize(readPlan(values.compare)));
    console.log(values.format === 'json' ? JSON.stringify(data, null, 2) : markdown(data));
  }
} catch {
  console.error('Cannot read report options or a supported schema 3 plan. ' + usage);
  process.exitCode = 1;
}
