import { translate } from './i18n.js';

const SHARE_HEADERS = { 'x-gantt-dashboard-share': '1' };

let lang = 'en';
let overview = null;
let selectionInitialized = false;
const selectedGoalIds = new Set();
let preset = 'standard';
let expiryDays = 14;
let passwordProtected = false;
let pendingPreview = null;
let actionHandler = null;
let noticeTimer = null;
let forceConnect = false;
let requestedBoardName = null;
let requestedLoginEmail = '';
let emailLoginRequested = false;
let loginCooldownUntil = 0;
let loginCooldownTimer = null;
let pendingBrowserSessionSync = null;
const revealState = new Map();
const SHARE_ERROR_KEYS = {
  relaySession: 'share_error_reconnect',
  invalid_session: 'share_error_reconnect',
  authentication_required: 'share_error_reconnect',
  subscription_required: 'share_error_subscription',
  hosting_entitlement_required: 'share_error_subscription',
  active_link_limit: 'share_error_active_limit',
  creation_quota_exhausted: 'share_error_quota',
  invalid_connect_code: 'share_error_connect_code',
  invalid_email: 'share_error_email',
  invalid_code: 'share_error_code',
  share_not_found: 'share_error_link',
  share_unavailable: 'share_error_link',
};

function byId(id) {
  return document.getElementById(id);
}

function t(key, vars = {}) {
  return translate(lang, key, vars);
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = String(value ?? '');
}

function clear(element) {
  if (element) element.replaceChildren();
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    cache: 'no-store',
    headers: {
      ...SHARE_HEADERS,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || payload?.ok === false) {
    const error = new Error(payload?.error || `Request failed (${response.status}).`);
    error.code = payload?.code || `http_${response.status}`;
    throw error;
  }
  return payload;
}

function clearMessages() {
  byId('share-error').hidden = true;
  byId('share-error').textContent = '';
  byId('share-notice').hidden = true;
  byId('share-notice').textContent = '';
  byId('share-action-error').hidden = true;
  byId('share-action-error').textContent = '';
}

function showError(message) {
  byId('share-notice').hidden = true;
  const error = byId('share-error');
  error.textContent = message;
  error.hidden = false;
}

function shareErrorMessage(error, fallbackKey = 'share_error_action') {
  const mapped = error?.code ? SHARE_ERROR_KEYS[error.code] : null;
  return t(mapped || fallbackKey);
}

function handleFailure(error, fallbackKey = 'share_error_action') {
  if (['relaySession', 'invalid_session', 'authentication_required'].includes(error?.code)) {
    forceConnect = true;
    render();
  }
  showError(shareErrorMessage(error, fallbackKey));
}

function showNotice(message) {
  byId('share-error').hidden = true;
  const notice = byId('share-notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice.hidden = true;
    notice.textContent = '';
  }, 6000);
}

async function withBusy(button, action) {
  const previous = button.textContent;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = t('share_working');
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.textContent = previous;
  }
}

function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function goalTitle(goalId) {
  const goal = overview?.shareableGoals?.find((item) => item.id === goalId);
  return goal?.title || goalId;
}

