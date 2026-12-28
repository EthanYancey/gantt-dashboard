import assert from "node:assert/strict";
import test from "node:test";
import { exchangeOidcForSts } from "../scripts/aliyun-sts-exchange.mjs";

const providerArn = "acs:ram::1234567890123456:oidc-provider/github-production";
const roleArn = "acs:ram::1234567890123456:role/gantt-deploy-production";

test("exchanges OIDC token for temporary STS credentials without signing headers", async () => {
  let request;
  const credentials = await exchangeOidcForSts({
    providerArn, roleArn, oidcToken: "a.b.c", sessionName: "gh-123-1", durationSeconds: 900,
    fetchImpl: async (url, init) => { request = { url, init }; return { ok: true, json: async () => ({ Credentials: { AccessKeyId: "STS.test", AccessKeySecret: "secret", SecurityToken: "token", Expiration: "2026-12-27T00:00:00Z" }, AssumedRoleUser: { Arn: roleArn + "/gh-123-1" } }) }; },
  });
  assert.equal(request.url, "https://sts.aliyuncs.com/");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.body.get("Action"), "AssumeRoleWithOIDC");
  assert.equal(request.init.body.get("RoleSessionName"), "gh-123-1");
  assert.equal(Object.keys(request.init.headers).some((name) => /signature/i.test(name)), false);
  assert.equal(credentials.accessKeyId, "STS.test");
});

test("rejects malformed identity inputs and missing STS credentials", async () => {
  await assert.rejects(() => exchangeOidcForSts({ providerArn: "bad", roleArn, oidcToken: "a.b.c", sessionName: "gh-1" }), /provider ARN/);
  await assert.rejects(() => exchangeOidcForSts({ providerArn, roleArn, oidcToken: "a.b.c", sessionName: "bad session" }), /session name/);
  await assert.rejects(() => exchangeOidcForSts({ providerArn, roleArn, oidcToken: "a.b.c", sessionName: "gh-1", fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }), /omitted temporary credentials/);
});
