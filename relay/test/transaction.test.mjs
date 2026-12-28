import assert from "node:assert/strict";
import test from "node:test";
import { executeTransaction } from "../deploy/automation/transaction.mjs";

const journal = { id: "tx" };
test("successful transaction records commit", async () => {
  const states = [];
  const result = await executeTransaction({ previous: "a", target: "b", journal, save: (x) => states.push(x.status), apply: async () => {}, verify: async () => {}, restore: async () => {} });
  assert.equal(result.compensated, false);
  assert.deepEqual(states, ["applying", "succeeded"]);
});

test("failed verification restores previous and reports deployment failure", async () => {
  const states = []; let restored = false;
  await assert.rejects(() => executeTransaction({ previous: "a", target: "b", journal, save: (x) => states.push(x.status), apply: async () => {}, verify: async (v) => { if (v === "b") throw new Error("bad"); }, restore: async (v) => { restored = v === "a"; } }), /compensated/);
  assert.equal(restored, true);
  assert.deepEqual(states, ["applying", "compensating", "compensated"]);
});

test("compensation failure remains terminal failure", async () => {
  const states = [];
  await assert.rejects(() => executeTransaction({ previous: "a", target: "b", journal, save: (x) => states.push(x.status), apply: async () => {}, verify: async () => { throw new Error("bad"); }, restore: async () => { throw new Error("restore bad"); } }), /deployment and compensation failed/);
  assert.equal(states.at(-1), "compensation_failed");
});