function renderStaticText() {
  setText('share-open', t('share_button'));
  setText('share-dialog-kicker', t('share_kicker'));
  setText('share-dialog-title', t('share_title'));
  byId('share-close')?.setAttribute('aria-label', t('share_close'));

  setText('share-disclosure-title', t('share_disclosure_title'));
  setText('share-disclosure-lede', t('share_disclosure_lede'));
  setText('share-disclosure-summary', t('share_disclosure_summary'));
  setText('share-trust-link-title', t('share_trust_link_title'));
  setText('share-trust-link-body', t('share_trust_link_body'));
  setText('share-trust-encryption-title', t('share_trust_encryption_title'));
  setText('share-trust-encryption-body', t('share_trust_encryption_body'));
  setText('share-trust-payer-title', t('share_trust_payer_title'));
  setText('share-trust-payer-body', t('share_trust_payer_body'));
  setText('share-trust-email-title', t('share_trust_email_title'));
  setText('share-trust-email-body', t('share_trust_email_body'));

  setText('share-login-kicker', t('share_login_kicker'));
  setText('share-login-title', t('share_login_title'));
  setText('share-login-lede', t('share_login_lede'));
  setText('share-login-local-title', t('share_login_local_title'));
  setText('share-login-local-body', t('share_login_local_body'));
  setText('share-login-remote-title', t('share_login_remote_title'));
  setText('share-login-remote-body', t('share_login_remote_body'));
  setText('share-login-email-label', t('share_login_email_label'));
  byId('share-login-email')?.setAttribute('placeholder', t('share_login_email_placeholder'));
  setText('share-login-code-label', t('share_login_code_label'));
  byId('share-login-code')?.setAttribute('placeholder', t('share_login_code_placeholder'));
  setText('share-login-verify', t('share_login_verify'));
  setText('share-login-quota', t('share_login_quota'));
  setText('share-login-privacy', t('share_login_privacy'));
  setText('share-connect-label', t('share_connect_code'));
  byId('share-connect-code')?.setAttribute('placeholder', t('share_connect_placeholder'));
  setText('share-connect-submit', t('share_connect_action'));
  setText('share-portal-link', t('share_login_link'));
  setText('share-portal-link-connected', t('share_manage_portal'));
  setText('share-connect-manual', t('share_connect_manual'));

  setText('share-connected-title', t('share_connected'));
  setText('share-connected-help', t('share_connected_help'));
  setText('share-disconnect', t('share_disconnect'));
  setText('share-bridge-kicker', t('share_bridge_kicker'));
  setText('share-bridge-title', t('share_bridge_title'));
  setText('share-bridge-help', t('share_bridge_help'));
  setText('share-bridge-enable-title', t('share_bridge_enable_title'));
  setText('share-bridge-enable-help', t('share_bridge_enable_help'));

  setText('share-settings-title', t('share_settings_title'));
  setText('share-manage-kicker', t('share_new_link_kicker'));
  setText('share-manage-title', t('share_manage_title'));
  setText('share-manage-help', t('share_manage_help'));
  setText('share-goals-label', t('share_goals_label'));
  setText('share-no-goals', t('share_no_goals'));
  setText('share-preset-label', t('share_preset_label'));
  setText('share-standard-title', t('share_preset_standard'));
  setText('share-standard-help', t('share_preset_standard_help'));
  setText('share-minimal-title', t('share_preset_minimal'));
  setText('share-minimal-help', t('share_preset_minimal_help'));
  setText('share-expiry-label', t('share_expiry_label'));
  for (const button of document.querySelectorAll('[data-share-expiry]')) {
    button.textContent = t('share_days', { days: button.dataset.shareExpiry });
  }
  setText('share-password-label', t('share_password_label'));
  setText('share-password-help', t('share_password_help'));
  setText('share-data-loss-title', t('share_data_loss_title'));
  setText('share-data-loss-body', t('share_data_loss_body'));
  setText('share-review-create', t('share_preview'));

  setText('share-confirm-destination-label', t('share_confirm_destination'));
  setText('share-confirm-expires-label', t('share_confirm_expires'));
  setText('share-confirm-preset-label', t('share_confirm_preset'));
  setText('share-confirm-password-label', t('share_confirm_password'));
  setText('share-confirm-goals-label', t('share_confirm_goals'));
  setText('share-confirm-included-label', t('share_confirm_included'));
  setText('share-confirm-excluded-label', t('share_confirm_excluded'));
  setText('share-confirm-revoke-note', t('share_confirm_revoke_preview'));
  setText('share-confirm-supersede-note', t('share_confirm_supersede_preview'));
  setText('share-confirm-privacy-label', t('share_confirm_privacy_title'));
  setText('share-confirm-privacy', t('share_confirm_privacy'));
  setText('share-confirm-back', t('share_confirm_back'));

  setText('share-links-kicker', t('share_owner_controls_kicker'));
  setText('share-links-title', t('share_links_title'));
  setText('share-links-empty', t('share_links_empty'));
  setText('share-local-secret-note', t('share_local_secret_note'));

  setText('share-action-kicker', t('share_confirm_owner_kicker'));
  setText('share-action-cancel', t('share_action_cancel'));
  setText('share-action-confirm', t('share_action_confirm'));
}

function renderGoalOptions() {
  const container = byId('share-goal-options');
  clear(container);
  const goals = overview?.shareableGoals ?? [];
  byId('share-no-goals').hidden = goals.length > 0;
  for (const goal of goals) {
    const label = element('label', 'share-goal-option');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'share-goal';
    input.value = goal.id;
    input.checked = selectedGoalIds.has(goal.id);
    input.addEventListener('change', () => {
      if (!input.checked) return;
      selectedGoalIds.clear();
      selectedGoalIds.add(goal.id);
      renderCreateForm();
    });
    const copy = element('span');
    copy.append(
      element('strong', '', goal.title || goal.id),
      element(
        'small',
        '',
        t('share_goal_meta', {
          progress: Math.max(0, Math.min(100, Number(goal.progress) || 0)),
          status: translate(lang, `goal_status_${goal.status}`),
        }),
      ),
    );
    label.append(input, copy);
    container.append(label);
  }
}

