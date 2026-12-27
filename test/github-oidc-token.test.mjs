import assert from "node:assert/strict";
import test from "node:test";
import { requestGitHubOidcToken } from "../scripts/github-oidc-token.mjs";

test("requests a JWT with the configured custom audience", async () => {
  let seen;
  const token = await requestGitHubOidcToken({
    requestUrl: "https://token.actions.githubusercontent.com/request?api-version=2.0",
    requestToken: "runner-request-token",
    audience: "gantt-dashboard-production",
    fetchImpl: async (url, init) => { seen = { url: String(url), init }; return { ok: true, status: 200, json: async () => ({ value: "a.b.c" }) }; },
  });
  assert.equal(token, "a.b.c");
  assert.match(seen.url, /audience=gantt-dashboard-production/);
  assert.equal(seen.init.redirect, "error");
  assert.equal(JSON.stringify(seen.init).includes("runner-request-token"), true);
});

test("rejects non-HTTPS, HTTP failures, and malformed responses", async () => {
  const base = { requestToken: "x", audience: "a" };
  await assert.rejects(() => requestGitHubOidcToken({ ...base, requestUrl: "http://example.test" }), /HTTPS/);
  await assert.rejects(() => requestGitHubOidcToken({ ...base, requestUrl: "https://example.test", fetchImpl: async () => ({ ok: false, status: 403 }) }), /HTTP 403/);
  await assert.rejects(() => requestGitHubOidcToken({ ...base, requestUrl: "https://example.test", fetchImpl: async () => ({ ok: true, json: async () => ({ value: "not-a-jwt" }) }) }), /JWT/);
});
