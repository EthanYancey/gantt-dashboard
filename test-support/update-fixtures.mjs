import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { REQUIRED_RUNTIME_FILES } from '../skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs';
import { DEFAULT_REGISTRY_ORIGIN, NPM_PACKAGE_NAME } from '../skills/gantt-dashboard/scripts/lib/update-package.mjs';

const TAR_BLOCK_SIZE = 512;

export function tempDir(prefix = 'gtd-update-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

export function memoryIo() {
  let out = '';
  let err = '';
  return {
    io: {
      stdout: { write: (chunk) => { out += String(chunk); } },
      stderr: { write: (chunk) => { err += String(chunk); } },
    },
    out: () => out,
    err: () => err,
  };
}

export function createRuntimeSkill(root, {
  marker = 'update-marker',
  version = '0.10.0',
} = {}) {
  for (const relativePath of REQUIRED_RUNTIME_FILES) {
    let content = `# ${relativePath}\n`;
    if (relativePath === 'SKILL.md') content = `# Skill ${marker}\n`;
    else if (relativePath === 'version.json') content = `${JSON.stringify({ version })}\n`;
    else if (relativePath === 'scripts/gantt-dashboard.mjs') {
      content = `console.log(${JSON.stringify(marker)});\n`;
    } else if (relativePath.endsWith('.mjs') || relativePath.endsWith('.js')) {
      content = 'export {};\n';
    } else if (relativePath.endsWith('.html')) {
      content = '<!doctype html>\n';
    } else if (relativePath.endsWith('.css')) {
      content = 'body {}\n';
    } else if (relativePath.endsWith('.svg')) {
      content = '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n';
    } else if (relativePath.endsWith('/LICENSE')) {
      content = 'MIT\n';
    } else if (relativePath.endsWith('.yaml')) {
      content = 'name: gantt-dashboard\n';
    }
    writeFile(path.join(root, relativePath), content);
  }
  return root;
}

function listFiles(root) {
  const files = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(fullPath);
      else if (entry.isFile()) files.push(fullPath);
    }
  }
  return files.sort();
}

function octal(value, length) {
  return `${Number(value).toString(8).padStart(length - 1, '0')}\0`;
}

function tarHeader({ name, size, mode, type = '0' }) {
  const header = Buffer.alloc(TAR_BLOCK_SIZE, 0);
  header.write(name, 0, Math.min(100, Buffer.byteLength(name)), 'utf8');
  header.write(octal(mode, 8), 100, 8, 'ascii');
  header.write(octal(0, 8), 108, 8, 'ascii');
  header.write(octal(0, 8), 116, 8, 'ascii');
  header.write(octal(size, 12), 124, 12, 'ascii');
  header.write(octal(0, 12), 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

export function createPackageTarball(skillRoot, {
  version,
  extraEntries = [],
  typeOverrides = {},
} = {}) {
  const entries = [];
  for (const filePath of listFiles(skillRoot)) {
    const relative = path.relative(skillRoot, filePath).split(path.sep).join('/');
    const archivePath = `package/skills/gantt-dashboard/${relative}`;
    entries.push({
      name: archivePath,
      type: typeOverrides[relative] ?? '0',
      mode: relative === 'scripts/gantt-dashboard.mjs' ? 0o755 : 0o644,
      body: fs.readFileSync(filePath),
    });
  }
  entries.push(...extraEntries);
  const chunks = [];
  for (const entry of entries) {
    const body = Buffer.isBuffer(entry.body)
      ? entry.body
      : Buffer.from(String(entry.body ?? ''), 'utf8');
    chunks.push(tarHeader({
      name: entry.name,
      size: body.length,
      mode: entry.mode ?? 0o644,
      type: entry.type ?? '0',
    }));
    if (body.length) chunks.push(body);
    const padding = (TAR_BLOCK_SIZE - (body.length % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
    if (padding) chunks.push(Buffer.alloc(padding, 0));
  }
  chunks.push(Buffer.alloc(TAR_BLOCK_SIZE * 2, 0));
  return zlib.gzipSync(Buffer.concat(chunks), { level: 6 });
}

export function sha512Integrity(buffer) {
  return `sha512-${crypto.createHash('sha512').update(buffer).digest('base64')}`;
}

export function packageMetadata(tarballBuffer, {
  version = '0.10.0',
  origin = DEFAULT_REGISTRY_ORIGIN,
  name = NPM_PACKAGE_NAME,
} = {}) {
  return {
    name,
    version,
    integrity: sha512Integrity(tarballBuffer),
    dist: {
      integrity: sha512Integrity(tarballBuffer),
      tarball: `${origin}/${NPM_PACKAGE_NAME}/-/gantt-dashboard-${version}.tgz`,
    },
  };
}

export function updateFetch({
  metadata,
  tarball,
  calls = [],
  metadataStatus = 200,
  tarballStatus = 200,
  metadataBody = null,
} = {}) {
  return async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, options });
    if (url.endsWith(`/${NPM_PACKAGE_NAME}/latest`)) {
      return new Response(
        metadataBody ?? JSON.stringify(metadata),
        {
          status: metadataStatus,
          headers: { 'content-type': 'application/json' },
        },
      );
    }
    const expectedTarball = metadata?.tarballUrl ?? metadata?.dist?.tarball;
    if (expectedTarball && url === expectedTarball) {
      return new Response(tarball, {
        status: tarballStatus,
        headers: { 'content-type': 'application/octet-stream' },
      });
    }
    return new Response('not found', { status: 404 });
  };
}