function renderCreateForm() {
  renderGoalOptions();
  for (const button of document.querySelectorAll('[data-share-preset]')) {
    button.setAttribute('aria-pressed', String(button.dataset.sharePreset === preset));
  }
  for (const button of document.querySelectorAll('[data-share-expiry]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.shareExpiry) === expiryDays));
  }
  byId('share-password-toggle').checked = passwordProtected;
  byId('share-review-create').disabled = selectedGoalIds.size === 0;
  setText(
    'share-settings-summary',
    t('share_settings_summary', {
      preset: preset === 'minimal' ? t('share_preset_minimal') : t('share_preset_standard'),
      days: expiryDays,
      password: passwordProtected
        ? t('share_password_enabled')
        : t('share_password_disabled'),
    }),
  );
}

function currentLoginEmail() {
  return String(byId('share-login-email')?.value ?? '').trim().toLowerCase();
}

function stopLoginCooldown({ reset = false } = {}) {
  clearInterval(loginCooldownTimer);
  loginCooldownTimer = null;
  if (reset) loginCooldownUntil = 0;
}

function renderEmailLoginState() {
  const codeForm = byId('share-login-code-form');
  if (!codeForm) return;
  const email = currentLoginEmail();
  if (emailLoginRequested && email !== requestedLoginEmail) {
    emailLoginRequested = false;
    requestedLoginEmail = '';
    stopLoginCooldown({ reset: true });
    const code = byId('share-login-code');
    if (code) code.value = '';
  }
  const requested = emailLoginRequested && email === requestedLoginEmail;
  codeForm.hidden = !requested;
  const remaining = Math.max(
    0,
    Math.ceil((loginCooldownUntil - Date.now()) / 1000),
  );
  if (remaining === 0 && loginCooldownTimer) {
    clearInterval(loginCooldownTimer);
    loginCooldownTimer = null;
  }
  const send = byId('share-login-send');
  if (send) {
    send.disabled = remaining > 0;
    send.textContent = remaining > 0
      ? t('share_login_resend_wait', { seconds: remaining })
      : requested
        ? t('share_login_resend')
        : t('share_login_send_code');
  }
  if (remaining > 0 && !loginCooldownTimer) {
    loginCooldownTimer = setInterval(() => renderEmailLoginState(), 1000);
  }
}

function startLoginCooldown(seconds = 60) {
  loginCooldownUntil = Date.now() + seconds * 1000;
  stopLoginCooldown();
  renderEmailLoginState();
}

function resetEmailLogin() {
  emailLoginRequested = false;
  requestedLoginEmail = '';
  stopLoginCooldown({ reset: true });
  const code = byId('share-login-code');
  if (code) code.value = '';
  renderEmailLoginState();
}

function closeBrowserSessionSync(result = false) {
  const pending = pendingBrowserSessionSync;
  if (!pending) return null;
  pendingBrowserSessionSync = null;
  clearTimeout(pending.timer);
  try { pending.popup.close(); } catch { /* popup already closed */ }
  pending.resolve(result);
  return pending;
}

function closeSessionSyncPopup(popup) {
  if (!popup) return;
  try { popup.close(); } catch { /* popup already closed */ }
}

function openSessionSyncPopup() {
  try {
    return window.open(
      'about:blank',
      'gantt-dashboard-session-sync',
      'popup,width=460,height=640',
    );
  } catch {
    return null;
  }
}

function navigateSessionSyncPopup(popup, href) {
  try {
    const link = popup.document.createElement('a');
    link.href = href;
    link.rel = 'noreferrer';
    popup.document.body.append(link);
    link.click();
    link.remove();
    return true;
  } catch {
    return false;
  }
}

function syncBrowserSessionFromRelay(popup = null) {
  if (pendingBrowserSessionSync) {
    if (popup !== pendingBrowserSessionSync.popup) closeSessionSyncPopup(popup);
    return pendingBrowserSessionSync.promise;
  }
  if (!overview?.relayOrigin || !popup || popup.closed) {
    closeSessionSyncPopup(popup);
    return Promise.resolve(false);
  }
  let relayOrigin;
  try {
    relayOrigin = new URL(overview.relayOrigin).origin;
  } catch {
    closeSessionSyncPopup(popup);
    return Promise.resolve(false);
  }
  const nonce = globalThis.crypto?.randomUUID?.()
    ?? `sync-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const url = new URL('/quota/', relayOrigin);
  url.hash = new URLSearchParams({
    'gd-session-sync': '1',
    origin: window.location.origin,
    nonce,
  }).toString();
  if (!navigateSessionSyncPopup(popup, url.href)) {
    closeSessionSyncPopup(popup);
    return Promise.resolve(false);
  }
  window.focus();
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  pendingBrowserSessionSync = {
    popup,
    nonce,
    relayOrigin,
    promise,
    resolve,
    timer: setTimeout(() => closeBrowserSessionSync(false), 5000),
  };
  return promise;
}

async function handleBrowserSessionMessage(event) {
  const pending = pendingBrowserSessionSync;
  if (!pending) return;
  if (event.source !== pending.popup || event.origin !== pending.relayOrigin) return;
  const payload = event.data;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  if (Object.keys(payload).some((key) => (
    !['type', 'nonce', 'status', 'code'].includes(key)
  ))) return;
  if (payload.type !== 'gantt-dashboard:browser-session') return;
  if (payload.nonce !== pending.nonce) return;

  clearTimeout(pending.timer);
  pendingBrowserSessionSync = null;
  try { pending.popup.close(); } catch { /* popup already closed */ }

  if (
    payload.status === 'connected'
    && typeof payload.code === 'string'
    && /^[A-Za-z0-9_-]{16,64}$/.test(payload.code)
  ) {
    try {
      await api('/api/share/connect', {
        method: 'POST',
        body: { code: payload.code },
      });
      forceConnect = false;
      await refreshOverview();
      showNotice(t('share_notice_session_synced'));
      pending.resolve(true);
      return;
    } catch (error) {
      handleFailure(error, 'share_error_session_sync');
    }
  }
  pending.resolve(false);
}

function renderStatusTree() {
  const connected = Boolean(overview?.connected) && !forceConnect;
  byId('share-connect-section').hidden = connected;
  byId('share-connected-section').hidden = !connected;
  byId('share-create-view').hidden = !connected || Boolean(pendingPreview);
  byId('share-confirm-view').hidden = !pendingPreview;
  const hasShares = (overview?.shares?.length ?? 0) > 0;
  byId('share-links-view').hidden = !connected && !hasShares;
  byId('share-local-secret-note').hidden = !hasShares;
  const email = String(overview?.sharingEmail ?? '').trim();
  setText(
    'share-connected-help',
    email ? t('share_connected_help_email', { email }) : t('share_connected_help'),
  );
  renderBridge();
}

function renderBridge() {
  const bridge = overview?.localBridge ?? {};
  const checkbox = byId('share-bridge-enabled');
  const status = byId('share-bridge-status');
  const pair = byId('share-bridge-pair');
  const disconnect = byId('share-bridge-disconnect');
  if (!checkbox || !status || !pair || !disconnect) return;
  const enabled = Boolean(bridge.enabled);
  const paired = Boolean(bridge.paired);
  checkbox.checked = enabled;
  pair.textContent = t(paired ? 'share_bridge_repair' : 'share_bridge_pair');
  pair.disabled = !bridge.port;
  disconnect.hidden = !paired;
  status.textContent = !enabled
    ? t('share_bridge_disabled')
    : t(paired ? 'share_bridge_paired' : 'share_bridge_unpaired');
  status.dataset.state = !enabled ? 'off' : paired ? 'paired' : 'unpaired';
}

function renderConfirmView() {
  if (!pendingPreview) return;
  const { mode, preview } = pendingPreview;
  setText('share-confirm-kicker', t('share_confirm_owner_kicker'));
  setText(
    'share-confirm-title',
    mode === 'sync' ? t('share_confirm_sync_title') : t('share_confirm_create_title'),
  );
  setText(
    'share-confirm-lede',
    mode === 'sync' ? t('share_confirm_sync_lede') : t('share_confirm_create_lede'),
  );
  setText('share-confirm-destination', preview.relayOrigin);
  setText('share-confirm-expires', formatDate(preview.expiresAt));
  setText(
    'share-confirm-preset',
    preview.preset === 'minimal' ? t('share_preset_minimal') : t('share_preset_standard'),
  );
  setText(
    'share-confirm-password',
    preview.passwordProtected ? t('share_confirm_passcode_on') : t('share_confirm_not_used'),
  );

  const goalContainer = byId('share-confirm-goals');
  clear(goalContainer);
  for (const goal of preview.goalTitles ?? []) {
    const chip = element('span', 'share-confirm-goal');
    chip.append(element('code', '', goal.id), element('span', '', goal.title));
    goalContainer.append(chip);
  }
  byId('share-confirm-revoke-note').hidden = preview.result !== 'revoke';
  byId('share-confirm-supersede-note').hidden = mode !== 'create' || preview.result === 'revoke';

  const included = byId('share-confirm-included');
  included.replaceChildren(...(preview.includedFields ?? []).map(
    (item) => element('li', '', item),
  ));
  const excluded = byId('share-confirm-excluded');
  excluded.replaceChildren(...(preview.excludedFields ?? []).map(
    (item) => element('li', '', item),
  ));
  setText(
    'share-confirm-action',
    preview.result === 'revoke'
      ? t('share_confirm_revoke')
      : mode === 'sync'
        ? t('share_confirm_sync')
        : t('share_confirm_create'),
  );
}

function secretField({
  share,
  field,
  label,
  value,
}) {
  const row = element('div', 'share-secret-row');
  const wrapper = element('label', 'share-secret-field');
  wrapper.append(element('span', '', label));
  const input = document.createElement('input');
  input.className = 'share-secret-value';
  input.type = 'password';
  input.readOnly = true;
  input.autocomplete = 'off';
  input.value = value;
  input.setAttribute('aria-label', label);
  wrapper.append(input);
  const revealKey = `${share.shareId}:${field}`;
  const revealed = Boolean(revealState.get(revealKey));
  input.type = revealed ? 'text' : 'password';
  const revealButton = element(
    'button',
    'share-button subtle',
    revealed ? t('share_hide') : t('share_reveal'),
  );
  revealButton.type = 'button';
  revealButton.addEventListener('click', () => {
    revealState.set(revealKey, !revealed);
    renderShares();
  });
  const copyButton = element(
    'button',
    'share-button subtle',
    field === 'link' ? t('share_copy_link') : t('share_copy_passcode'),
  );
  copyButton.type = 'button';
  copyButton.addEventListener('click', () => copyField(input, copyButton));
  row.append(wrapper, revealButton, copyButton);
  return row;
}

async function copyField(input, button) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(input.value);
    copied = true;
  } catch {
    input.focus();
    input.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
  }
  const previous = button.textContent;
  button.textContent = copied ? t('share_copied') : t('share_copy_failed');
  setTimeout(() => { button.textContent = previous; }, 1600);
}

function openActionDialog({
  title,
  body,
  confirmLabel,
  danger = false,
  onConfirm,
}) {
  actionHandler = onConfirm;
  setText('share-action-title', title);
  setText('share-action-body', body);
  const confirm = byId('share-action-confirm');
  confirm.textContent = confirmLabel;
  confirm.className = `share-button ${danger ? 'danger' : 'primary'}`;
  byId('share-action-error').hidden = true;
  byId('share-action-error').textContent = '';
  byId('share-action-dialog').showModal();
}

function closeActionDialog() {
  actionHandler = null;
  byId('share-action-dialog').close();
}

function renderShares() {
  const shares = overview?.shares ?? [];
  const list = byId('share-links-list');
  clear(list);
  byId('share-links-empty').hidden = shares.length > 0;
  const activeCount = shares.filter((share) => (
    ['active', 'sync_pending'].includes(share.status)
  )).length;
  setText(
    'share-links-count',
    t('share_links_count', {
      count: activeCount,
      max: overview?.limits?.maxActiveLinks ?? 5,
    }),
  );

  for (const share of shares) {
    const remoteReady = ['active', 'sync_pending', 'error'].includes(share.status);
    const card = element('article', 'share-link-card');
    card.dataset.shareId = share.shareId;
    const head = element('div', 'share-link-head');
    const title = element('div', 'share-link-title');
    title.append(
      element('strong', '', share.goalIds.map(goalTitle).join(' · ') || share.shareId),
      element('span', `share-link-badge ${share.status}`, t(`share_status_${share.status}`)),
    );
    head.append(title);
    card.append(head);

    const meta = element('div', 'share-link-meta');
    meta.append(
      element('span', '', t('share_expires', { time: formatDate(share.expiresAt) })),
      element(
        'span',
        '',
        share.lastSyncedAt
          ? t('share_last_sync', { time: formatDate(share.lastSyncedAt) })
          : t('share_never'),
      ),
      element('span', '', share.preset === 'minimal' ? t('share_preset_minimal') : t('share_preset_standard')),
      element('span', '', share.passwordProtected ? t('share_confirm_passcode_on') : t('share_confirm_not_used')),
    );
    if (share.syncError) meta.append(element('span', '', share.syncError));
    card.append(meta);

    const secrets = element('div', 'share-secret-grid');
    secrets.append(
      secretField({
        share,
        field: 'link',
        label: t('share_link_label'),
        value: share.link,
      }),
    );
    if (share.passwordProtected) {
      secrets.append(
        secretField({
          share,
          field: 'passcode',
          label: t('share_passcode_label_short'),
          value: share.passcode,
        }),
      );
    }
    card.append(secrets);

    const actions = element('div', 'share-link-actions');
    if (share.retryRequestId) {
      const retry = element('button', 'share-button primary', t('share_retry_publish'));
      retry.type = 'button';
      retry.disabled = !overview.connected;
      retry.addEventListener('click', () => {
        openActionDialog({
          title: t('share_retry_publish_title'),
          body: t('share_retry_publish_body'),
          confirmLabel: t('share_retry_publish'),
          onConfirm: async () => {
            await api('/api/share/create', {
              method: 'POST',
              body: { requestId: share.retryRequestId },
            });
            await refreshOverview();
            showNotice(t('share_notice_created'));
            requestAnimationFrame(() => {
              byId('share-links-view')?.scrollIntoView({ block: 'start' });
            });
          },
        });
      });
      actions.append(retry);
    }
    if (!share.retryRequestId && ['active', 'sync_pending', 'error'].includes(share.status)) {
      const sync = element('button', 'share-button subtle', t('share_sync'));
      sync.type = 'button';
      sync.disabled = !overview.connected;
      sync.addEventListener('click', () => previewSync(share.shareId));
      actions.append(sync);
    }
    if (remoteReady) {
      const renewSelect = element('select', 'share-renew-select');
      renewSelect.setAttribute('aria-label', t('share_expiry_label'));
      for (const days of overview?.limits?.expiries ?? [7, 14, 30]) {
        const option = document.createElement('option');
        option.value = String(days);
        option.textContent = t('share_days', { days });
        option.selected = days === 14;
        renewSelect.append(option);
      }
      const renew = element('button', 'share-button subtle', t('share_renew'));
      renew.type = 'button';
      renew.disabled = !overview.connected;
      renew.addEventListener('click', () => {
        const days = Number(renewSelect.value);
        openActionDialog({
          title: t('share_action_renew_title'),
          body: t('share_action_renew_body', { days }),
          confirmLabel: t('share_renew'),
          onConfirm: async () => {
            await api('/api/share/renew', {
              method: 'POST',
              body: { shareId: share.shareId, expiresDays: days },
            });
            await refreshOverview();
            showNotice(t('share_notice_renewed'));
          },
        });
      });
      actions.append(renewSelect, renew);
    }
    if (share.passwordProtected && remoteReady) {
      const rotate = element('button', 'share-button subtle', t('share_rotate'));
      rotate.type = 'button';
      rotate.disabled = !overview.connected;
      rotate.addEventListener('click', () => {
        openActionDialog({
          title: t('share_action_rotate_title'),
          body: t('share_action_rotate_body'),
          confirmLabel: t('share_rotate'),
          onConfirm: async () => {
            await api('/api/share/passcode', {
              method: 'POST',
              body: { shareId: share.shareId },
            });
            revealState.delete(`${share.shareId}:passcode`);
            await refreshOverview();
            showNotice(t('share_notice_rotated'));
          },
        });
      });
      actions.append(rotate);
    }
    const revoke = element('button', 'share-button danger', t('share_revoke'));
    revoke.type = 'button';
    revoke.disabled = !overview.connected;
    revoke.addEventListener('click', () => {
      openActionDialog({
        title: t('share_action_revoke_title'),
        body: t('share_action_revoke_body'),
        confirmLabel: t('share_confirm_revoke'),
        danger: true,
        onConfirm: async () => {
          await api('/api/share/revoke', {
            method: 'POST',
            body: { shareId: share.shareId },
          });
          revealState.delete(`${share.shareId}:link`);
          revealState.delete(`${share.shareId}:passcode`);
          await refreshOverview();
          showNotice(t('share_notice_revoked'));
        },
      });
    });
    actions.append(revoke);
    card.append(actions);
    list.append(card);
  }
}

function render() {
  renderStaticText();
  renderEmailLoginState();
  if (!overview) return;
  renderStatusTree();
  renderCreateForm();
  if (pendingPreview) renderConfirmView();
  renderShares();
  if (!overview.connected && overview.shares.length) {
    setText('share-links-title', t('share_links_title'));
  }
}

async function refreshOverview() {
  const next = await api('/api/share/overview');
  overview = next;
  const portal = byId('share-portal-link');
  const connectedPortal = byId('share-portal-link-connected');
  if (portal && overview.relayOrigin) {
    portal.href = `${overview.relayOrigin}/quota/`;
  }
  if (connectedPortal && overview.relayOrigin) {
    connectedPortal.href = `${overview.relayOrigin}/quota/`;
  }
  const shareable = new Set((overview.shareableGoals ?? []).map((goal) => goal.id));
  for (const id of [...selectedGoalIds]) {
    if (!shareable.has(id)) selectedGoalIds.delete(id);
  }
  if (!selectionInitialized) {
    selectionInitialized = true;
    const requested = (overview.shareableGoals ?? [])
      .find((goal) => goal.title === requestedBoardName);
    const current = window.__ganttDashboard?.getCurrentGoalId?.();
    if (requested) selectedGoalIds.add(requested.id);
    else if (current && shareable.has(current)) selectedGoalIds.add(current);
    else if (overview.shareableGoals?.[0]) selectedGoalIds.add(overview.shareableGoals[0].id);
    requestedBoardName = null;
  }
  render();
}

async function openQuotaPortal(event) {
  event?.preventDefault();
  if (!overview) {
    try {
      await refreshOverview();
    } catch (error) {
      handleFailure(error, 'share_error_unavailable');
      return;
    }
  }
  let relayOrigin;
  try {
    relayOrigin = new URL(overview.relayOrigin).origin;
  } catch {
    showError(t('share_error_unavailable'));
    return;
  }
  const quotaWindow = window.open(`${relayOrigin}/quota/`, '_blank');
  if (!quotaWindow) {
    showError(t('share_error_unavailable'));
    return;
  }
  quotaWindow.focus();
}

async function updateBridgeEnabled(enabled, checkbox) {
  clearMessages();
  checkbox.disabled = true;
  try {
    await api('/api/share/bridge', {
      method: 'POST',
      body: { enabled: Boolean(enabled) },
    });
    await refreshOverview();
  } catch (error) {
    checkbox.checked = !enabled;
    handleFailure(error, 'share_error_bridge');
  } finally {
    checkbox.disabled = false;
  }
}

async function pairQuotaBridge(button) {
  clearMessages();
  try {
    const result = await withBusy(button, () => api('/api/share/bridge/pair', {
      method: 'POST',
      body: {},
    }));
    const popup = window.open(result.url, '_blank');
    if (!popup) {
      showError(t('share_error_unavailable'));
      return;
    }
    popup.opener = null;
    popup.focus();
    showNotice(t('share_bridge_notice_paired'));
  } catch (error) {
    handleFailure(error, 'share_error_bridge');
  }
}

async function disconnectQuotaBridge(button) {
  clearMessages();
  try {
    await withBusy(button, () => api('/api/share/bridge/disconnect', {
      method: 'POST',
      body: {},
    }));
    await refreshOverview();
    showNotice(t('share_bridge_notice_disconnected'));
  } catch (error) {
    handleFailure(error, 'share_error_bridge');
  }
}

function incomingLocalAction() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = String(params.get('gd-connect') ?? '').trim();
  const directShare = params.get('gd-share') === '1';
  if (!code && !directShare) return null;
  return {
    code: code || null,
    directShare,
    board: String(params.get('board') ?? '').trim().slice(0, 200) || null,
  };
}

async function consumeIncomingLocalConnect() {
  const incoming = incomingLocalAction();
  if (!incoming) return false;
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${window.location.search}`,
  );
  requestedBoardName = incoming.board;
  try {
    if (incoming.code) {
      await api('/api/share/connect', {
        method: 'POST',
        body: { code: incoming.code },
      });
      forceConnect = false;
    }
    await openShareDialog({
      syncBrowserSession: incoming.directShare && !incoming.code,
    });
    if (incoming.board && overview) {
      const match = (overview.shareableGoals ?? [])
        .find((goal) => goal.title === incoming.board);
      if (match) {
        selectedGoalIds.clear();
        selectedGoalIds.add(match.id);
        render();
      }
    }
    if (incoming.directShare) {
      showNotice(t(
        overview?.connected && !forceConnect
          ? 'share_notice_direct_ready'
          : 'share_notice_direct_sign_in',
      ));
      if (overview?.connected && !forceConnect) {
        requestAnimationFrame(() => {
          byId('share-create-view')?.scrollIntoView({ block: 'start' });
        });
      }
    } else {
      showNotice(t('share_notice_connected'));
    }
  } catch (error) {
    try {
      await openShareDialog();
    } catch {
      // The connection error is the primary recoverable failure.
    }
    handleFailure(error, 'share_error_connect');
  }
  return true;
}

