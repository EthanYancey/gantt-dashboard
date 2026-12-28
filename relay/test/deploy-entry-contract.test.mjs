import assert from "node:assert/strict";
import test from "node:test";
import { parseCommandLine, parseInvocation, releasePaths } from "../deploy/automation/entry-contract.mjs";

const id = "a".repeat(64);

test("fixed entry accepts only operation and content-addressed release id", () => {
  assert.deepEqual(parseInvocation({ operation: "deploy", releaseId: id }), { operation: "deploy", releaseId: id });
  assert.deepEqual(parseCommandLine(["--operation=rollback", `--release-id=${id}`]).operation, "rollback");
  assert.throws(() => parseInvocation({ operation: "shell", releaseId: id }), /operation must/);
  assert.throws(() => parseInvocation({ operation: "deploy", releaseId: "../release" }), /lowercase SHA-256/);
  assert.throws(() => parseCommandLine(["--operation=deploy", "--release-id=ok;id"]), /unsupported|SHA-256/);
});

test("all derived paths remain below the root-owned state directory", () => {
  const paths = releasePaths("/var/lib/gantt-deploy", id);
  assert.equal(paths.target, `/var/lib/gantt-deploy/releases/${id}`);
  assert.equal(paths.journal, "/var/lib/gantt-deploy/transaction.json");
  assert.ok(Object.values(paths).every((path) => path.startsWith("/")));
  assert.throws(() => releasePaths("relative", id), /absolute/);
});
