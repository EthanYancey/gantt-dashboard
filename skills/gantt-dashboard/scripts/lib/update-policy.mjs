import { ValidationError } from './manifest.mjs';

export const UPDATE_POLICY_SCHEMA_VERSION = 1;
export const UPDATE_STATE_SCHEMA_VERSION = 1;
export const UPDATE_READY_SCHEMA_VERSION = 1;
export const UPDATE_OWNER = 'gantt-dashboard';

export const UPDATE_POLICY_FILENAME = 'update-policy.json';
export const UPDATE_STATE_FILENAME = 'update-state.json';
export const UPDATE_READY_FILENAME = 'update-ready.json';
export const UPDATE_STAGING_DIRNAME = 'updates';

export const UPDATE_CONSENTS = Object.freeze(['unasked', 'declined', 'allowed']);
export const UPDATE_DECISIONS = Object.freeze(['later', 'skip']);

export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const UPDATE_FAILURE_BACKOFF_MS = 6 * 60 * 60 * 1000;
export const UPDATE_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const UPDATE_QUIET_PERIOD_MS = 15 * 60 * 1000;

const SEMVER_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const VERSION_PATTERN = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/;

function timestamp(value, field, fallback = null) {
  if (value == null || value === '') return fallback;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new ValidationError(`${field} must be an ISO date.`, field);
  }
  return new Date(parsed).toISOString();
}

function isoNow(now = new Date()) {
  return (now instanceof Date ? now : new Date(now)).toISOString();
}

function normalizedVersion(value, field = 'version') {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!VERSION_PATTERN.test(text)) {
    throw new ValidationError(`Invalid update version: ${text}.`, field);
  }
  return text.replace(/^v/, '');
}

function parseSemver(value) {
  const text = String(value ?? '').trim();
  const match = SEMVER_PATTERN.exec(text);
  if (!match) {
    throw new ValidationError(`Invalid semantic version: ${text || '(empty)'}.`, 'version');
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function isStableVersion(value) {
  return parseSemver(value).prerelease.length === 0;
}

export function compareVersions(left, right) {
  const a = parseSemver(left);
  const b = parseSemver(right);
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
  }
  if (!a.prerelease.length && !b.prerelease.length) return 0;
  if (!a.prerelease.length) return 1;
  if (!b.prerelease.length) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = a.prerelease[index];
    const rightPart = b.prerelease[index];
    if (leftPart == null) return -1;
    if (rightPart == null) return 1;
    if (leftPart === rightPart) continue;
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      return Number(leftPart) > Number(rightPart) ? 1 : -1;
    }
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return leftPart > rightPart ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(candidate, current) {
  return compareVersions(candidate, current) > 0;
}

export function versionStatus(currentVersion, latestVersion) {
  const compared = compareVersions(latestVersion, currentVersion);
  if (compared > 0) return 'update_available';
  if (compared < 0) return 'local_ahead';
  return 'up_to_date';
}

export function defaultUpdateState() {
  return {
    schemaVersion: UPDATE_STATE_SCHEMA_VERSION,
    owner: UPDATE_OWNER,
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastError: null,
    latestVersion: null,
    promptedVersion: null,
    lastPromptedAt: null,
    deferredUntil: null,
    skippedVersions: [],
    lastDecision: null,
    lastDecisionVersion: null,
    lastInstalledAt: null,
  };
}

export function defaultUpdatePolicy(now = new Date()) {
  const at = isoNow(now);
  return {
    schemaVersion: UPDATE_POLICY_SCHEMA_VERSION,
    owner: UPDATE_OWNER,
    backgroundDownload: false,
    consent: 'unasked',
    createdAt: at,
    updatedAt: at,
  };
}

export function normalizeUpdatePolicy(input, { now = new Date() } = {}) {
  if (input == null) return defaultUpdatePolicy(now);
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Update policy must be an object.', 'policy');
  }
  if (Number(input.schemaVersion) !== UPDATE_POLICY_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported update policy schema version.', 'schemaVersion');
  }
  if (input.owner !== UPDATE_OWNER) {
    throw new ValidationError('Update policy is not owned by Gantt Dashboard.', 'owner');
  }
  const consent = String(input.consent ?? '');
  if (!UPDATE_CONSENTS.includes(consent)) {
    throw new ValidationError('Update policy consent is invalid.', 'consent');
  }
  const backgroundDownload = Boolean(input.backgroundDownload);
  if (backgroundDownload !== (consent === 'allowed')) {
    throw new ValidationError(
      'Update policy backgroundDownload must be true exactly when consent is allowed.',
      'backgroundDownload',
    );
  }
  return {
    schemaVersion: UPDATE_POLICY_SCHEMA_VERSION,
    owner: UPDATE_OWNER,
    backgroundDownload,
    consent,
    createdAt: timestamp(input.createdAt, 'createdAt', isoNow(now)),
    updatedAt: timestamp(input.updatedAt, 'updatedAt', isoNow(now)),
  };
}