async function openShareDialog({ syncBrowserSession = false } = {}) {
  clearMessages();
  const dialog = byId('share-dialog');
  if (!dialog.open) dialog.showModal();
  const knownConnected = Boolean(overview?.connected) && !forceConnect;
  const preopenAttempted = syncBrowserSession && !knownConnected;
  const sessionPopup = preopenAttempted ? openSessionSyncPopup() : null;
  try {
    await refreshOverview();
    if (!dialog.open) {
      closeSessionSyncPopup(sessionPopup);
      return;
    }
    if (overview.connectionError) showError(t('share_error_unavailable'));
    if (syncBrowserSession && !overview.connected && !forceConnect) {
      const popup = preopenAttempted ? sessionPopup : openSessionSyncPopup();
      await syncBrowserSessionFromRelay(popup);
    } else {
      closeSessionSyncPopup(sessionPopup);
    }
  } catch (error) {
    closeSessionSyncPopup(sessionPopup);
    handleFailure(error, 'share_error_unavailable');
  }
}

async function requestEmailLoginCode() {
  clearMessages();
  const form = byId('share-login-form');
  const input = byId('share-login-email');
  const button = byId('share-login-send');
  if (!form?.reportValidity() || !input || !button) return;
  const email = input.value.trim();
  let normalizedEmail = email;
  try {
    await withBusy(button, async () => {
      const result = await api('/api/share/email/request', {
        method: 'POST',
        body: { email },
      });
      normalizedEmail = String(result.email ?? email).trim();
    });
    input.value = normalizedEmail;
    requestedLoginEmail = normalizedEmail.toLowerCase();
    emailLoginRequested = true;
    byId('share-login-code').value = '';
    startLoginCooldown(60);
    showNotice(t('share_notice_code_sent', { email: normalizedEmail }));
    byId('share-login-code')?.focus();
  } catch (error) {
    handleFailure(error, 'share_error_email_request');
  }
}

