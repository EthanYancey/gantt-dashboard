#!/usr/bin/env node
import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BUCKETS = ["gantt-delivery-staging-1826911494428928", "gantt-delivery-production-1826911494428928"];
const ENDPOINT = "oss-cn-beijing-internal.aliyuncs.com";
export function requestUri(invokeId, bucket = BUCKETS[0]) {
  if (!/^t-[a-z0-9-]{3,100}$/.test(invokeId ?? "")) throw new Error("invalid Cloud Assistant invoke id");
  if (!BUCKETS.includes(bucket)) throw new Error("unsupported request bucket");
  return `oss://${bucket}/releases/requests/${invokeId}.json`;
}

export async function loadDeploymentRequest(invokeId, { run = (args) => spawnSync("/usr/bin/ossutil", args, { encoding: "utf8" }), sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)), attempts = 60 } = {}) {
  const destination = `/tmp/gantt-request-${invokeId}.json`;
  try {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      for (const bucket of BUCKETS) {
        const copied = run(["cp", "-f", "--mode", "EcsRamRole", "--ecs-role-name", "gantt-release-reader", "-e", ENDPOINT, requestUri(invokeId, bucket), destination]);
        if (copied.status !== 0) continue;
        let value;
        try { value = JSON.parse(readFileSync(destination, "utf8")); } catch { throw new Error("invalid deployment request JSON"); }
        if (!["deploy", "rollback"].includes(value.operation) || !/^[0-9a-f]{64}$/.test(value.releaseId ?? "")) throw new Error("invalid deployment request");
        return { ...value, bucket };
      }
      if (attempt + 1 < attempts) await sleep(1000);
    }
    throw new Error("deployment request was not available");
  } finally { rmSync(destination, { force: true }); }
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.length !== 1) throw new Error("expected one InvokeId argument");
  const request = await loadDeploymentRequest(argv[0]);
  const result = spawnSync("/usr/local/bin/gantt-deploy", [`--operation=${request.operation}`, `--release-id=${request.releaseId}`], { stdio: "inherit", env: { ...process.env, GANTT_RELEASE_BUCKET_NAME: request.bucket } });
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
