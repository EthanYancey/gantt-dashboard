import { requestGitHubOidcToken } from "./github-oidc-token.mjs";
import { exchangeOidcForSts } from "./aliyun-sts-exchange.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const token = await requestGitHubOidcToken({
  requestUrl: process.env.ACTIONS_ID_TOKEN_REQUEST_URL,
  requestToken: process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
  audience: "gantt-dashboard-staging",
});
const credentials = await exchangeOidcForSts({
  providerArn: "acs:ram::1826911494428928:oidc-provider/github-gantt",
  roleArn: "acs:ram::1826911494428928:role/gantt-deploy-staging",
  oidcToken: token,
  sessionName: `gh-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`.slice(0, 64),
  durationSeconds: 900,
});
const dist = process.env.DIST_DIR;
let uploadedReleaseId = null;
if (dist) {
  const manifest = readFileSync(resolve(dist, "manifest.json"));
  const releaseId = createHash("sha256").update(manifest).digest("hex");
  const env = {
    ...process.env,
    OSS_ACCESS_KEY_ID: credentials.accessKeyId,
    OSS_ACCESS_KEY_SECRET: credentials.accessKeySecret,
    OSS_SESSION_TOKEN: credentials.securityToken,
  };
  for (const name of ["manifest.json", "artifact.tar.gz"]) {
    const result = spawnSync("/usr/bin/ossutil", ["cp", "-f", resolve(dist, name), `oss://gantt-delivery-staging-1826911494428928/releases/${releaseId}/${name}`, "-e", "oss-cn-beijing.aliyuncs.com"], { env, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`staging upload failed for ${name}: ${(result.stderr || result.stdout || "").slice(0, 240)}`);
  }
  uploadedReleaseId = releaseId;
}
console.log(JSON.stringify({ exchange: "ok", assumedRoleArn: credentials.assumedRoleArn, expiration: credentials.expiration, uploadedReleaseId }));