async function verifyEmailLoginCode() {
  clearMessages();
  const form = byId('share-login-code-form');
  const emailInput = byId('share-login-email');
  const codeInput = byId('share-login-code');
  const button = byId('share-login-verify');
  if (!form?.reportValidity() || !emailInput || !codeInput || !button) return;
  try {
    await withBusy(button, async () => {
      await api('/api/share/email/verify', {
        method: 'POST',
        body: {
          email: emailInput.value.trim(),
          code: codeInput.value.trim(),
        },
      });
    });
    resetEmailLogin();
    forceConnect = false;
    await refreshOverview();
    showNotice(t('share_notice_signed_in'));
  } catch (error) {
    handleFailure(error, 'share_error_email_verify');
  }
}

async function previewCreate() {
  clearMessages();
  if (!selectedGoalIds.size) {
    showError(t('share_no_goals'));
    return;
  }
  const button = byId('share-review-create');
  try {
    await withBusy(button, async () => {
      const result = await api('/api/share/prepare', {
        method: 'POST',
        body: {
          goalIds: [...selectedGoalIds],
          preset,
          expiresDays: expiryDays,
          passwordProtected,
        },
      });
      pendingPreview = {
        mode: 'create',
        requestId: result.requestId,
        preview: result.preview,
      };
      render();
      byId('share-confirm-view').scrollIntoView({ block: 'start' });
    });
  } catch (error) {
    handleFailure(error, 'share_error_preview');
  }
}

