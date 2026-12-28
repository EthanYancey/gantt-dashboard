import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { atomicWriteJson, emptyState, readDeploymentState, readJson } from "../deploy/automation/state-store.mjs";

test("deployment state round-trips atomically with owner-only file mode", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-state-"));
  try {
    const path = join(root, "private/state.json");
    const state = emptyState();
    state.current = "a".repeat(64);
    state.rollbackLineage = [state.current];
    atomicWriteJson(path, state);
    assert.deepEqual(readDeploymentState(path), state);
    assert.equal(readFileSync(path, "utf8").endsWith("\n"), true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("missing state is fresh while corrupt or unknown state fails closed", () => {
  const root = mkdtempSync(join(tmpdir(), "gd-state-bad-"));
  try {
    assert.deepEqual(readDeploymentState(join(root, "missing.json")), emptyState());
    const corrupt = join(root, "corrupt.json");
    writeFileSync(corrupt, "{not-json");
    assert.throws(() => readJson(corrupt), /invalid JSON state/);
    const unknown = join(root, "unknown.json");
    atomicWriteJson(unknown, { schemaVersion: 2 });
    assert.throws(() => readDeploymentState(unknown), /unsupported deployment state/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
