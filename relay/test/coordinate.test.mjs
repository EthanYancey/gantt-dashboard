import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { coordinateDeployment } from "../deploy/automation/coordinate.mjs";

test("coordinates lock, schema, apply and verify", async () => {
  const root = mkdtempSync(join(tmpdir(), "gd-coordinate-"));
  try {
    const calls = [];
    await coordinateDeployment({ operation: "deploy", releaseId: "b".repeat(64), statePath: join(root, "state.json"), lockPath: join(root, "lock"), inspectSchema: async () => calls.push("schema"), prepare: async () => ({}), apply: async () => calls.push("apply"), verify: async () => calls.push("verify"), restore: async () => calls.push("restore") });
    assert.deepEqual(calls, ["schema", "apply", "verify"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
