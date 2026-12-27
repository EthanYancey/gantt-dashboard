const SHA = /^[0-9a-f]{64}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export function ossBundleUris({ bucket, prefix, releaseId, endpoint }) {
  if (!BUCKET.test(bucket ?? "")) throw new Error("invalid release bucket");
  if (!/^[a-z0-9][a-z0-9/-]*$/.test(prefix ?? "")) throw new Error("invalid release prefix");
  if (!SHA.test(releaseId ?? "")) throw new Error("invalid release id");
  if (!/^oss-[a-z0-9-]+-internal\.aliyuncs\.com$/.test(endpoint ?? "")) throw new Error("endpoint must be an OSS internal endpoint");
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const base = `oss://${bucket}/${cleanPrefix}/${releaseId}`;
  return { manifest: `${base}/manifest.json`, archive: `${base}/artifact.tar.gz`, endpoint };
}

export function ossutilDownloadArgs(uri, destination, endpoint, roleName = "gantt-release-reader") {
  if (!uri.startsWith("oss://") || !destination.startsWith("/") || destination.includes("..")) throw new Error("unsafe download arguments");
  if (!/^[A-Za-z0-9-]+$/.test(roleName)) throw new Error("invalid instance role name");
  return ["cp", "-f", "--mode", "EcsRamRole", "--ecs-role-name", roleName, "-e", endpoint, uri, destination];
}
