import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { downloadRelease } from "../deploy/automation/release-source.mjs";

test("downloads both immutable objects with the fixed instance role and internal endpoint", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-source-")); const calls = [];
  try {
    const files = downloadRelease({ releaseId: "a".repeat(64), bucket: "gantt-delivery-staging-1826911494428928", destination: join(root, "stage"), run: (_name, args) => { calls.push(args); return ""; } });
    assert.equal(calls.length, 2);
    assert.ok(calls.every((args) => args.includes("EcsRamRole") && args.includes("gantt-release-reader")));
    assert.equal(files.manifestPath.endsWith("/manifest.json"), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
