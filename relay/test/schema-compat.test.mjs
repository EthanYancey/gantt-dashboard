import assert from "node:assert/strict";
import test from "node:test";
import { canAutoCompensate, canManualRollback, schemaFingerprint } from "../deploy/automation/schema-compat.mjs";

test("schema fingerprint is independent of row order", () => {
  const rows = [{ type: "table", name: "b", tbl_name: "b", sql: "CREATE TABLE b(x)" }, { type: "table", name: "a", tbl_name: "a", sql: "CREATE TABLE a(x)" }];
  assert.equal(schemaFingerprint(rows), schemaFingerprint([...rows].reverse()));
  assert.notEqual(schemaFingerprint(rows), schemaFingerprint([{ ...rows[0], sql: "changed" }, rows[1]]));
});

test("automatic compensation requires no database change and an unchanged observed schema", () => {
  assert.equal(canAutoCompensate({ databaseChange: "none", beforeSchema: "sha256:a", afterSchema: "sha256:a" }), true);
  assert.equal(canAutoCompensate({ databaseChange: "none", beforeSchema: "sha256:a", afterSchema: "sha256:b" }), false);
  assert.equal(canAutoCompensate({ databaseChange: "data", beforeSchema: "sha256:a", afterSchema: "sha256:a" }), false);
});

test("manual rollback stays inside the recorded compatible lineage", () => {
  const s = "sha256:a";
  const target = { releaseId: "a", schemaAfter: s, schemaBefore: s, databaseChange: "none" };
  assert.equal(canManualRollback({ currentSchema: s, targetRecord: target, lineage: [target] }), true);
  assert.equal(canManualRollback({ currentSchema: "sha256:b", targetRecord: target, lineage: [target] }), false);
  assert.equal(canManualRollback({ currentSchema: s, targetRecord: target, lineage: [{ ...target, databaseChange: "schema" }] }), false);
});
