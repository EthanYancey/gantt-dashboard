import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import test from "node:test";
import { requestUri } from "../deploy/automation/request-entry.mjs";

test("request object is content-isolated by service-generated InvokeId", () => {
  assert.equal(requestUri("t-bj077f6jrxl239c"), "oss://gantt-delivery-staging-1826911494428928/releases/requests/t-bj077f6jrxl239c.json");
  assert.equal(requestUri("t-bj077g6srwp1uyo", "gantt-delivery-production-1826911494428928"), "oss://gantt-delivery-production-1826911494428928/releases/requests/t-bj077g6srwp1uyo.json");
  assert.throws(() => requestUri("t-bad';rm -rf /"), /invalid Cloud Assistant invoke id/);
});
