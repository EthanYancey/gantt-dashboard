import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('npm package stays slim and excludes stale README media', () => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-pack-cache-'));
  try {
    const output = execFileSync(
      'npm',
      ['pack', '--dry-run', '--json', '--ignore-scripts'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, npm_config_cache: cache },
      },
    );
    const pack = JSON.parse(output)[0];
    const paths = pack.files.map((file) => file.path);

    assert.ok(pack.size <= 700_000, `npm tarball is ${pack.size} bytes`);
    assert.ok(pack.unpackedSize <= 2_100_000, `unpacked package is ${pack.unpackedSize} bytes`);
    assert.equal(pack.files.length, 101);
    assert.deepEqual(paths.filter((file) => file.startsWith('assets/')), [
      'assets/dashboard-preview.webp',
      'assets/progress-wall-preview.webp',
    ]);
    for (const stale of [
      'assets/dashboard-overview.webp',
      'assets/dashboard-goal-scope.webp',
      'assets/dashboard-progress.webp',
      'assets/dashboard-details.webp',
    ]) {
      assert.equal(paths.includes(stale), false, stale);
    }
  } finally {
    fs.rmSync(cache, { recursive: true, force: true });
  }
});
