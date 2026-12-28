import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { restoreAppRoot, switchAppRoot } from "../deploy/automation/app-switch.mjs";

test("real-directory switch preserves legacy and supports rollback", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-switch-")), app = join(root, "app"), releases = join(root, "releases"), id = "a".repeat(64), newer = "b".repeat(64);
  try {
    mkdirSync(app); writeFileSync(join(app, "version"), "legacy"); mkdirSync(join(releases, id), { recursive: true }); writeFileSync(join(releases, id, "version"), "one"); mkdirSync(join(releases, newer), { recursive: true }); writeFileSync(join(releases, newer, "version"), "two");
    const first = switchAppRoot({ appRoot: app, releasesRoot: releases, releaseId: id }); assert.ok(first.legacy); assert.equal(existsSync(first.legacy), true);
    assert.throws(() => readlinkSync(app));
    const second = switchAppRoot({ appRoot: app, releasesRoot: releases, releaseId: newer, currentReleaseId: id });
    assert.equal(second.previousReleaseId, id); assert.equal(existsSync(join(releases, id)), true);
    restoreAppRoot({ appRoot: app, releasesRoot: releases, previousReleaseId: id, legacyPath: null, currentReleaseId: newer });
    assert.equal(existsSync(join(releases, newer)), true); assert.equal(existsSync(join(app, "version")), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
