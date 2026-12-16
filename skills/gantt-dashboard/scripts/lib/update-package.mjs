import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { normalizeInstallVersion } from './installer.mjs';
import { ValidationError } from './manifest.mjs';
import { missingRuntimeFiles } from './runtime-inventory.mjs';

export const NPM_PACKAGE_NAME = 'gantt-dashboard';
export const DEFAULT_REGISTRY_ORIGIN = 'https://registry.npmjs.org';
export const MAX_METADATA_BYTES = 512 * 1024;
export const MAX_TARBALL_BYTES = 10 * 1024 * 1024;
export const MAX_UNPACKED_BYTES = 50 * 1024 * 1024;
export const MAX_TAR_ENTRIES = 2000;

const SKILL_ARCHIVE_PREFIX = 'package/skills/gantt-dashboard/';
const TAR_BLOCK_SIZE = 512;

function normalizedOrigin(value) {
  let parsed;
  try {
    parsed = new URL(String(value ?? DEFAULT_REGISTRY_ORIGIN));
  } catch {
    throw new ValidationError('Update registry URL is invalid.', 'registry');
  }
  if (
    parsed.protocol !== 'https:'
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
    || (parsed.pathname !== '/' && parsed.pathname !== '')
  ) {
    throw new ValidationError('Update registry must be an HTTPS origin without path or credentials.', 'registry');
  }
  return parsed.origin;
}

function parseTarballUrl(value, registryOrigin) {
  let parsed;
  try {
    parsed = new URL(String(value ?? ''));
  } catch {
    throw new ValidationError('Update tarball URL is invalid.', 'tarballUrl');
  }
  if (
    parsed.protocol !== 'https:'
    || parsed.origin !== normalizedOrigin(registryOrigin)
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
    || !parsed.pathname.startsWith(`/${NPM_PACKAGE_NAME}/-/`)
    || !parsed.pathname.endsWith('.tgz')
  ) {
    throw new ValidationError('Update tarball URL is outside the allowlisted npm origin.', 'tarballUrl');
  }
  return parsed.toString();
}

function parseIntegrity(integrity) {
  const tokens = String(integrity ?? '').trim().split(/\s+/).filter(Boolean);
  const sha512 = tokens.find((token) => token.startsWith('sha512-'));
  if (!sha512) {
    throw new ValidationError('Update metadata requires sha512 integrity.', 'integrity');
  }
  const encoded = sha512.slice('sha512-'.length);
  const digest = Buffer.from(encoded, 'base64');
  if (digest.length !== 64) {
    throw new ValidationError('Update metadata has an invalid sha512 integrity value.', 'integrity');
  }
  return { token: sha512, digest };
}

function responseBytesLimit(response, maxBytes) {
  const rawLength = response?.headers?.get?.('content-length');
  if (rawLength == null || rawLength === '') return;
  const length = Number(rawLength);
  if (Number.isFinite(length) && length > maxBytes) {
    throw new ValidationError(`Response exceeds the ${maxBytes}-byte update limit.`, 'size');
  }
}

async function readResponseBytes(response, maxBytes) {
  responseBytesLimit(response, maxBytes);
  if (response?.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ValidationError(`Response exceeds the ${maxBytes}-byte update limit.`, 'size');
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, total);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) {
    throw new ValidationError(`Response exceeds the ${maxBytes}-byte update limit.`, 'size');
  }
  return buffer;
}

async function fetchWithTimeout(
  fetchImpl,
  url,
  options = {},
  timeoutMs = 10_000,
  externalSignal = null,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    return {
      response,
      clear() {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      },
    };
  } catch (error) {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
    throw error;
  }
}

