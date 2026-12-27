import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { restoreAppRoot, switchAppRoot } from "../deploy/automation/app-switch.mjs";

test("first switch preserves legacy directory and atomically points app root at release", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-switch-"));
  try {
    const app = join(root, "app"), releases = join(root, "releases"), id = "a".repeat(64), newer = "b".repeat(64);
    mkdirSync(app); mkdirSync(join(releases, id), { recursive: true }); mkdirSync(join(releases, newer), { recursive: true });
    const first = switchAppRoot({ appRoot: app, releasesRoot: releases, releaseId: id }); assert.ok(first.legacy);
    assert.equal(realpathSync(app), realpathSync(join(releases, id)));
    const second = switchAppRoot({ appRoot: app, releasesRoot: releases, releaseId: newer });
    assert.equal(realpathSync(app), realpathSync(join(releases, newer)));
    restoreAppRoot({ appRoot: app, releasesRoot: releases, previousReleaseId: id, legacyPath: null });
    assert.equal(realpathSync(app), realpathSync(join(releases, id)));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