async function previewSync(shareId) {
  clearMessages();
  try {
    const result = await api('/api/share/prepare-sync', {
      method: 'POST',
      body: { shareId },
    });
    pendingPreview = {
      mode: 'sync',
      shareId,
      requestId: result.requestId,
      preview: result.preview,
    };
    render();
    byId('share-confirm-view').scrollIntoView({ block: 'start' });
  } catch (error) {
    handleFailure(error, 'share_error_sync_preview');
  }
}

async function confirmPreview() {
  if (!pendingPreview) return;
  const button = byId('share-confirm-action');
  const operation = pendingPreview;
  try {
    await withBusy(button, async () => {
      await api(`/api/share/requests/${encodeURIComponent(operation.requestId)}/confirm`, {
        method: 'POST',
        body: {},
      });
      if (operation.mode === 'create') {
        await api('/api/share/create', {
          method: 'POST',
          body: { requestId: operation.requestId },
        });
      } else {
        await api('/api/share/sync', {
          method: 'POST',
          body: {
            shareId: operation.shareId,
            requestId: operation.requestId,
          },
        });
      }
      pendingPreview = null;
      await refreshOverview();
      showNotice(
        operation.mode === 'sync' && operation.preview.result === 'revoke'
          ? t('share_notice_revoked')
          : operation.mode === 'sync'
            ? t('share_notice_synced')
            : t('share_notice_created'),
      );
      if (operation.mode === 'create') {
        requestAnimationFrame(() => {
          byId('share-links-view')?.scrollIntoView({ block: 'start' });
        });
      }
    });
  } catch (error) {
    handleFailure(error, 'share_error_confirm');
  }
}

