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
  let healthCalled = false; let calls = 0; let clock = 0;
  assert.equal(await verifyRelay({ run: () => (++calls < 3 ? (() => { throw new Error("activating"); })() : "active\n"), health: async () => { healthCalled = true; }, sleep: async (ms) => { clock += ms; }, now: () => clock, deadlineMs: 100, intervalMs: 20 }), true);
  assert.equal(healthCalled, true);
  let tick = 0;
  await assert.rejects(() => verifyRelay({ run: () => "failed\n", health: async () => {}, sleep: async () => { tick += 10; }, now: () => tick, deadlineMs: 10 }), /not active before deadline/);
});
