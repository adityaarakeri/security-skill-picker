#!/usr/bin/env node
// Check the skill folder the way a skill loader would: frontmatter, name, description, referenced files.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadCatalog } from '../skills/security-skill-picker/scripts/lib/catalog.mjs';

const dir = join(import.meta.dirname, '..', 'skills', 'security-skill-picker');
const errors = [];
const md = readFileSync(join(dir, 'SKILL.md'), 'utf8');
const fm = md.match(/^---\n([\s\S]*?)\n---\n/);
if (!fm) errors.push('SKILL.md has no frontmatter');
const field = (k) => fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim();
const name = field('name');
const description = field('description');
if (name !== 'security-skill-picker') errors.push(`name "${name}" must match the folder name`);
if (!description) errors.push('description is missing');
else if (description.length > 1024) errors.push(`description is ${description.length} chars, limit is 1024`);
if (/[<>]/.test(description ?? '')) errors.push('description must not contain angle brackets');
for (const ref of ['scripts/fingerprint.mjs', 'scripts/select.mjs', 'scripts/install.mjs', 'scripts/verify-lock.mjs', 'scripts/redact.mjs', 'agents/security-skill-reviewer.md', 'references/capabilities.json', 'references/report-template.md']) {
  if (!existsSync(join(dir, ref))) errors.push(`missing ${ref}`);
}
if (md.includes('\u2014')) errors.push('SKILL.md contains an em dash');
const agent = readFileSync(join(dir, 'agents', 'security-skill-reviewer.md'), 'utf8');
const tools = agent.match(/^tools:\s*(.+)$/m)?.[1].split(',').map((t) => t.trim()) ?? [];
const allowed = new Set(['Read', 'Grep', 'Glob']);
if (tools.length === 0 || tools.some((t) => !allowed.has(t))) errors.push(`reviewer agent must be read-only (Read, Grep, Glob), got: ${tools.join(', ') || 'none'}`);
try { loadCatalog(); } catch (e) { errors.push(`catalog: ${e.message}`); }
if (errors.length) { console.error(errors.map((e) => `- ${e}`).join('\n')); process.exit(1); }
console.log('Skill looks valid.');
