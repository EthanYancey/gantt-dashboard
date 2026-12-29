import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const REQUIRED_RUNTIME_FILES = Object.freeze([
  'SKILL.md',
  'adapters/README.md',
  'agents/openai.yaml',
  'assets/dashboard/app.js',
  'assets/dashboard/export-shared.js',
  'assets/dashboard/favicon.svg',
  'assets/dashboard/i18n.js',
  'assets/dashboard/index.html',
  'assets/dashboard/share-confirm.css',
  'assets/dashboard/share-confirm.html',
  'assets/dashboard/share-confirm.js',
  'assets/dashboard/share-dashboard.html',
  'assets/dashboard/share-dashboard.js',
  'assets/dashboard/styles.css',
  'assets/dashboard/vendor/pptxgenjs/LICENSE',
  'assets/dashboard/vendor/pptxgenjs/pptxgen.bundle.js',
  'assets/wall/favicon.svg',
  'assets/wall/icon-192.png',
  'assets/wall/icon-512.png',
  'assets/wall/index.html',
  'assets/wall/manifest.webmanifest',
  'assets/wall/sw.js',
  'assets/logo-dark.svg',
  'assets/logo-light.svg',
  'integrations/browser-extension/README.md',
  'integrations/browser-extension/background.js',
  'integrations/browser-extension/manifest.json',
  'integrations/browser-extension/sidepanel.html',
  'integrations/browser-extension/sidepanel.js',
  'integrations/macos-companion/Package.swift',
  'integrations/macos-companion/README.md',
  'integrations/macos-companion/Sources/GanttWallCompanion/main.swift',
  'integrations/macos-companion/scripts/build-app.sh',
  'integrations/mcp-app/README.md',
  'integrations/preview-card/README.md',
  'integrations/userscript/gantt-wall.user.js',
  'integrations/vscode/README.md',
  'integrations/vscode/extension.js',
  'integrations/vscode/media/icon.svg',
  'integrations/vscode/package.json',
  'scripts/gantt-dashboard.mjs',
  'scripts/install-adapters.mjs',
  'scripts/lib/adapter.mjs',
  'scripts/lib/bootstrap.mjs',
  'scripts/lib/cli.mjs',
  'scripts/lib/doctor-runtime.mjs',
  'scripts/lib/doctor.mjs',
  'scripts/lib/evidence.mjs',
  'scripts/lib/export.mjs',
  'scripts/lib/file-lock.mjs',
  'scripts/lib/forecast.mjs',
  'scripts/lib/goal-registry.mjs',
  'scripts/lib/goal-trajectory.mjs',
  'scripts/lib/goal.mjs',
  'scripts/lib/insights.mjs',
  'scripts/lib/installer-runtime.mjs',
  'scripts/lib/installer.mjs',
  'scripts/lib/local-bridge-store.mjs',
  'scripts/lib/local-quota-bridge.mjs',
  'scripts/lib/logs.mjs',
  'scripts/lib/manifest.mjs',
  'scripts/lib/organization.mjs',
  'scripts/lib/planner.mjs',
  'scripts/lib/progress.mjs',
  'scripts/lib/quick-actions.mjs',
  'scripts/lib/redact.mjs',
  'scripts/lib/runtime-inventory.mjs',
  'scripts/lib/scanner.mjs',
  'scripts/lib/server.mjs',
  'scripts/lib/share-consent.mjs',
  'scripts/lib/share-crypto.mjs',
  'scripts/lib/share-policy.mjs',
  'scripts/lib/share-relay-client.mjs',
  'scripts/lib/share-requests.mjs',
  'scripts/lib/share-service.mjs',
  'scripts/lib/share-snapshot.mjs',
  'scripts/lib/share-store.mjs',
  'scripts/lib/storage-layout.mjs',
  'scripts/lib/store.mjs',
  'scripts/lib/time.mjs',
  'scripts/lib/timers.mjs',
  'scripts/lib/update-package.mjs',
  'scripts/lib/update-policy.mjs',
  'scripts/lib/update-runtime.mjs',
  'scripts/lib/update-store.mjs',
  'scripts/lib/version.mjs',
  'scripts/lib/workflow-discovery.mjs',
  'scripts/lib/workflow.mjs',
  'scripts/lib/workspace-lock.mjs',
  'scripts/lib/workspace.mjs',
  'scripts/lib/wall-cloud.mjs',
  'scripts/lib/wall-server.mjs',
  'scripts/lib/wall-store.mjs',
  'scripts/lib/wall-mcp-server.mjs',
  'version.json',
]);

export function missingRuntimeFiles(root) {
  const missing = [];
  for (const relativePath of REQUIRED_RUNTIME_FILES) {
    try {
      if (!fs.statSync(path.join(root, relativePath)).isFile()) {
        missing.push(relativePath);
      }
    } catch {
      missing.push(relativePath);
    }
  }
  return missing;
}

export function listRuntimeFiles(root) {
  const files = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        files.push(path.relative(root, fullPath).split(path.sep).join('/'));
      }
    }
  }
  return files.sort();
}

export function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function buildRuntimeManifest(skillDir) {
  return {
    schemaVersion: 1,
    files: listRuntimeFiles(skillDir).map((relativePath) => {
      const fullPath = path.join(skillDir, ...relativePath.split('/'));
      return {
        path: relativePath,
        size: fs.statSync(fullPath).size,
        sha256: hashFile(fullPath),
      };
    }),
  };
}

export function verifyRuntimeManifest(skillDir, manifestPath, expectedVersion = null) {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return false;
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return false;
  if (Number(manifest.schemaVersion) !== 1 || !Array.isArray(manifest.files)) return false;
  if (missingRuntimeFiles(skillDir).length) return false;
  if (expectedVersion) {
    try {
      const bundled = JSON.parse(fs.readFileSync(path.join(skillDir, 'version.json'), 'utf8'));
      if (bundled.version !== expectedVersion) return false;
    } catch {
      return false;
    }
  }
  const verifiedPaths = new Set();
  for (const entry of manifest.files) {
    const relativePath = String(entry?.path ?? '').replaceAll('\\', '/');
    const normalized = path.posix.normalize(relativePath);
    if (
      !normalized
      || normalized === '.'
      || normalized === '..'
      || normalized.startsWith('../')
      || path.posix.isAbsolute(normalized)
    ) {
      return false;
    }
    const fullPath = path.join(skillDir, ...normalized.split('/'));
    const relativeCheck = path.relative(skillDir, fullPath);
    if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) return false;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size !== entry.size) return false;
      if (hashFile(fullPath) !== entry.sha256) return false;
    } catch {
      return false;
    }
    verifiedPaths.add(normalized);
  }
  return REQUIRED_RUNTIME_FILES.every((relativePath) => verifiedPaths.has(relativePath));
}
