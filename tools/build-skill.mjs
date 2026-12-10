#!/usr/bin/env node
// Package skills/security-skill-picker as dist/security-skill-picker.skill (a zip with the folder at the top level).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const out = join(root, 'dist', 'security-skill-picker.skill');
mkdirSync(join(root, 'dist'), { recursive: true });
rmSync(out, { force: true });
try {
  execFileSync('zip', ['-r', '-q', '-X', out, 'security-skill-picker', '-x', '*.DS_Store'], { cwd: join(root, 'skills'), stdio: 'inherit' });
} catch (err) {
  console.error('Packaging needs the `zip` command. Install it (apt install zip, brew install zip) and try again.');
  process.exit(err.status ?? 1);
}
console.log(`Built ${out}`);
