import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { buildInvokeArgs, classifyInvocation, parseDeploymentArgs } from "../scripts/cloud-deploy.mjs";

test("parses only fixed deployment operations and environments", () => {
  const value = parseDeploymentArgs(["--operation=rollback", `--release-id=${"a".repeat(64)}`, "--environment=staging"]);
  assert.equal(value.operation, "rollback");
  assert.throws(() => parseDeploymentArgs(["--operation=shell", `--release-id=${"a".repeat(64)}`, "--environment=staging"]), /operation/);
  assert.throws(() => parseDeploymentArgs(["--operation=deploy", "--release-id=bad", "--environment=staging"]), /SHA-256/);
});

test("invokes only the fixed command on the fixed instance with bounded parameters", () => {
  const args = buildInvokeArgs({ region: "cn-beijing", commandId: "c-12345", instanceId: "i-12345", operation: "deploy", releaseId: "a".repeat(64), clientToken: "relay-123" });
  assert.ok(args.includes("InvokeCommand"));
  assert.equal(args.includes("RunCommand"), false);
  assert.match(args.at(-1), /"operation":"deploy"/);
  assert.throws(() => buildInvokeArgs({ region: "cn-beijing", commandId: "", instanceId: "i-12345", operation: "deploy", releaseId: "a".repeat(64), clientToken: "relay-123" }), /command id/);
});

test("polls until explicit success and rejects nonzero or terminal failure", () => {
  assert.deepEqual(classifyInvocation({ InvocationStatus: "Running" }), { state: "pending", exitCode: null });
  assert.deepEqual(classifyInvocation({ InvocationStatus: "Success", ExitCode: 0 }), { state: "success", exitCode: 0 });
  assert.deepEqual(classifyInvocation({ InvocationStatus: "Success", ExitCode: "0" }), { state: "success", exitCode: 0 });
  assert.deepEqual(classifyInvocation({ InvocationStatus: "Success", ExitCode: 2 }), { state: "failed", exitCode: 2 });
  assert.equal(classifyInvocation({ InvocationStatus: "Failed", ExitCode: 1 }).state, "failed");
});

test("formal workflow has protected environments, release trigger, manual rollback and no RunCommand", () => {
  const text = readFileSync(resolve(import.meta.dirname, "../.github/workflows/deploy-relay.yml"), "utf8");
  assert.match(text, /release:\s*\n\s+types: \[published\]/);
  assert.match(text, /workflow_dispatch:/);
  assert.match(text, /environment: production/);
  assert.match(text, /environment: staging/);
  assert.match(text, /id-token: write/);
  assert.match(text, /scripts\/cloud-deploy\.mjs/);
  assert.equal(/RunCommand/.test(text), false);
  assert.equal(/NPM_TOKEN|ACCESS_KEY_SECRET|BEGIN .*PRIVATE KEY/.test(text), false);
});
