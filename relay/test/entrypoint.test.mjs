import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runDeployment } from "../deploy/automation/entrypoint.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "gd-entry-"));
  const paths = { stateRoot: join(root, "state"), appRoot: join(root, "opt/app"), releasesRoot: join(root, "opt/releases"), serviceUnit: join(root, "etc/unit"), caddyFile: join(root, "etc/caddy"), database: join(root, "db.sqlite") };
  mkdirSync(paths.appRoot, { recursive: true }); mkdirSync(join(root, "etc"), { recursive: true }); mkdirSync(paths.releasesRoot, { recursive: true });
  writeFileSync(paths.serviceUnit, "unit"); writeFileSync(paths.caddyFile, "caddy");
  const id = "a".repeat(64);
  const adapters = {
    download: () => ({}),
    extract: ({ destination }) => { mkdirSync(join(destination, "relay/deploy"), { recursive: true }); writeFileSync(join(destination, "relay/deploy/gantt-relay.service"), "unit"); writeFileSync(join(destination, "relay/deploy/Caddyfile"), "caddy"); return { releaseId: id, manifest: { databaseChange: "none", archive: { sha256: "b".repeat(64) } } }; },
    schema: () => "sha256:" + "c".repeat(64), reload: () => {}, verify: async () => {},
  };
  return { root, paths, id, adapters };
}

test("first deployment switches app root, reloads, verifies and records lineage", async () => {
  const f = fixture();
  try {
    const result = await runDeployment({ operation: "deploy", releaseId: f.id, paths: f.paths, adapters: f.adapters });
    assert.equal(result.result, "deployed");
    const state = JSON.parse(readFileSync(join(f.paths.stateRoot, "state.json"), "utf8"));
    assert.equal(state.current, f.id); assert.equal(state.rollbackLineage.length, 1);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test("failed health restores legacy directory and does not commit state", async () => {
  const f = fixture(); let checks = 0;
  try {
    await assert.rejects(() => runDeployment({ operation: "deploy", releaseId: f.id, paths: f.paths, adapters: { ...f.adapters, verify: async () => { checks += 1; if (checks === 1) throw new Error("bad health"); } } }), /previous runtime restored/);
    assert.equal(checks, 2);
    assert.equal(readFileSync(join(f.paths.serviceUnit), "utf8"), "unit");
    await assert.rejects(() => runDeployment({ operation: "rollback", releaseId: f.id, paths: f.paths, adapters: f.adapters }), /unresolved deployment transaction/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