export function withUpdatePolicyConsent(previous, allow, now = new Date()) {
  const at = isoNow(now);
  const base = normalizeUpdatePolicy(previous, { now });
  return normalizeUpdatePolicy({
    ...base,
    backgroundDownload: Boolean(allow),
    consent: allow ? 'allowed' : 'declined',
    updatedAt: at,
  }, { now });
}

export function updatePolicyPrompt(policy) {
  if (!policy || policy.consent !== 'unasked') return null;
  return {
    id: 'background-download-policy',
    question: 'Allow Gantt Dashboard to occasionally check for and prepare updates in the background? It will never install automatically or upload project content.',
    questionZh: '允许 Gantt Dashboard 偶尔在后台检查并预下载更新吗？它不会自动安装，也不会上传项目内容。',
    options: [
      {
        id: 'enable',
        label: 'Allow background preparation',
        labelZh: '允许后台准备更新',
        command: '$GTD version policy enable --json',
      },
      {
        id: 'disable',
        label: 'Keep background preparation off',
        labelZh: '保持后台准备关闭',
        command: '$GTD version policy disable --json',
      },
    ],
    default: 'disable',
  };
}

export function normalizeUpdateState(input) {
  if (input == null) return defaultUpdateState();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Update state must be an object.', 'state');
  }
  if (Number(input.schemaVersion) !== UPDATE_STATE_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported update state schema version.', 'schemaVersion');
  }
  if (input.owner !== UPDATE_OWNER) {
    throw new ValidationError('Update state is not owned by Gantt Dashboard.', 'owner');
  }
  const skipped = Array.isArray(input.skippedVersions) ? input.skippedVersions : [];
  const skippedVersions = [...new Set(
    skipped
      .map((item) => normalizedVersion(item, 'skippedVersions'))
      .filter(Boolean),
  )];
  const lastDecision = input.lastDecision == null ? null : String(input.lastDecision);
  if (lastDecision != null && !UPDATE_DECISIONS.includes(lastDecision)) {
    throw new ValidationError('Update state lastDecision is invalid.', 'lastDecision');
  }
  const lastError = input.lastError == null ? null : String(input.lastError).slice(0, 500);
  return {
    schemaVersion: UPDATE_STATE_SCHEMA_VERSION,
    owner: UPDATE_OWNER,
    lastAttemptAt: timestamp(input.lastAttemptAt, 'lastAttemptAt'),
    lastSuccessAt: timestamp(input.lastSuccessAt, 'lastSuccessAt'),
    lastError: lastError || null,
    latestVersion: normalizedVersion(input.latestVersion, 'latestVersion'),
    promptedVersion: normalizedVersion(input.promptedVersion, 'promptedVersion'),
    lastPromptedAt: timestamp(input.lastPromptedAt, 'lastPromptedAt'),
    deferredUntil: timestamp(input.deferredUntil, 'deferredUntil'),
    skippedVersions,
    lastDecision,
    lastDecisionVersion: normalizedVersion(input.lastDecisionVersion, 'lastDecisionVersion'),
    lastInstalledAt: timestamp(input.lastInstalledAt, 'lastInstalledAt'),
  };
}

export function normalizeUpdateReady(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Staged update metadata must be an object.', 'ready');
  }
  if (Number(input.schemaVersion) !== UPDATE_READY_SCHEMA_VERSION) {
    throw new ValidationError('Unsupported staged update schema version.', 'schemaVersion');
  }
  if (input.owner !== UPDATE_OWNER) {
    throw new ValidationError('Staged update is not owned by Gantt Dashboard.', 'owner');
  }
  const version = normalizedVersion(input.version, 'version');
  if (!version) throw new ValidationError('Staged update version is required.', 'version');
  const packageName = String(input.packageName ?? '');
  if (packageName !== 'gantt-dashboard') {
    throw new ValidationError('Staged update package name is invalid.', 'packageName');
  }
  const integrity = String(input.integrity ?? '').trim();
  if (!integrity.startsWith('sha512-')) {
    throw new ValidationError('Staged update requires sha512 integrity.', 'integrity');
  }
  const sha512 = String(input.sha512 ?? '').trim();
  if (!sha512) throw new ValidationError('Staged update requires a SHA-512 digest.', 'sha512');
  const size = Number(input.size);
  if (!Number.isInteger(size) || size <= 0) {
    throw new ValidationError('Staged update size must be a positive integer.', 'size');
  }
  return {
    schemaVersion: UPDATE_READY_SCHEMA_VERSION,
    owner: UPDATE_OWNER,
    version,
    packageName,
    integrity,
    sha512,
    size,
    downloadedAt: timestamp(input.downloadedAt, 'downloadedAt'),
    source: 'npm',
  };
}

