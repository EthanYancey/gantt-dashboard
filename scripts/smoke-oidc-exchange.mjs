import { requestGitHubOidcToken } from "./github-oidc-token.mjs";
import { exchangeOidcForSts } from "./aliyun-sts-exchange.mjs";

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
console.log(JSON.stringify({ exchange: "ok", assumedRoleArn: credentials.assumedRoleArn, expiration: credentials.expiration }));
