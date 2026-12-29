#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { requestGitHubOidcToken } from "./github-oidc-token.mjs";
import { exchangeOidcForSts } from "./aliyun-sts-exchange.mjs";

const ENVIRONMENTS = {
  staging: { audience: "gantt-dashboard-staging", roleArn: "acs:ram::1826911494428928:role/gantt-deploy-staging", bucket: "gantt-delivery-staging-1826911494428928" },
  production: { audience: "gantt-dashboard-production", roleArn: "acs:ram::1826911494428928:role/gantt-deploy-production", bucket: process.env.RELAY_RELEASE_BUCKET },
};
const PROVIDER_ARN = "acs:ram::1826911494428928:oidc-provider/github-gantt";

export function parseDeploymentArgs(args) {
  const values = {};
  for (const arg of args) {
    const match = /^--(operation|release-id|environment|dist-dir)=([^\s]+)$/.exec(arg);
    if (!match) throw new Error("unsupported argument");
    values[match[1]] = match[2];
  }
  if (!["deploy", "rollback"].includes(values.operation)) throw new Error("operation must be deploy or rollback");
  if (!/^[0-9a-f]{64}$/.test(values["release-id"] ?? "")) throw new Error("release id must be a SHA-256 digest");
  if (!Object.hasOwn(ENVIRONMENTS, values.environment ?? "")) throw new Error("environment must be staging or production");
  return { operation: values.operation, releaseId: values["release-id"], environment: values.environment, distDir: values["dist-dir"] ?? null };
}

export function buildInvokeArgs({ region, commandId, instanceId, clientToken }) {
  if (!/^c-[A-Za-z0-9-]+$/.test(commandId ?? "")) throw new Error("Cloud Assistant command id missing");
  if (!/^i-[A-Za-z0-9-]+$/.test(instanceId ?? "")) throw new Error("target instance id missing");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(clientToken ?? "")) throw new Error("invalid client token");
  return ["ecs", "InvokeCommand", "--RegionId", region, "--CommandId", commandId, "--InstanceId.1", instanceId, "--RepeatMode", "Once", "--Timeout", "900", "--ClientToken", clientToken];
}

export function classifyInvocation(result) {
  if (!result) return { state: "pending", exitCode: null };
  const status = result.InvocationStatus;
  const exitCode = result.ExitCode == null ? null : Number(result.ExitCode);
  if (status === "Success" && exitCode === 0) return { state: "success", exitCode: 0 };
  if (["Failed", "PartialFailed", "Stopped", "Terminating"].includes(status) || (status === "Success" && exitCode !== 0)) return { state: "failed", exitCode };
  return { state: "pending", exitCode: result.ExitCode ?? null };
}

function invoke(args, options = {}) {
  const run = options.run ?? ((command, argv, env) => spawnSync(command, argv, { encoding: "utf8", env }));
  const result = run("/usr/local/bin/aliyun", args, options.env);
  if (result.status !== 0) throw new Error(`aliyun ${args[1]} failed: ${(result.stderr || "").slice(0, 240)}`);
  return JSON.parse((result.stdout || "").trim());
}

