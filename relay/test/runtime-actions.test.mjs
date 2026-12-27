import assert from "node:assert/strict";
import test from "node:test";
import { reloadRelayAndCaddy, verifyRelay } from "../deploy/automation/runtime-actions.mjs";

test("runtime reload uses fixed systemd commands and propagates failures", () => {
  const calls = [];
  reloadRelayAndCaddy({ run: (name, args) => { calls.push([name, ...args]); return ""; } });
  assert.deepEqual(calls, [["systemctl", "daemon-reload"], ["systemctl", "restart", "gantt-relay.service"], ["systemctl", "reload", "caddy.service"]]);
  assert.throws(() => reloadRelayAndCaddy({ run: (_n, args) => { if (args[0] === "reload") throw new Error("reload bad"); return ""; } }), /reload bad/);
});

test("health verification requires both services active and HTTP health", async () => {
  let healthCalled = false;
  assert.equal(await verifyRelay({ run: () => "active\n", health: async () => { healthCalled = true; } }), true);
  assert.equal(healthCalled, true);
  await assert.rejects(() => verifyRelay({ run: (_n, args) => args[0] === "is-active" ? "failed\n" : "active\n", health: async () => {} }), /services not active/);
});