export async function fetchLatestPackageMetadata({
  fetchImpl = fetch,
  registryOrigin = DEFAULT_REGISTRY_ORIGIN,
  timeoutMs = 10_000,
  maxBytes = MAX_METADATA_BYTES,
  signal = null,
} = {}) {
  const origin = normalizedOrigin(registryOrigin);
  const url = `${origin}/${NPM_PACKAGE_NAME}/latest`;
  const request = await fetchWithTimeout(fetchImpl, url, {
    headers: { accept: 'application/json' },
  }, timeoutMs, signal);
  let bytes;
  try {
    if (!request.response?.ok) {
      throw new Error(`npm update metadata request failed with status ${request.response?.status ?? 'unknown'}.`);
    }
    bytes = await readResponseBytes(request.response, maxBytes);
  } finally {
    request.clear();
  }
  let payload;
  try {
    payload = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new ValidationError('npm returned invalid update metadata JSON.', 'metadata');
  }
  if (payload?.name !== NPM_PACKAGE_NAME) {
    throw new ValidationError('npm update metadata has an unexpected package name.', 'name');
  }
  const version = normalizeInstallVersion(payload?.version);
  if (version.includes('-')) {
    throw new ValidationError('npm latest update version must be a stable release.', 'version');
  }
  const integrity = parseIntegrity(payload?.dist?.integrity);
  const tarballUrl = parseTarballUrl(payload?.dist?.tarball, origin);
  return {
    name: NPM_PACKAGE_NAME,
    version,
    integrity: integrity.token,
    tarballUrl,
  };
}

