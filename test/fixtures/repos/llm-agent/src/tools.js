import { execSync } from 'node:child_process';
export const run = (cmd) => execSync(cmd).toString();
