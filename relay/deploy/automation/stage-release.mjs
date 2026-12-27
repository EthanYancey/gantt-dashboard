import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { validateRelayArtifact } from "../../../scripts/build-relay-artifact.mjs";

export function extractVerifiedArtifact({ manifestPath, archivePath, destination }) {
  const checked = validateRelayArtifact({ manifestPath, archivePath });
  destination = resolve(destination);
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  if (existsSync(destination)) { const error = new Error(`destination already exists: ${destination}`); error.code = "EEXIST"; throw error; }
  const temporary = mkdtempSync(resolve(dirname(destination), ".staging-"));
  try {
    for (const entry of checked.entries) {
      const path = resolve(temporary, entry.path);
      if (!path.startsWith(temporary + "/")) throw new Error("extraction path escaped staging root");
      mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
      writeFileSync(path, entry.data, { flag: "wx", mode: 0o644 });
    }
    chmodSync(temporary, 0o755);
    renameSync(temporary, destination);
    return { releaseId: checked.releaseId, manifest: checked.manifest, files: checked.entries.map((entry) => entry.path) };
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    throw error;
  }
}
