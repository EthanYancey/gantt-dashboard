import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { missingRuntimeFiles } from '../skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs';

const ALLOWED_FRONTMATTER_KEYS = new Set([
  'name',
  'description',
  'license',
  'allowed-tools',
  'metadata',
]);
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;

function parseFrontmatter(content) {
  if (!content.startsWith('---\n')) {
    throw new Error('SKILL.md frontmatter must start with ---');
  }
  const match = content.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) throw new Error('SKILL.md frontmatter is not closed');
  const lines = match[1].split('\n');
  const frontmatter = {};
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (/^\s/.test(line)) continue;
    const field = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!field) throw new Error(`Invalid SKILL.md frontmatter line: ${line}`);
    const [, key, rawValue] = field;
    if (!ALLOWED_FRONTMATTER_KEYS.has(key)) {
      throw new Error(`Unsupported SKILL.md frontmatter key: ${key}`);
    }
    if (rawValue === '>' || rawValue === '|') {
      const block = [];
      while (index + 1 < lines.length && (/^\s/.test(lines[index + 1]) || !lines[index + 1].trim())) {
        index += 1;
        if (lines[index].trim()) block.push(lines[index].trim());
      }
      frontmatter[key] = rawValue === '>' ? block.join(' ') : block.join('\n');
    } else {
      frontmatter[key] = rawValue.trim();
    }
  }
  return {
    frontmatter,
    body: content.slice(match[0].length),
  };
}

export function validateSkill({ root = process.cwd() } = {}) {
  const skillDir = path.join(root, 'skills', 'gantt-dashboard');
  const skillPath = path.join(skillDir, 'SKILL.md');
  let content;
  try {
    content = fs.readFileSync(skillPath, 'utf8');
  } catch {
    throw new Error('SKILL.md not found');
  }
  const { frontmatter, body } = parseFrontmatter(content);
  const { name, description } = frontmatter;
  if (name !== 'gantt-dashboard') {
    throw new Error(`SKILL.md name must be gantt-dashboard: ${name || '(empty)'}`);
  }
  if (name.length > MAX_NAME_LENGTH) {
    throw new Error(`SKILL.md name exceeds ${MAX_NAME_LENGTH} characters`);
  }
  if (typeof description !== 'string' || !description.trim()) {
    throw new Error('SKILL.md description is missing');
  }
  if (description.startsWith('[TODO:') || description.includes('<') || description.includes('>')) {
    throw new Error('SKILL.md description contains a placeholder or angle brackets');
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new Error(`SKILL.md description exceeds ${MAX_DESCRIPTION_LENGTH} characters`);
  }

  let fenceMarker = null;
  let fenceLength = 0;
  for (const line of body.split('\n')) {
    const fence = line.match(/^[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const marker = fence[1];
      if (fenceMarker == null) {
        fenceMarker = marker[0];
        fenceLength = marker.length;
      } else if (marker[0] === fenceMarker && marker.length >= fenceLength && !fence[2].trim()) {
        fenceMarker = null;
        fenceLength = 0;
      }
      continue;
    }
    if (fenceMarker == null && /^[ ]{0,3}\[TODO:[^\n]*\][ \t]*$/.test(line)) {
      throw new Error('SKILL.md contains an unfinished TODO placeholder');
    }
  }

  const missing = missingRuntimeFiles(skillDir);
  if (missing.length) {
    throw new Error(`Skill runtime is incomplete: ${missing.join(', ')}`);
  }
  return {
    ok: true,
    name,
    descriptionLength: description.length,
  };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    const result = validateSkill({ root: path.resolve(path.dirname(invokedPath), '..') });
    console.log(`${result.ok ? 'Skill is valid!' : 'Skill validation failed'} (${result.name})`);
  } catch (error) {
    console.error(`Skill validation failed: ${error?.message ?? String(error)}`);
    process.exitCode = 1;
  }
}
