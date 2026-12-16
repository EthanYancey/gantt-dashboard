import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UPDATE_FAILURE_BACKOFF_MS,
  UPDATE_PROMPT_COOLDOWN_MS,
  applyVersionDecision,
  assessVersionPrompt,
  backgroundCheckGate,
  compareVersions,
  defaultUpdatePolicy,
  defaultUpdateState,
  isNewerVersion,
  isStableVersion,
  updatePolicyPrompt,
  versionStatus,
  withUpdatePolicyConsent,
} from '../skills/gantt-dashboard/scripts/lib/update-policy.mjs';

const NOW = new Date('2026-12-17T12:00:00.000Z');

function ready(version = '0.10.0') {
  return {
    version,
    downloadedAt: '2026-12-17T10:00:00.000Z',
  };
}

function quietSnapshot() {
  return {
    goalState: {
      status: 'confirmed',
      readyToClose: false,
    },
    workflowState: {
      status: 'unconfigured',
    },
    state: {
      updatedAt: '2026-12-17T09:00:00.000Z',
    },
  };
}

test('semantic version comparison and status labels are deterministic', () => {
  assert.equal(compareVersions('0.9.7', '0.9.7'), 0);
  assert.equal(compareVersions('0.10.0', '0.9.7'), 1);
  assert.equal(compareVersions('0.10.0-beta.1', '0.10.0'), -1);
  assert.equal(compareVersions('0.10.0', '0.10.0-beta.2'), 1);
  assert.equal(isNewerVersion('1.0.0', '0.9.9'), true);
  assert.equal(isStableVersion('1.0.0'), true);
  assert.equal(isStableVersion('1.0.0-beta.1'), false);
  assert.equal(versionStatus('0.9.7', '0.10.0'), 'update_available');
  assert.equal(versionStatus('0.10.0', '0.10.0'), 'up_to_date');
  assert.equal(versionStatus('0.11.0', '0.10.0'), 'local_ahead');
});

test('update policy defaults off and explicit consent is required to enable background download', () => {
  const initial = defaultUpdatePolicy(NOW);
  assert.equal(initial.backgroundDownload, false);
  assert.equal(initial.consent, 'unasked');
  assert.match(updatePolicyPrompt(initial).question, /background/i);

  const allowed = withUpdatePolicyConsent(initial, true, NOW);
  assert.equal(allowed.backgroundDownload, true);
  assert.equal(allowed.consent, 'allowed');
  assert.equal(updatePolicyPrompt(allowed), null);

  const declined = withUpdatePolicyConsent(allowed, false, NOW);
  assert.equal(declined.backgroundDownload, false);
  assert.equal(declined.consent, 'declined');
  assert.equal(updatePolicyPrompt(declined), null);
});

test('background checks require opt-in, idle server, and bounded retry windows', () => {
  const policy = withUpdatePolicyConsent(defaultUpdatePolicy(NOW), true, NOW);
  const state = defaultUpdateState();
  assert.deepEqual(
    backgroundCheckGate({
      policy: defaultUpdatePolicy(NOW),
      state,
      currentVersion: '0.9.7',
      now: NOW,
    }),
    { allowed: false, reason: 'policy_disabled' },
  );
  assert.equal(
    backgroundCheckGate({
      policy,
      state,
      currentVersion: '0.9.7',
      hasClient: true,
      now: NOW,
    }).reason,
    'client_connected',
  );
  assert.equal(
    backgroundCheckGate({
      policy,
      state,
      ready: ready(),
      currentVersion: '0.9.7',
      now: NOW,
    }).reason,
    'already_ready',
  );
  assert.equal(
    backgroundCheckGate({
      policy,
      state: {
        ...state,
        skippedVersions: ['0.10.0'],
      },
      ready: ready(),
      currentVersion: '0.9.7',
      now: NOW,
    }).allowed,
    true,
  );
  assert.equal(
    backgroundCheckGate({
      policy,
      state: {
        ...state,
        lastAttemptAt: NOW.toISOString(),
        lastError: 'network failed',
      },
      currentVersion: '0.9.7',
      now: new Date(NOW.getTime() + UPDATE_FAILURE_BACKOFF_MS - 1),
    }).reason,
    'failure_backoff',
  );
  assert.equal(
    backgroundCheckGate({
      policy,
      state: {
        ...state,
        lastSuccessAt: NOW.toISOString(),
      },
      currentVersion: '0.9.7',
      now: new Date(NOW.getTime() + 60_000),
    }).reason,
    'fresh',
  );
  assert.equal(
    backgroundCheckGate({
      policy,
      state,
      currentVersion: '0.9.7',
      now: NOW,
    }).allowed,
    true,
  );
});

test('prompt eligibility protects confirmations, recent work, cooldown, and user decisions', () => {
  const policy = withUpdatePolicyConsent(defaultUpdatePolicy(NOW), true, NOW);
  const state = defaultUpdateState();
  assert.equal(
    assessVersionPrompt({
      policy,
      ready: ready(),
      state,
      currentVersion: '0.9.7',
      snapshot: quietSnapshot(),
      now: NOW,
    }).shouldAsk,
    true,
  );
  assert.equal(
    assessVersionPrompt({
      policy,
      ready: ready(),
      state,
      currentVersion: '0.9.7',
      snapshot: {
        ...quietSnapshot(),
        goalState: { status: 'unconfirmed', readyToClose: false },
      },
      now: NOW,
    }).reason,
    'goal_confirmation_pending',
  );
  assert.equal(
    assessVersionPrompt({
      policy,
      ready: ready(),
      state,
      currentVersion: '0.9.7',
      snapshot: {
        ...quietSnapshot(),
        workflowState: { status: 'pending_confirmation' },
      },
      now: NOW,
    }).reason,
    'workflow_confirmation_pending',
  );
  assert.equal(
    assessVersionPrompt({
      policy,
      ready: ready(),
      state,
      currentVersion: '0.9.7',
      snapshot: {
        ...quietSnapshot(),
        state: { updatedAt: '2026-12-17T11:50:00.000Z' },
      },
      now: NOW,
    }).reason,
    'recent_activity',
  );
  const later = applyVersionDecision(state, {
    version: ready().version,
    decision: 'later',
    now: NOW,
  });
  assert.equal(
    assessVersionPrompt({
      policy,
      ready: ready(),
      state: later,
      currentVersion: '0.9.7',
      snapshot: quietSnapshot(),
      now: new Date(NOW.getTime() + UPDATE_PROMPT_COOLDOWN_MS - 1),
    }).reason,
    'deferred',
  );
  const skipped = applyVersionDecision(state, {
    version: ready().version,
    decision: 'skip',
    now: NOW,
  });
  assert.equal(
    assessVersionPrompt({
      policy,
      ready: ready(),
      state: skipped,
      currentVersion: '0.9.7',
      snapshot: quietSnapshot(),
      now: new Date(NOW.getTime() + UPDATE_PROMPT_COOLDOWN_MS * 2),
    }).reason,
    'version_skipped',
  );
});
