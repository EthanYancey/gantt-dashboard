import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildWallCloudPlaintext,
  createWallCloudKey,
  decryptWallCloudSnapshot,
  encryptWallCloudSnapshot,
  ensureWallCloudKey,
  importWallCloudKey,
  parseWallCloudKeyFragment,
  wallCloudKeyFragment,
} from '../skills/gantt-dashboard/scripts/lib/wall-cloud.mjs';
import { resolveWallRoot } from '../skills/gantt-dashboard/scripts/lib/wall-store.mjs';

test('wall cloud key encrypts and decrypts the allowlisted snapshot without local paths', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-wall-cloud-'));
  const root = path.join(temp, 'wall');
  fs.mkdirSync(root, { recursive: true });
  const key = ensureWallCloudKey({ root });
  assert.equal(wallCloudKeyFragment(key), `wall-key=${key}`);
  assert.equal(parseWallCloudKeyFragment(`#wall-key=${key}`), key);
  assert.equal(importWallCloudKey(key, { root }), key);

  const plaintext = buildWallCloudPlaintext({ root, now: new Date('2026-12-18T08:05:00.000Z') });
  assert.equal(plaintext.schemaVersion, 1);
  assert.deepEqual(plaintext.items, []);

  const envelope = encryptWallCloudSnapshot(plaintext, { key });
  assert.equal(envelope.version, 1);
  assert.equal(envelope.algorithm, 'AES-256-GCM');
  assert.deepEqual(decryptWallCloudSnapshot(envelope, { key }), plaintext);
  assert.throws(
    () => decryptWallCloudSnapshot(envelope, { key: createWallCloudKey() }),
    /could not be decrypted/i,
  );
  fs.rmSync(temp, { recursive: true, force: true });
});

test('wall cloud plaintext omits projectHome and goalId while keeping display fields', () => {
  const root = resolveWallRoot({ env: { GANTT_DASHBOARD_WALL_ROOT: '/tmp/gd-wall-cloud-plaintext' } });
  const plaintext = buildWallCloudPlaintext({ root, now: new Date() });
  for (const item of plaintext.items) {
    assert.equal(Object.hasOwn(item, 'projectHome'), false);
    assert.equal(Object.hasOwn(item, 'goalId'), false);
    assert.equal(typeof item.projectName, 'string');
    assert.equal(typeof item.progress, 'number');
  }
});
