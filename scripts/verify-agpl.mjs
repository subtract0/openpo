#!/usr/bin/env node
/**
 * OpenPO v2 AGPLv3 Clean-Deletion Gate
 * Temporarily backs up and removes `ee/`, proves full build + typecheck + Vitest pass
 * under pure AGPLv3 with zero enterprise modules, and always restores `ee/` in finally.
 */
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const eeDir = path.join(rootDir, 'ee');
const backupDir = path.join(os.tmpdir(), `openpo-ee-backup-${Date.now()}`);
const hadEe = fs.existsSync(eeDir);

if (hadEe) {
  fs.cpSync(eeDir, backupDir, { recursive: true });
  fs.rmSync(eeDir, { recursive: true, force: true });
  console.log('[verify:agpl] Removed ee/ for clean-deletion verification.');
}

const pnpmCmd = process.env.npm_execpath
  ? `"${process.execPath}" "${process.env.npm_execpath}"`
  : 'pnpm';

try {
  cp.execSync(`${pnpmCmd} -r build && ${pnpmCmd} -r typecheck && ${pnpmCmd} test`, {
    cwd: rootDir,
    stdio: 'inherit',
  });
  console.log('\n[verify:agpl] PASSED — Pure AGPLv3 build, typecheck, and Vitest green without ee/.');
} finally {
  if (hadEe && fs.existsSync(backupDir)) {
    fs.cpSync(backupDir, eeDir, { recursive: true });
    fs.rmSync(backupDir, { recursive: true, force: true });
    console.log('[verify:agpl] Restored ee/ directory.');
  }
}