export async function executeCloudDeployment(options, dependencies = {}) {
  const target = ENVIRONMENTS[options.environment];
  if (!target?.bucket) throw new Error("release bucket configuration is missing");
  const region = process.env.RELAY_REGION_ID ?? "cn-beijing";
  const commandId = process.env.RELAY_DEPLOY_COMMAND_ID;
  const instanceId = process.env.RELAY_INSTANCE_ID;
  const tokenRequest = dependencies.token ?? requestGitHubOidcToken;
  const exchange = dependencies.exchange ?? exchangeOidcForSts;
  let oidcToken = "";
  if (!dependencies.credentials) {
    oidcToken = await tokenRequest({ requestUrl: process.env.ACTIONS_ID_TOKEN_REQUEST_URL, requestToken: process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, audience: target.audience });
  }
  const credentials = dependencies.credentials ?? await exchange({ providerArn: PROVIDER_ARN, roleArn: target.roleArn, oidcToken, sessionName: `gh-${process.env.GITHUB_RUN_ID ?? "local"}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`.slice(0, 64), durationSeconds: 900 });
  const env = { ...process.env, ALIBABA_CLOUD_ACCESS_KEY_ID: credentials.accessKeyId, ALIBABA_CLOUD_ACCESS_KEY_SECRET: credentials.accessKeySecret, ALIBABA_CLOUD_SECURITY_TOKEN: credentials.securityToken, ALIBABA_CLOUD_REGION_ID: region, ALIBABA_CLOUD_CLI_TELEMETRY_DISABLE: "1" };
  if (options.distDir) {
    if (options.operation !== "deploy") throw new Error("artifact upload is only valid for deploy");
    const manifest = readFileSync(resolve(options.distDir, "manifest.json"));
    const actualReleaseId = createHash("sha256").update(manifest).digest("hex");
    if (actualReleaseId !== options.releaseId) throw new Error("built artifact release id mismatch");
    for (const name of ["manifest.json", "artifact.tar.gz"]) {
      const upload = spawnSync("/usr/bin/ossutil", ["cp", "-f", resolve(options.distDir, name), `oss://${target.bucket}/releases/${options.releaseId}/${name}`, "-e", "oss-cn-beijing.aliyuncs.com", "-i", credentials.accessKeyId, "-k", credentials.accessKeySecret, "-t", credentials.securityToken], { encoding: "utf8" });
      if (upload.status !== 0) throw new Error(`OSS upload failed for ${name}`);
    }
  }
  const clientToken = `relay-${options.releaseId.slice(0, 32)}-${(process.env.GITHUB_RUN_ATTEMPT ?? "1").slice(0, 8)}`.replace(/[^A-Za-z0-9_-]/g, "-");
  const invoked = invoke(buildInvokeArgs({ region, commandId, instanceId, clientToken }), { env, ...dependencies });
  const invokeId = invoked.InvokeId;
  if (!invokeId) throw new Error("Cloud Assistant did not return InvokeId");
  if (!/^t-[a-z0-9-]{3,100}$/.test(invokeId)) throw new Error("invalid Cloud Assistant InvokeId");
  const requestPath = resolve(tmpdir(), `gantt-${invokeId}.json`);
  writeFileSync(requestPath, JSON.stringify({ operation: options.operation, releaseId: options.releaseId }), { mode: 0o600 });
  const requestUpload = spawnSync("/usr/bin/ossutil", ["cp", "-f", requestPath, `oss://${target.bucket}/releases/requests/${invokeId}.json`, "-e", "oss-cn-beijing.aliyuncs.com", "-i", credentials.accessKeyId, "-k", credentials.accessKeySecret, "-t", credentials.securityToken], { encoding: "utf8" });
  rmSync(requestPath, { force: true });
  if (requestUpload.status !== 0) throw new Error("OSS deployment request upload failed");
  if (process.env.CLOUD_POLL_DEBUG === "1") console.log(JSON.stringify({ invokeId }));
  const sleep = dependencies.sleep ?? ((ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)));
  const deadline = Date.now() + 1_200_000;
  while (Date.now() < deadline) {
    const polled = invoke(["ecs", "DescribeInvocationResults", "--RegionId", region, "--InvokeId", invokeId], { env, ...dependencies });
    const invocation = polled.Invocation;
    const results = polled.InvocationResults?.InvocationResult ?? invocation?.InvocationResult ?? invocation?.InvocationResults?.InvocationResult ?? (Array.isArray(invocation) ? invocation : invocation ? [invocation] : []);
    const match = results.find((item) => !instanceId || item.InstanceId === instanceId);
    if (process.env.CLOUD_POLL_DEBUG === "1") console.log(JSON.stringify({ poll: match ? { status: match.InvocationStatus, exitCode: match.ExitCode } : { resultCount: results.length, keys: Object.keys(polled), invocationKeys: invocation && typeof invocation === "object" ? Object.keys(invocation) : typeof invocation } }));
    const verdict = classifyInvocation(match);
    if (verdict.state === "success") return { result: "deployed", invokeId, releaseId: options.releaseId, exitCode: 0 };
    if (verdict.state === "failed") {
      const output = String(match?.Output ?? match?.OutputString ?? JSON.stringify(match ?? {})).slice(0, 4000);
      throw new Error(`Cloud Assistant execution failed: invokeId=${invokeId} exitCode=${verdict.exitCode} output=${output}`);
    }
    await sleep(5000);
  }
  throw new Error(`Cloud Assistant execution timed out: invokeId=${invokeId}`);
}

async function main() {
  const options = parseDeploymentArgs(process.argv.slice(2));
  const result = await executeCloudDeployment(options);
  process.stdout.write(JSON.stringify(result) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(JSON.stringify({ result: "failed", error: error.message })); process.exitCode = 1; });
}
