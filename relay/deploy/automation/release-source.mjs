import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { runChecked } from "./command-runner.mjs";
import { ossBundleUris, ossutilDownloadArgs } from "./oss-source.mjs";

export function downloadRelease({ releaseId, bucket, prefix = "releases", endpoint = "oss-cn-beijing-internal.aliyuncs.com", destination, run = runChecked }) {
  destination = resolve(destination);
  if (!destination.startsWith("/")) throw new Error("download destination must be absolute");
  mkdirSync(destination, { recursive: true, mode: 0o700 });
  const files = ossBundleUris({ bucket, prefix, releaseId, endpoint });
  const manifestPath = resolve(destination, "manifest.json");
  const archivePath = resolve(destination, "artifact.tar.gz");
  run("ossutil", ossutilDownloadArgs(files.manifest, manifestPath, endpoint));
  run("ossutil", ossutilDownloadArgs(files.archive, archivePath, endpoint));
  return { manifestPath, archivePath };
}
