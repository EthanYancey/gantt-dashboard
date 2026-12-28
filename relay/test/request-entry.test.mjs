import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { loadDeploymentRequest, requestUri } from "../deploy/automation/request-entry.mjs";

test("request object is content-isolated by service-generated InvokeId", () => {
  assert.equal(requestUri("t-bj077f6jrxl239c"), "oss://gantt-delivery-staging-1826911494428928/releases/requests/t-bj077f6jrxl239c.json");
  assert.equal(requestUri("t-bj077g6srwp1uyo", "gantt-delivery-production-1826911494428928"), "oss://gantt-delivery-production-1826911494428928/releases/requests/t-bj077g6srwp1uyo.json");
  assert.throws(() => requestUri("t-bad';rm -rf /"), /invalid Cloud Assistant invoke id/);
});

test("returns the bucket that supplied the request", async () => {
  const invokeId = "t-bj-prod-test";
  writeFileSync(`/tmp/gantt-request-${invokeId}.json`, JSON.stringify({ operation: "deploy", releaseId: "a".repeat(64) }));
  try {
    const value = await loadDeploymentRequest(invokeId, { attempts: 1, run: (args) => ({ status: args.includes(requestUri(invokeId, "gantt-delivery-production-1826911494428928")) ? 0 : 1 }) });
    assert.equal(value.bucket, "gantt-delivery-production-1826911494428928");
  } finally { rmSync(`/tmp/gantt-request-${invokeId}.json`, { force: true }); }
});
