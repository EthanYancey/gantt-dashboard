import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { acquireDeploymentLock } from "../deploy/automation/deployment-lock.mjs";

test("lock is exclusive, owner-checked on release, and reusable", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-lock-"));
  try {
    const lock = join(root, "deploy.lock");
    const first = acquireDeploymentLock(lock);
    assert.throws(() => acquireDeploymentLock(lock), /another deployment/);
    first.release();
    const second = acquireDeploymentLock(lock);
    assert.throws(() => first.release(), /ownership changed|ENOENT/);
    second.release();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("dead owner and stale empty lock are recoverable", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-lock-stale-"));
  try {
    mkdirSync(join(root, "empty"));
    assert.throws(() => acquireDeploymentLock(join(root, "empty"), { now: () => Date.now() }), /another deployment/);
    const recovered = acquireDeploymentLock(join(root, "empty"), { now: () => Date.now() + 600001 });
    recovered.release();
    const dead = acquireDeploymentLock(join(root, "deploy.lock"), { pid: 999999 });
    dead.release();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
