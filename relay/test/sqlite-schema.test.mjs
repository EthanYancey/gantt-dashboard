import assert from "node:assert/strict";
import test from "node:test";
import { readSchemaFingerprint } from "../deploy/automation/sqlite-schema.mjs";
import { schemaFingerprint } from "../deploy/automation/schema-compat.mjs";

test("reads sqlite schema in read-only mode and normalizes order", () => {
  let args; const rows = [{ type: "table", name: "t", tbl_name: "t", sql: "CREATE TABLE t(x)" }];
  const value = readSchemaFingerprint("/var/lib/gantt-relay/relay.sqlite", { run: (_name, a) => { args = a; return JSON.stringify(rows); } });
  assert.equal(args[0], "-readonly");
  assert.equal(value, schemaFingerprint(rows));
  assert.throws(() => readSchemaFingerprint("relative"), /absolute/);
});
