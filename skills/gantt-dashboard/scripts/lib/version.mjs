import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

export const SKILL_DIR = path.resolve(LIB_DIR, '..', '..');

export function readSkillVersion(skillDir = SKILL_DIR) {
  const versionPath = path.join(path.resolve(skillDir), 'version.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
    const version = typeof parsed?.version === 'string' ? parsed.version.trim() : '';
    if (version) return version;
  } catch {
    // Try the repository package fallback below.
  }
  return '0.0.0';
}

export function packageVersion() {
  const bundled = readSkillVersion(SKILL_DIR);
  if (bundled !== '0.0.0') return bundled;
  const packagePath = path.resolve(SKILL_DIR, '..', '..', 'package.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    const version = typeof parsed?.version === 'string' ? parsed.version.trim() : '';
    if (version) return version;
  } catch {
    // Return the deterministic placeholder when no version source is present.
  }
  return '0.0.0';
}
