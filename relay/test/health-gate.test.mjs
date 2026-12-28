import assert from "node:assert/strict";
import test from "node:test";
import { waitForHealth } from "../deploy/automation/health-gate.mjs";

test("requires consecutive successful health responses", async () => {
  const responses = [false, true, true, false, true, true, true]; let index = 0; let clock = 0;
  await waitForHealth({ url: "http://127.0.0.1/api/health", deadlineMs: 1000, intervalMs: 10, now: () => clock, sleep: async (ms) => { clock += ms; }, fetchImpl: async () => { const ok = responses[index++]; return { ok, status: ok ? 200 : 503, json: async () => ({ ok }) }; } });
  assert.equal(index, 7);
});

test("deadline failure is explicit", async () => {
  await assert.rejects(() => waitForHealth({ url: "http://127.0.0.1/api/health", deadlineMs: 10, intervalMs: 20, now: () => 0, sleep: async () => {}, fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ ok: false }) }) }), /health deadline exceeded/);
});
