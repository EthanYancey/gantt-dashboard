#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function collectTests(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name));
  const tests = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      tests.push(...collectTests(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
      tests.push(fullPath);
    }
  }
  return tests;
}

const target = process.argv[2];
if (!target) {
  process.stderr.write('Usage: node scripts/run-tests.mjs <test-directory>\n');
  process.exit(2);
}

let directory;
try {
  directory = path.resolve(target);
  if (!fs.statSync(directory).isDirectory()) throw new Error('not a directory');
} catch {
  process.stderr.write(`Test directory not found: ${target}\n`);
  process.exit(2);
}

const tests = collectTests(directory);
if (tests.length === 0) {
  process.stderr.write(`No .test.mjs files found under: ${target}\n`);
  process.exit(2);
}

const result = spawnSync(process.execPath, ['--test', ...tests], {
  stdio: 'inherit',
  env: {
    ...process.env,
    GANTT_DASHBOARD_WALL_ROOT: process.env.GANTT_DASHBOARD_WALL_ROOT
      ?? path.join(os.tmpdir(), 'gtd-wall-tests-${pid}'),
  },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