async function mountShareDialogs() {
  if (byId('share-dialog')) return;
  const response = await fetch('/share-dashboard.html', { cache: 'no-store' });
  if (!response.ok) throw new Error('Share dialog markup is unavailable.');
  const markup = await response.text();
  document.body.insertAdjacentHTML('beforeend', markup);
}

async function initShareDashboard() {
  const openButton = byId('share-open');
  if (!openButton) return;
  await mountShareDialogs();
  if (openButton.dataset.shareReady === '1') return;
  const dialog = byId('share-dialog');
  const actionDialog = byId('share-action-dialog');
  if (!dialog || !actionDialog) return;
  openButton.dataset.shareReady = '1';
  lang = window.__ganttDashboard?.getLanguage?.()
    || (document.documentElement.lang.startsWith('zh') ? 'zh' : 'en');
  openButton.hidden = false;
  renderStaticText();

  openButton.addEventListener('click', () => {
    void openShareDialog({ syncBrowserSession: true });
  });
  for (const id of ['share-portal-link', 'share-portal-link-connected']) {
    byId(id)?.addEventListener('click', openQuotaPortal);
  }
  window.addEventListener('message', handleBrowserSessionMessage);
  byId('share-close')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    pendingPreview = null;
    closeBrowserSessionSync(false);
    resetEmailLogin();
    clearMessages();
    render();
  });

  byId('share-login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    await requestEmailLoginCode();
  });
  byId('share-login-code-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    await verifyEmailLoginCode();
  });
  byId('share-login-email')?.addEventListener('input', renderEmailLoginState);

  byId('share-connect-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessages();
    const input = byId('share-connect-code');
    const code = input.value.trim();
    if (!code) return;
    try {
      await withBusy(byId('share-connect-submit'), async () => {
        await api('/api/share/connect', { method: 'POST', body: { code } });
        input.value = '';
        forceConnect = false;
        await refreshOverview();
      });
    } catch (error) {
      handleFailure(error, 'share_error_connect');
    }
  });

  byId('share-disconnect')?.addEventListener('click', () => {
    openActionDialog({
      title: t('share_disconnect'),
      body: t('share_connected_help'),
      confirmLabel: t('share_disconnect'),
      onConfirm: async () => {
        await api('/api/share/disconnect', { method: 'POST', body: {} });
        forceConnect = false;
        resetEmailLogin();
        await refreshOverview();
        showNotice(t('share_notice_disconnected'));
      },
    });
  });
  byId('share-review-create')?.addEventListener('click', previewCreate);
  for (const button of document.querySelectorAll('[data-share-preset]')) {
    button.addEventListener('click', () => {
      preset = button.dataset.sharePreset === 'minimal' ? 'minimal' : 'standard';
      renderCreateForm();
    });
  }
  for (const button of document.querySelectorAll('[data-share-expiry]')) {
    button.addEventListener('click', () => {
      const value = Number(button.dataset.shareExpiry);
      if ([7, 14, 30].includes(value)) expiryDays = value;
      renderCreateForm();
    });
  }
  byId('share-password-toggle')?.addEventListener('change', (event) => {
    passwordProtected = Boolean(event.target.checked);
    renderCreateForm();
  });
  byId('share-bridge-enabled')?.addEventListener('change', (event) => {
    void updateBridgeEnabled(event.target.checked, event.target);
  });
  byId('share-bridge-pair')?.addEventListener('click', (event) => {
    void pairQuotaBridge(event.currentTarget);
  });
  byId('share-bridge-disconnect')?.addEventListener('click', (event) => {
    void disconnectQuotaBridge(event.currentTarget);
  });
  byId('share-confirm-back')?.addEventListener('click', () => {
    pendingPreview = null;
    clearMessages();
    render();
  });
  byId('share-confirm-action')?.addEventListener('click', confirmPreview);

  byId('share-action-cancel')?.addEventListener('click', closeActionDialog);
  actionDialog?.addEventListener('close', () => {
    actionHandler = null;
  });
  byId('share-action-confirm')?.addEventListener('click', async () => {
    if (!actionHandler) return;
    const handler = actionHandler;
    const error = byId('share-action-error');
    error.hidden = true;
    error.textContent = '';
    const button = byId('share-action-confirm');
    const previous = button.textContent;
    button.disabled = true;
    button.textContent = t('share_working');
    try {
      await handler();
      button.disabled = false;
      button.textContent = previous;
      closeActionDialog();
    } catch (failure) {
      button.disabled = false;
      button.textContent = previous;
      if (['relaySession', 'invalid_session', 'authentication_required'].includes(failure?.code)) {
        closeActionDialog();
        handleFailure(failure, 'share_error_action');
      } else {
        error.textContent = shareErrorMessage(failure, 'share_error_action');
        error.hidden = false;
      }
    }
  });

  window.addEventListener('gantt:language', (event) => {
    lang = event.detail?.lang === 'zh' ? 'zh' : 'en';
    renderStaticText();
    render();
  });
  window.addEventListener('hashchange', () => {
    void consumeIncomingLocalConnect();
  });
  await consumeIncomingLocalConnect();
}

export { initShareDashboard };
