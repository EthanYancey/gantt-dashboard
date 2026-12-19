import crypto from 'node:crypto';

import { GOAL_ID_PATTERN } from './goal-registry.mjs';
import { ValidationError } from './manifest.mjs';

export const SHARE_SCHEMA_VERSION = 1;
const SHARE_RELAY_HOSTNAME = 'seekskills.online';
export const SHARE_RELAY_ORIGIN = `https://${SHARE_RELAY_HOSTNAME}`;
export const SHARE_PRESETS = Object.freeze(['standard', 'minimal']);
export const DEFAULT_SHARE_PRESET = 'standard';
export const SHARE_EXPIRY_DAYS = Object.freeze([7, 14, 30]);
export const DEFAULT_SHARE_EXPIRY_DAYS = 14;
export const SHARE_LINK_GOAL_LIMIT = 1;
export const SHARE_PASSCODE_LENGTH = 4;
export const SHARE_PASSCODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const SHARE_ELIGIBLE_GOAL_STATUSES = Object.freeze(['active', 'completed']);
export const SHARE_REQUEST_ID_PATTERN = /^sr_[A-Za-z0-9_-]{16,}$/;
export const SHARE_REVOCATION_POLICY = Object.freeze({
  mode: 'owner_manual',
  autoUpload: false,
  revoke: 'Revocation deletes shared ciphertext and unlock sessions immediately.',
  expiry: 'An expired link becomes unavailable and is purged.',
  credits: 'Used new-link credits are not refunded.',
});
export const SHARE_FIELD_DISCLOSURE = Object.freeze({
  standard: Object.freeze({
    included: Object.freeze([
      'Goal title',
      'Confirmed goal statement',
      'Confirmed in-scope work',
      'Confirmed out-of-scope boundaries',
      'Acceptance criteria',
      'Current stage',
      'Overall progress and remaining work',
      'Stage rows and progress',
      'Task title, status, progress, start date, and due date',
      'ETA range and confidence',
      'Concise evidence summary (counts and latest update only)',
      'Project start time and last updated time',
    ]),
    excluded: Object.freeze([
      'Task notes and internal comments',
      'Blocker text',
      'Sharer names',
      'Task dependencies',
      'Raw evidence, source paths, and logs',
      'Test command output',
      'Source code and complete documents',
      'Local filesystem paths',
      'Unselected goals',
    ]),
  }),
  minimal: Object.freeze({
    included: Object.freeze([
      'Goal title',
      'Confirmed goal statement',
      'Current stage',
      'Overall progress',
      'ETA range and confidence',
      'Concise evidence summary (counts and latest update only)',
      'Last updated time',
    ]),
    excluded: Object.freeze([
      'Confirmed in-scope work',
      'Confirmed out-of-scope boundaries',
      'Acceptance criteria',
      'Stage rows and task progress rows',
      'Project start time',
      'Task notes and internal comments',
      'Blocker text',
      'Sharer names',
      'Task dependencies',
      'Raw evidence, source paths, and logs',
      'Test command output',
      'Source code and complete documents',
      'Local filesystem paths',
      'Unselected goals',
    ]),
  }),
});

export function normalizeSharePreset(value = DEFAULT_SHARE_PRESET) {
  const preset = String(value ?? DEFAULT_SHARE_PRESET).trim().toLowerCase();
  if (!SHARE_PRESETS.includes(preset)) {
    throw new ValidationError(
      `Share preset must be one of: ${SHARE_PRESETS.join(', ')}.`,
      'preset',
    );
  }
  return preset;
}

export function normalizeShareRelayOrigin(value = SHARE_RELAY_ORIGIN) {
  const raw = String(value ?? '').trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ValidationError('Relay origin must be a valid URL.', 'relayOrigin');
  }
  if (
    url.protocol !== 'https:'
    || url.hostname !== SHARE_RELAY_HOSTNAME
    || url.port
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
    || url.origin !== SHARE_RELAY_ORIGIN
  ) {
    throw new ValidationError(
      `Relay origin must be the canonical Gantt Dashboard Relay: ${SHARE_RELAY_ORIGIN}.`,
      'relayOrigin',
    );
  }
  return SHARE_RELAY_ORIGIN;
}

export function normalizeShareExpiryDays(value = DEFAULT_SHARE_EXPIRY_DAYS) {
  const normalized = value == null || value === '' ? DEFAULT_SHARE_EXPIRY_DAYS : Number(value);
  if (!Number.isInteger(normalized) || !SHARE_EXPIRY_DAYS.includes(normalized)) {
    throw new ValidationError(
      `Share expiry must be one of: ${SHARE_EXPIRY_DAYS.join(', ')} days.`,
      'expiresDays',
    );
  }
  return normalized;
}

export function computeShareExpiresAt(now = new Date(), days = DEFAULT_SHARE_EXPIRY_DAYS) {
  const base = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(base.getTime())) {
    throw new ValidationError('Share expiry requires a valid timestamp.', 'now');
  }
  const normalizedDays = normalizeShareExpiryDays(days);
  return new Date(base.getTime() + normalizedDays * 24 * 60 * 60 * 1000).toISOString();
}

export function normalizeSharePasscode(value) {
  const normalized = String(value ?? '').trim().toUpperCase();
  const valid = new RegExp(`^[A-Z0-9]{${SHARE_PASSCODE_LENGTH}}$`).test(normalized);
  if (!valid) {
    throw new ValidationError(
      `Share passcode must be exactly ${SHARE_PASSCODE_LENGTH} letters or digits (A-Z, 0-9).`,
      'passcode',
    );
  }
  return normalized;
}

export function generateSharePasscode(randomInt = crypto.randomInt) {
  if (typeof randomInt !== 'function') {
    throw new ValidationError('Passcode generator requires a randomInt function.', 'randomInt');
  }
  let value = '';
  for (let index = 0; index < SHARE_PASSCODE_LENGTH; index += 1) {
    const choice = Number(randomInt(0, SHARE_PASSCODE_ALPHABET.length));
    if (!Number.isInteger(choice) || choice < 0 || choice >= SHARE_PASSCODE_ALPHABET.length) {
      throw new ValidationError('Passcode generator returned an invalid random value.', 'randomInt');
    }
    value += SHARE_PASSCODE_ALPHABET[choice];
  }
  return value;
}

export function shareFieldDisclosure(preset = DEFAULT_SHARE_PRESET) {
  const disclosure = SHARE_FIELD_DISCLOSURE[normalizeSharePreset(preset)];
  return {
    included: [...disclosure.included],
    excluded: [...disclosure.excluded],
  };
}

function normalizeGoalIdList(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new ValidationError('Select at least one goal to share.', 'goalIds');
  }
  const normalized = values.map((value, index) => {
    const id = String(value ?? '').trim();
    if (!GOAL_ID_PATTERN.test(id)) {
      throw new ValidationError(`Invalid goal id at index ${index}: ${id || '(empty)'}`, `goalIds.${index}`);
    }
    return id;
  });
  if (new Set(normalized).size !== normalized.length) {
    throw new ValidationError('Share goal ids must be unique.', 'goalIds');
  }
  return normalized;
}

export function validateShareGoalIds(values) {
  const normalized = normalizeGoalIdList(values);
  if (normalized.length > SHARE_LINK_GOAL_LIMIT) {
    throw new ValidationError('A share link can include only one goal.', 'goalIds');
  }
  return normalized;
}

export function validateLegacyShareGoalIds(values) {
  return normalizeGoalIdList(values);
}