export async function downloadVerifiedPackage({
  metadata,
  destinationPath,
  fetchImpl = fetch,
  registryOrigin = DEFAULT_REGISTRY_ORIGIN,
  timeoutMs = 30_000,
  maxBytes = MAX_TARBALL_BYTES,
  signal = null,
} = {}) {
  if (!metadata?.version || !metadata?.integrity || !metadata?.tarballUrl) {
    throw new ValidationError('Verified package metadata is required before download.', 'metadata');
  }
  const expected = parseIntegrity(metadata.integrity);
  const targetUrl = parseTarballUrl(metadata.tarballUrl, registryOrigin);
  const request = await fetchWithTimeout(fetchImpl, targetUrl, {
    headers: { accept: 'application/octet-stream' },
  }, timeoutMs, signal);
  let bytes;
  try {
    if (!request.response?.ok) {
      throw new Error(`npm package download failed with status ${request.response?.status ?? 'unknown'}.`);
    }
    bytes = await readResponseBytes(request.response, maxBytes);
  } finally {
    request.clear();
  }
  const actualDigest = crypto.createHash('sha512').update(bytes).digest();
  if (!crypto.timingSafeEqual(actualDigest, expected.digest)) {
    throw new ValidationError('Downloaded update package failed SHA-512 integrity verification.', 'integrity');
  }
  const destination = path.resolve(destinationPath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = path.join(
    path.dirname(destination),
    `.${path.basename(destination)}.part-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  );
  try {
    fs.writeFileSync(temporary, bytes);
    fs.renameSync(temporary, destination);
  } finally {
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
  }
  return {
    path: destination,
    size: bytes.length,
    sha512: actualDigest.toString('base64'),
    integrity: expected.token,
  };
}

export function verifyPackageFile(filePath, { integrity, size = null, maxBytes = MAX_TARBALL_BYTES } = {}) {
  const resolved = path.resolve(filePath);
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new ValidationError('Staged update package is missing.', 'updatePackage');
  }
  if (!stat.isFile()) {
    throw new ValidationError('Staged update package is not a regular file.', 'updatePackage');
  }
  if (stat.size <= 0 || stat.size > maxBytes) {
    throw new ValidationError('Staged update package has an invalid size.', 'updatePackage');
  }
  if (size != null && stat.size !== size) {
    throw new ValidationError('Staged update package size does not match update-ready.json.', 'updatePackage');
  }
  const expected = parseIntegrity(integrity);
  const bytes = fs.readFileSync(resolved);
  const actualDigest = crypto.createHash('sha512').update(bytes).digest();
  if (!crypto.timingSafeEqual(actualDigest, expected.digest)) {
    throw new ValidationError('Staged update package failed SHA-512 integrity verification.', 'updatePackage');
  }
  return {
    path: resolved,
    size: stat.size,
    sha512: actualDigest.toString('base64'),
  };
}

function tarString(buffer, start, length) {
  const slice = buffer.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end >= 0 ? end : slice.length).toString('utf8').trim();
}

function tarNumber(buffer, start, length) {
  const raw = buffer.subarray(start, start + length);
  if (raw[0] & 0x80) {
    throw new ValidationError('Base-256 tar sizes are not supported.', 'updateArchive');
  }
  const text = raw.toString('ascii').replace(/\0.*$/, '').trim();
  if (!text) return 0;
  if (!/^[0-7]+$/.test(text)) {
    throw new ValidationError('Tar header contains an invalid numeric field.', 'updateArchive');
  }
  return Number.parseInt(text, 8);
}

function validateTarChecksum(header) {
  const stored = tarNumber(header, 148, 8);
  let sum = 0;
  for (let index = 0; index < header.length; index += 1) {
    sum += index >= 148 && index < 156 ? 32 : header[index];
  }
  if (sum !== stored) {
    throw new ValidationError('Tar header checksum is invalid.', 'updateArchive');
  }
}

function parsePaxHeader(buffer) {
  const values = {};
  let offset = 0;
  while (offset < buffer.length) {
    const space = buffer.indexOf(0x20, offset);
    if (space < 0) break;
    const lengthText = buffer.subarray(offset, space).toString('ascii');
    if (!/^\d+$/.test(lengthText)) {
      throw new ValidationError('PAX header length is invalid.', 'updateArchive');
    }
    const length = Number(lengthText);
    if (!Number.isInteger(length) || length <= 0 || offset + length > buffer.length) {
      throw new ValidationError('PAX header record is truncated.', 'updateArchive');
    }
    const record = buffer.subarray(space + 1, offset + length - 1).toString('utf8');
    const equals = record.indexOf('=');
    if (equals > 0) {
      values[record.slice(0, equals)] = record.slice(equals + 1);
    }
    offset += length;
  }
  return values;
}

function archiveParts(entryPath) {
  const normalizedEntry = String(entryPath ?? '').replace(/\/+$/, '');
  if (
    !normalizedEntry
    || normalizedEntry.includes('\0')
    || normalizedEntry.includes('\\')
    || normalizedEntry.startsWith('/')
  ) {
    throw new ValidationError(`Unsafe archive path: ${entryPath || '(empty)'}`, 'updateArchive');
  }
  const parts = normalizedEntry.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    throw new ValidationError(`Unsafe archive path: ${entryPath}`, 'updateArchive');
  }
  return parts;
}

export function extractSkillTarball({
  tarballPath,
  outputDir,
  expectedVersion,
  maxCompressedBytes = MAX_TARBALL_BYTES,
  maxUnpackedBytes = MAX_UNPACKED_BYTES,
  maxEntries = MAX_TAR_ENTRIES,
} = {}) {
  const source = path.resolve(tarballPath);
  const targetRoot = path.resolve(outputDir);
  const expected = normalizeInstallVersion(expectedVersion);
  let compressed;
  try {
    const stat = fs.statSync(source);
    if (!stat.isFile() || stat.size <= 0 || stat.size > maxCompressedBytes) {
      throw new ValidationError('Update package tarball has an invalid size.', 'updateArchive');
    }
    compressed = fs.readFileSync(source);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('Update package tarball cannot be read.', 'updateArchive');
  }
  let tar;
  try {
    tar = zlib.gunzipSync(compressed, { maxOutputLength: maxUnpackedBytes });
  } catch {
    throw new ValidationError('Update package tarball cannot be decompressed within the size limit.', 'updateArchive');
  }
  if (!tar.length || tar.length % TAR_BLOCK_SIZE !== 0) {
    throw new ValidationError('Update package is not a complete tar archive.', 'updateArchive');
  }
  if (fs.existsSync(targetRoot)) {
    throw new ValidationError('Update extraction directory already exists.', 'updateArchive');
  }
  fs.mkdirSync(targetRoot, { recursive: true });

  let offset = 0;
  let zeroBlocks = 0;
  let pendingPax = {};
  let globalPax = {};
  let nextLongName = null;
  let entries = 0;
  let extractedFiles = 0;
  let extractedBytes = 0;

  try {
    while (offset + TAR_BLOCK_SIZE <= tar.length) {
      const header = tar.subarray(offset, offset + TAR_BLOCK_SIZE);
      if (header.every((byte) => byte === 0)) {
        zeroBlocks += 1;
        offset += TAR_BLOCK_SIZE;
        if (zeroBlocks >= 2) break;
        continue;
      }
      zeroBlocks = 0;
      entries += 1;
      if (entries > maxEntries) {
        throw new ValidationError('Update package contains too many tar entries.', 'updateArchive');
      }
      validateTarChecksum(header);
      const name = tarString(header, 0, 100);
      const prefix = tarString(header, 345, 155);
      const headerPath = prefix ? `${prefix}/${name}` : name;
      const mode = tarNumber(header, 100, 8);
      const size = tarNumber(header, 124, 12);
      if (!Number.isInteger(size) || size < 0 || size > maxUnpackedBytes) {
        throw new ValidationError('Tar entry has an invalid or excessive size.', 'updateArchive');
      }
      const rawType = header[156];
      const type = rawType === 0 ? '0' : String.fromCharCode(rawType);
      const dataStart = offset + TAR_BLOCK_SIZE;
      const dataEnd = dataStart + size;
      if (dataEnd > tar.length) {
        throw new ValidationError('Tar entry payload is truncated.', 'updateArchive');
      }
      const payload = tar.subarray(dataStart, dataEnd);

      if (type === 'x') {
        pendingPax = { ...pendingPax, ...parsePaxHeader(payload) };
      } else if (type === 'g') {
        globalPax = { ...globalPax, ...parsePaxHeader(payload) };
      } else if (type === 'L') {
        nextLongName = payload.toString('utf8').replace(/\0+$/, '');
      } else {
        if (!['0', '5'].includes(type)) {
          throw new ValidationError(`Unsupported tar entry type: ${type}`, 'updateArchive');
        }
        const effectivePath = nextLongName || pendingPax.path || globalPax.path || headerPath;
        pendingPax = {};
        nextLongName = null;
        const parts = archiveParts(effectivePath);
        const normalizedPath = `${parts.join('/')}${type === '5' ? '/' : ''}`;
        if (normalizedPath.startsWith(SKILL_ARCHIVE_PREFIX)) {
          const relative = normalizedPath.slice(SKILL_ARCHIVE_PREFIX.length).replace(/\/$/, '');
          if (relative) {
            extractedBytes += size;
            if (extractedBytes > maxUnpackedBytes) {
              throw new ValidationError('Update package exceeds the unpacked size limit.', 'updateArchive');
            }
            const destination = path.join(targetRoot, ...relative.split('/'));
            const relativeCheck = path.relative(targetRoot, destination);
            if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
              throw new ValidationError('Update package attempts path traversal.', 'updateArchive');
            }
            if (type === '5') {
              fs.mkdirSync(destination, { recursive: true });
            } else {
              fs.mkdirSync(path.dirname(destination), { recursive: true });
              fs.writeFileSync(destination, payload);
              if (process.platform !== 'win32') {
                fs.chmodSync(destination, mode & 0o111 ? 0o755 : 0o644);
              }
              extractedFiles += 1;
            }
          }
        }
      }
      offset = dataStart + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    }
    if (!extractedFiles) {
      throw new ValidationError('Update package does not contain the Gantt Dashboard Skill.', 'updateArchive');
    }
    const missing = missingRuntimeFiles(targetRoot);
    if (missing.length) {
      throw new ValidationError(
        `Update package Skill is incomplete: ${missing.slice(0, 5).join(', ')}`,
        'updateArchive',
      );
    }
    let bundledVersion;
    try {
      bundledVersion = JSON.parse(fs.readFileSync(path.join(targetRoot, 'version.json'), 'utf8')).version;
    } catch {
      bundledVersion = null;
    }
    if (bundledVersion !== expected) {
      throw new ValidationError(
        `Update package version mismatch: expected ${expected}, found ${bundledVersion ?? 'missing'}.`,
        'updateArchive',
      );
    }
    return {
      skillDir: targetRoot,
      files: extractedFiles,
      bytes: extractedBytes,
    };
  } catch (error) {
    fs.rmSync(targetRoot, { recursive: true, force: true });
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(`Update package extraction failed: ${error?.message ?? String(error)}`, 'updateArchive');
  }
}
