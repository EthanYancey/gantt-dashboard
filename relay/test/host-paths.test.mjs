import assert from "node:assert/strict";
import test from "node:test";
import { HOST_PATHS, assertHostPaths } from "../deploy/automation/host-paths.mjs";

test("host path map matches the inspected ECS layout", () => {
  assert.equal(assertHostPaths(), HOST_PATHS);
  assert.equal(HOST_PATHS.appRoot, "/opt/gantt-dashboard");
  assert.equal(HOST_PATHS.database, "/var/lib/gantt-relay/relay.sqlite");
  assert.throws(() => assertHostPaths({ ...HOST_PATHS, appRoot: "relative" }), /invalid host path/);
});