export function backgroundCheckGate({
  policy,
  state,
  ready = null,
  currentVersion,
  hasClient = false,
  now = new Date(),
}) {
  if (!policy?.backgroundDownload || policy.consent !== 'allowed') {
    return { allowed: false, reason: 'policy_disabled' };
  }
  if (hasClient) return { allowed: false, reason: 'client_connected' };
  if (
    ready
    && isNewerVersion(ready.version, currentVersion)
    && !state.skippedVersions.includes(ready.version)
  ) {
    return { allowed: false, reason: 'already_ready' };
  }
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const attemptMs = state.lastAttemptAt ? Date.parse(state.lastAttemptAt) : NaN;
  if (state.lastError && Number.isFinite(attemptMs) && nowMs - attemptMs < UPDATE_FAILURE_BACKOFF_MS) {
    return { allowed: false, reason: 'failure_backoff' };
  }
  const successMs = state.lastSuccessAt ? Date.parse(state.lastSuccessAt) : NaN;
  if (Number.isFinite(successMs) && nowMs - successMs < UPDATE_CHECK_INTERVAL_MS) {
    return { allowed: false, reason: 'fresh' };
  }
  return { allowed: true, reason: 'due' };
}

export function assessVersionPrompt({
  policy,
  ready,
  state,
  currentVersion,
  snapshot = null,
  now = new Date(),
  quietMs = UPDATE_QUIET_PERIOD_MS,
}) {
  if (!policy?.backgroundDownload || policy.consent !== 'allowed') {
    return { shouldAsk: false, reason: 'policy_disabled' };
  }
  if (!ready) return { shouldAsk: false, reason: 'no_ready_update' };
  if (!isNewerVersion(ready.version, currentVersion)) {
    return { shouldAsk: false, reason: 'already_current' };
  }
  if (state.skippedVersions.includes(ready.version)) {
    return { shouldAsk: false, reason: 'version_skipped' };
  }
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const deferredMs = state.deferredUntil ? Date.parse(state.deferredUntil) : NaN;
  if (Number.isFinite(deferredMs) && deferredMs > nowMs) {
    return { shouldAsk: false, reason: 'deferred' };
  }
  const promptedMs = state.lastPromptedAt ? Date.parse(state.lastPromptedAt) : NaN;
  if (Number.isFinite(promptedMs) && nowMs - promptedMs < UPDATE_PROMPT_COOLDOWN_MS) {
    return { shouldAsk: false, reason: 'prompt_cooldown' };
  }
  if (!snapshot) return { shouldAsk: false, reason: 'project_unavailable' };
  const goal = snapshot.goalState ?? {};
  if (goal.status !== 'confirmed' || goal.readyToClose) {
    return { shouldAsk: false, reason: 'goal_confirmation_pending' };
  }
  if (snapshot.workflowState?.status === 'pending_confirmation') {
    return { shouldAsk: false, reason: 'workflow_confirmation_pending' };
  }
  const updatedAt = snapshot.state?.updatedAt ?? snapshot.project?.updatedAt ?? null;
  const updatedMs = updatedAt ? Date.parse(updatedAt) : NaN;
  if (Number.isFinite(updatedMs) && nowMs - updatedMs < quietMs) {
    return { shouldAsk: false, reason: 'recent_activity' };
  }
  return { shouldAsk: true, reason: 'eligible' };
}

export function applyVersionDecision(state, { version, decision, now = new Date() }) {
  const normalized = normalizedVersion(version, 'version');
  if (!normalized) throw new ValidationError('A staged update version is required.', 'version');
  if (!UPDATE_DECISIONS.includes(decision)) {
    throw new ValidationError('Decision must be later or skip.', 'decision');
  }
  const at = now instanceof Date ? now : new Date(now);
  const next = normalizeUpdateState({
    ...state,
    lastDecision: decision,
    lastDecisionVersion: normalized,
    deferredUntil: decision === 'later'
      ? new Date(at.getTime() + UPDATE_PROMPT_COOLDOWN_MS).toISOString()
      : state.deferredUntil,
    skippedVersions: decision === 'skip'
      ? [...new Set([...state.skippedVersions, normalized])]
      : state.skippedVersions,
  });
  return next;
}
