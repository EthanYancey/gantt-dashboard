import assert from "node:assert/strict";
import test from "node:test";
import { ossBundleUris, ossutilDownloadArgs } from "../deploy/automation/oss-source.mjs";

const id = "a".repeat(64);
test("derives immutable content-addressed OSS objects on the private internal endpoint", () => {
  const files = ossBundleUris({ bucket: "gantt-delivery-staging-1826911494428928", prefix: "releases", releaseId: id, endpoint: "oss-cn-beijing-internal.aliyuncs.com" });
  assert.equal(files.manifest, `oss://gantt-delivery-staging-1826911494428928/releases/${id}/manifest.json`);
  assert.deepEqual(ossutilDownloadArgs(files.manifest, `/var/lib/gantt-deploy/staging/${id}/manifest.json`, files.endpoint).slice(0, 5), ["cp", "-f", "--mode", "EcsRamRole", "--ecs-role-name"]);
});

test("rejects public endpoints, traversal, and malformed release ids", () => {
  assert.throws(() => ossBundleUris({ bucket: "ok-bucket", prefix: "releases", releaseId: id, endpoint: "oss-cn-beijing.aliyuncs.com" }), /internal/);
  assert.throws(() => ossBundleUris({ bucket: "ok-bucket", prefix: "../x", releaseId: id, endpoint: "oss-cn-beijing-internal.aliyuncs.com" }), /prefix/);
  assert.throws(() => ossBundleUris({ bucket: "ok-bucket", prefix: "releases", releaseId: "bad", endpoint: "oss-cn-beijing-internal.aliyuncs.com" }), /release id/);
  assert.throws(() => ossutilDownloadArgs("oss://x", "/tmp/../x", "e"), /unsafe/);
});
