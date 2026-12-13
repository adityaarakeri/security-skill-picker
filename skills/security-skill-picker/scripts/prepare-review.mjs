#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createSkillsClient } from './lib/skills-api.mjs';
import { prepareReview } from './lib/review.mjs';

const { values } = parseArgs({ options: {
  plan: { type: 'string', default: '.security-review/plan.json' },
  sha256: { type: 'string' }, approved: { type: 'string' }, directory: { type: 'string' },
  packet: { type: 'boolean' },
  help: { type: 'boolean' },
} });
if (values.help) {
  console.log('Usage: node prepare-review.mjs --plan file --sha256 digest --approved owner/repo/slug@commit --directory /trusted/checkout/skill [--packet]');
} else {
  try {
    const packet = await prepareReview({ ...values, raw: await readFile(values.plan), repo: process.cwd(), client: createSkillsClient() });
    if (values.packet && process.stdout.isTTY) throw new Error('Pipe packets directly to an isolated reviewer');
    const { id, commit, digest, audit, capability } = packet;
    process.stdout.write(JSON.stringify(values.packet ? packet : { id, commit, digest, audit, capability }) + '\n');
  } catch (err) {
    console.error(err instanceof SyntaxError || err.code ? 'Invalid or unreadable review input' : err.message);
    process.exitCode = 1;
  }
}
