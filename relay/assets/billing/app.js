import { createAccountMenu } from '/shared/account.js';

const sessionSyncParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));

function loopbackOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:') return null;
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function setSessionSyncStatus(message, state = '') {
  const status = document.querySelector('#session-sync-status');
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

function renderSessionSyncShell() {
  const main = document.createElement('main');
  main.className = 'session-sync-shell';
  const card = document.createElement('section');
  card.className = 'session-sync-card';
  const brand = document.createElement('strong');
  brand.className = 'session-sync-brand';
  brand.textContent = 'Gantt Dashboard';
  const status = document.createElement('p');
  status.id = 'session-sync-status';
  status.setAttribute('role', 'status');
  status.textContent = '正在同步浏览器登录状态…';
  card.append(brand, status);
  main.append(card);
  document.body.replaceChildren(main);
}

async function runBrowserSessionSync(params) {
  renderSessionSyncShell();
  const localOrigin = loopbackOrigin(params.get('origin'));
  const nonce = String(params.get('nonce') ?? '').trim();
  const notify = (payload) => {
    if (window.opener && localOrigin && nonce) {
      window.opener.postMessage({
        type: 'gantt-dashboard:browser-session',
        nonce,
        ...payload,
      }, localOrigin);
      setTimeout(() => window.close(), 80);
    }
  };
  if (!window.opener || !localOrigin || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) {
    setSessionSyncStatus('请从本机 Gantt Dashboard 打开此同步窗口。', 'error');
    return;
  }
  try {
    const accountResponse = await fetch('/api/billing/account', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (accountResponse.status === 401) {
      notify({ status: 'signed_out' });
      return;
    }
    if (!accountResponse.ok) throw new Error('无法读取浏览器登录状态。');
    const codeResponse = await fetch('/api/billing/connect-code', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    if (codeResponse.status === 401) {
      notify({ status: 'signed_out' });
      return;
    }
    const body = await codeResponse.json();
    if (!codeResponse.ok || !body?.code) throw new Error('无法生成本机同步连接码。');
    notify({ status: 'connected', code: body.code });
  } catch {
    setSessionSyncStatus('浏览器登录同步失败，请返回本机使用邮箱验证码登录。', 'error');
    notify({ status: 'error' });
  }
}

if (sessionSyncParams.get('gd-session-sync') === '1') {
  void runBrowserSessionSync(sessionSyncParams);
} else {
const TERMS_VERSION = 'v1';
const LOCAL_BOARDS_STORAGE_KEY = 'gdt-local-billing-board-names-v1';
const LOCAL_BOARD_MESSAGE_TYPES = Object.freeze({
  request: 'gantt-dashboard:local-board-request',
  manifest: 'gantt-dashboard:local-board-manifest',
});

const state = {
  account: null,
  plan: 'monthly',
  email: '',
  localBoards: [],
  localBoardsOrigin: '',
  localBoardsReceived: false,
  localBoardsPending: false,
  localBoardsRequested: false,
};

const byId = (id) => document.getElementById(id);
let localBoardRequestId = null;
let localBoardRequestTimer = null;
const billingOpener = window.opener;
const accountMenu = createAccountMenu(byId('account-pill'), {
  onLogout: () => resetSignedOutView(),
  onAccountUpdated: (next) => {
    if (next) applyAccount(next, { syncMenu: false });
    else clearAccount({ syncMenu: false });
  },
});

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  });
  let body = null;
  try { body = await response.json(); } catch { /* empty response */ }
  return { response, body };
}

function setMessage(id, message) {
  const element = byId(id);
  if (!element) return;
  element.textContent = message ?? '';
  element.hidden = !message;
}

function setBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
}

function normalizeBoardNames(value) {
  if (!Array.isArray(value) || value.length > 5) return null;
  const names = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const name = item.trim();
    if (
      !name
      || name.length > 200
      || /[\u0000-\u001f\u007f]/.test(name)
    ) {
      return null;
    }
    if (!seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }
  return names;
}

function persistLocalBoardHandshake() {
  try {
    if (!state.localBoardsReceived) {
      sessionStorage.removeItem(LOCAL_BOARDS_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(LOCAL_BOARDS_STORAGE_KEY, JSON.stringify({
      origin: state.localBoardsOrigin,
      boards: state.localBoards,
    }));
  } catch {
    // Tab-scoped storage is optional; the in-memory handshake still works.
  }
}

function restoreLocalBoardHandshake() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(LOCAL_BOARDS_STORAGE_KEY) || 'null');
    const origin = loopbackOrigin(parsed?.origin);
    const boards = normalizeBoardNames(parsed?.boards);
    if (!origin || !boards) return;
    state.localBoardsOrigin = origin;
    state.localBoards = boards;
    state.localBoardsReceived = true;
  } catch {
    // Ignore malformed or unavailable tab-scoped storage.
  }
}

function ensureLocalBoardsLoaded() {
  if (state.localBoardsPending) {
    renderLocalBoards();
    return;
  }
  if (!state.localBoardsRequested && billingOpener && !billingOpener.closed) {
    requestLocalBoardNames();
    return;
  }
  if (state.localBoardsReceived) {
    renderLocalBoards();
    return;
  }
  if (state.localBoardsRequested) {
    renderLocalBoards();
    return;
  }
  restoreLocalBoardHandshake();
  if (state.localBoardsReceived) {
    renderLocalBoards();
    return;
  }
  requestLocalBoardNames();
}

function clearLocalBoardHandshake() {
  clearTimeout(localBoardRequestTimer);
  localBoardRequestId = null;
  state.localBoards = [];
  state.localBoardsOrigin = '';
  state.localBoardsReceived = false;
  state.localBoardsPending = false;
  state.localBoardsRequested = false;
  persistLocalBoardHandshake();
}

function setPaymentEnabled(enabled) {
  const alipayAvailable = Array.isArray(state.account?.paymentProviders)
    && state.account.paymentProviders.includes('alipay');
  const ready = enabled && alipayAvailable;
  byId('terms-accepted').disabled = !ready;
  byId('pay-alipay').disabled = !ready;
  byId('payment-lock').textContent = enabled
    ? '支付宝电脑网站支付正在接入，暂不能创建订单。'
    : '完成邮箱验证后即可创建支付订单。';
  byId('payment-lock').hidden = ready;
}

function updateSteps() {
  const verified = Boolean(state.account);
  const entitlement = state.account?.entitlement ?? {};
  const active = Boolean(entitlement.active);
  const hasCredits = active && Number(entitlement.newLinkCredits) > 0;
  const received = state.localBoardsReceived;
  const states = {
    'step-email': verified ? 'done' : 'active',
    'step-local': !verified ? 'pending' : (received ? 'done' : 'active'),
    'step-plan': !verified || !received ? 'pending' : (active ? 'done' : 'active'),
    'step-link': !verified || !received ? 'pending' : (hasCredits ? 'active' : 'pending'),
  };
  for (const [id, nextState] of Object.entries(states)) {
    const element = byId(id);
    if (element) element.dataset.state = nextState;
  }
}

function renderLocalBoards() {
  const section = byId('local-boards-section');
  if (!section) return;
  if (!state.account) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const entitlement = state.account.entitlement ?? {};
  const credits = Math.max(0, Number(entitlement.newLinkCredits) || 0);
  const canCreateDirectly = Boolean(entitlement.active) && credits > 0;
  const received = state.localBoardsReceived;
  const pending = !received && state.localBoardsPending;
  byId('local-boards-pending').hidden = !pending;
  byId('local-boards-empty').hidden = received || pending;
  const summary = byId('local-boards-summary');
  const creditNote = byId('local-boards-credit-note');
  const list = byId('local-boards-list');
  list.replaceChildren();
  list.dataset.count = String(state.localBoards.length);
  creditNote.hidden = false;
  creditNote.dataset.state = canCreateDirectly ? 'ready' : 'empty';
  creditNote.textContent = canCreateDirectly
    ? `当前有 ${credits} 次新建额度，可直接回到本机看板确认并创建分享链接。`
    : '当前没有可用新建额度。请先在下方选择套餐充值，再使用“直接创建分享链接”。';

  if (received) {
    byId('local-privacy-copy').textContent = state.localBoards.length
      ? `已安全接收 ${state.localBoards.length} 个看板名称，另保存本机页面地址用于回连。除此之外未读取进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码；这些信息仅保存在当前浏览器标签页，不上传云端，也不写入账单服务。`
      : '已确认本机看板没有可分享名称。本页未读取进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码。';
    summary.hidden = false;
    summary.textContent = state.localBoards.length
      ? `当前只加载了 ${state.localBoards.length} 个看板名称（最多 5 个）`
      : '当前没有可连接的看板名称';
    for (const name of state.localBoards) {
      const card = document.createElement('article');
      card.className = 'local-board-card';
      const title = document.createElement('strong');
      title.textContent = name;
      const actions = document.createElement('div');
      actions.className = 'local-board-actions';
      const direct = document.createElement('button');
      direct.type = 'button';
      direct.className = 'button dark';
      direct.textContent = '直接创建分享链接';
      direct.disabled = !canCreateDirectly;
      direct.setAttribute('aria-describedby', 'local-boards-credit-note');
      if (!canCreateDirectly) {
        direct.title = '当前没有可用新建额度，请先选择下方套餐。';
      }
      direct.addEventListener('click', () => openLocalBoardForCreate(name));
      const codeButton = document.createElement('button');
      codeButton.type = 'button';
      codeButton.className = 'button subtle';
      codeButton.textContent = '用一次性连接码创建分享链接';
      codeButton.addEventListener('click', () => connectLocalBoard(name, codeButton));
      actions.append(direct, codeButton);
      card.append(title, actions);
      list.append(card);
    }
  } else {
    byId('local-privacy-copy').textContent = '项目数据只收录看板名称，最多 5 个；另保存本机页面地址用于一键回连。不会读取或接收进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码；这些信息仅保存在当前浏览器标签页，不上传云端，也不写入账单服务。';
    summary.hidden = true;
    summary.textContent = '';
  }
  updateSteps();
}

function requestLocalBoardNames() {
  state.localBoardsRequested = true;
  if (!billingOpener || billingOpener.closed) {
    state.localBoardsPending = false;
    renderLocalBoards();
    return;
  }
  const requestId = globalThis.crypto?.randomUUID?.()
    ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  localBoardRequestId = requestId;
  state.localBoardsPending = true;
  const targetOrigin = loopbackOrigin(document.referrer) || '*';
  try {
    billingOpener.postMessage({
      type: LOCAL_BOARD_MESSAGE_TYPES.request,
      requestId,
    }, targetOrigin);
  } catch {
    state.localBoardsPending = false;
    renderLocalBoards();
    return;
  }
  clearTimeout(localBoardRequestTimer);
  localBoardRequestTimer = setTimeout(() => {
    if (localBoardRequestId !== requestId || state.localBoardsReceived) return;
    state.localBoardsPending = false;
    renderLocalBoards();
  }, 1800);
  renderLocalBoards();
}

function openLoopbackWindow() {
  setMessage('local-boards-message', '');
  byId('local-boards-message').removeAttribute('data-state');
  const target = window.open('about:blank', '_blank');
  if (!target) {
    setMessage('local-boards-message', '浏览器拦截了新标签页。请允许弹窗后重试。');
    byId('local-boards-message').dataset.state = 'error';
    return null;
  }
  return target;
}

function returnToLocalBoard(target, boardName, fragment, successMessage) {
  const targetUrl = new URL(state.localBoardsOrigin);
  targetUrl.hash = new URLSearchParams({ ...fragment, board: boardName }).toString();
  target.opener = null;
  target.location.replace(targetUrl.href);
  byId('local-boards-message').hidden = false;
  byId('local-boards-message').dataset.state = 'success';
  byId('local-boards-message').textContent = successMessage;
}

function openLocalBoardForCreate(boardName) {
  const target = openLoopbackWindow();
  if (!target) return;
  returnToLocalBoard(
    target,
    boardName,
    { 'gd-share': '1' },
    `已打开本机看板“${boardName}”，请确认披露后创建分享链接。`,
  );
}

async function connectLocalBoard(boardName, button) {
  const target = openLoopbackWindow();
  if (!target) return;
  setBusy(button, true);
  try {
    const { response, body } = await api('/api/billing/connect-code', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    if (!response.ok || !body?.code) {
      throw new Error('无法生成本地连接码，请稍后重试。');
    }
    returnToLocalBoard(
      target,
      boardName,
      { 'gd-connect': body.code },
      `已打开本机看板，正在登录并定位“${boardName}”。`,
    );
  } catch (error) {
    try { target.close(); } catch { /* blank tab already closed */ }
    setMessage('local-boards-message', error.message || '连接失败，请稍后重试。');
    byId('local-boards-message').dataset.state = 'error';
  } finally {
    setBusy(button, false);
  }
}

window.addEventListener('message', (event) => {
  if (!billingOpener || event.source !== billingOpener) return;
  const origin = loopbackOrigin(event.origin);
  if (!origin) return;
  const payload = event.data;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  if (Object.keys(payload).some((key) => !['type', 'requestId', 'boards'].includes(key))) {
    return;
  }
  if (
    payload.type !== LOCAL_BOARD_MESSAGE_TYPES.manifest
    || payload.requestId !== localBoardRequestId
  ) {
    return;
  }
  const boards = normalizeBoardNames(payload.boards);
  if (!boards) return;
  clearTimeout(localBoardRequestTimer);
  localBoardRequestId = null;
  state.localBoardsOrigin = origin;
  state.localBoards = boards;
  state.localBoardsReceived = true;
  state.localBoardsPending = false;
  persistLocalBoardHandshake();
  renderLocalBoards();
});

function renderSelectedPlan() {
  const button = byId(`plan-${state.plan}`);
  if (!button) return;
  const name = button.querySelector('.plan-name')?.textContent ?? '';
  const detail = button.querySelector('.plan-detail')?.textContent ?? '';
  const price = button.querySelector('.plan-price b')?.textContent ?? '';
  const summary = byId('selected-plan-summary');
  if (!summary) return;
  summary.replaceChildren();
  const label = document.createElement('span');
  label.textContent = '当前选择';
  const value = document.createElement('strong');
  value.textContent = `${name} · ${price} · ${detail}`;
  summary.append(label, value);
}

function selectPlan(plan, { userInitiated = false } = {}) {
  let normalized = ['monthly', 'annual', 'single'].includes(plan) ? plan : 'monthly';
  if (normalized === 'single' && byId('plan-single')?.disabled) normalized = 'monthly';
  state.plan = normalized;
  for (const button of document.querySelectorAll('.plan-option')) {
    const selected = button.dataset.plan === state.plan;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-checked', String(selected));
  }
  renderSelectedPlan();
  updateSteps();
  if (!userInitiated) return;
  if (state.account) {
    byId('payment-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    byId('terms-accepted').focus({ preventScroll: true });
  } else {
    byId('account-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => byId('email').focus({ preventScroll: true }), 180);
  }
}

function syncPlanAvailability() {
  const single = byId('plan-single');
  if (!single) return;
  const entitlement = state.account?.entitlement;
  single.disabled = false;
  const duration = single.querySelector('.plan-price small')?.textContent?.trim();
  single.querySelector('.plan-cta').textContent = entitlement?.experience?.active
    ? (duration ? `再买 ${duration}` : '再买体验包')
    : '选择体验包';
}

function applyAccount(accountState, { syncMenu = true } = {}) {
  state.account = accountState;
  if (syncMenu) accountMenu.update(accountState);
  byId('account-section').hidden = true;
  byId('auth-form-area').hidden = true;
  byId('local-boards-section').hidden = false;
  byId('plans-section').hidden = false;
  byId('payment-section').hidden = false;
  setPaymentEnabled(true);
  syncPlanAvailability();
  renderSelectedPlan();
  updateSteps();
  ensureLocalBoardsLoaded();
}

function clearAccount({ syncMenu = true } = {}) {
  state.account = null;
  state.email = '';
  if (syncMenu) accountMenu.clear();
  clearLocalBoardHandshake();
  byId('account-section').hidden = false;
  byId('auth-form-area').hidden = false;
  byId('code-form').hidden = true;
  byId('email').value = '';
  byId('code').value = '';
  byId('code-hint').textContent = '';
  setMessage('auth-error', '');
  byId('local-boards-section').hidden = true;
  byId('plans-section').hidden = true;
  byId('payment-section').hidden = true;
  const single = byId('plan-single');
  if (single) {
    single.disabled = false;
    single.querySelector('.plan-cta').textContent = '选择体验包';
  }
  setPaymentEnabled(false);
  updateSteps();
  renderLocalBoards();
}

function resetSignedOutView() {
  const notice = byId('payment-return-notice');
  notice.hidden = true;
  notice.textContent = '';
  clearLocalBoardHandshake();
  clearAccount({ syncMenu: false });
}

function showPaymentReturnNotice(active) {
  const notice = byId('payment-return-notice');
  notice.hidden = false;
  notice.dataset.state = active ? 'success' : 'pending';
  notice.textContent = active
    ? '支付成功，所选权益已生效。'
    : '支付已返回，权益正在确认。若当前状态尚未更新，请稍后刷新页面。';
}

async function loadAccount() {
  const { response, body } = await api('/api/billing/account');
  if (response.ok) {
    applyAccount(body);
    return true;
  }
  clearAccount();
  return false;
}

byId('email-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setMessage('auth-error', '');
  const button = event.submitter;
  const email = byId('email').value.trim().toLowerCase();
  if (!email) return;
  setBusy(button, true);
  try {
    const { response, body } = await api('/api/billing/email/request', {
      method: 'POST',
      body: JSON.stringify({ email, purpose: 'checkout' }),
    });
    if (!response.ok) throw new Error(body?.message || '验证码发送失败，请稍后重试。');
    state.email = body.email;
    byId('code-form').hidden = false;
    byId('code').focus();
    const expires = new Date(body.expiresAt).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
    });
    byId('code-hint').textContent = `验证码已发送至 ${body.email}，有效期至 ${expires}。`;
  } catch (error) {
    setMessage('auth-error', error.message);
  } finally {
    setBusy(button, false);
  }
});

byId('code-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setMessage('auth-error', '');
  const button = event.submitter;
  setBusy(button, true);
  try {
    const { response, body } = await api('/api/billing/email/verify', {
      method: 'POST',
      body: JSON.stringify({
        email: state.email || byId('email').value.trim().toLowerCase(),
        code: byId('code').value.trim(),
        purpose: 'checkout',
      }),
    });
    if (!response.ok) throw new Error(body?.message || '验证码无效或已过期。');
    applyAccount(body);
    requestAnimationFrame(() => {
      byId('local-boards-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  } catch (error) {
    setMessage('auth-error', error.message);
  } finally {
    setBusy(button, false);
  }
});

for (const button of document.querySelectorAll('.plan-option')) {
  button.addEventListener('click', () => selectPlan(button.dataset.plan, { userInitiated: true }));
}

async function createCheckout(provider, button) {
  setMessage('payment-message', '');
  if (!byId('terms-accepted').checked) {
    setMessage('payment-message', '请先确认本次购买的权益、额度和退款规则。');
    byId('terms-accepted').focus();
    return;
  }
  setBusy(button, true);
  byId('checkout-result').hidden = true;
  try {
    const { response, body } = await api('/api/billing/orders', {
      method: 'POST',
      body: JSON.stringify({
        plan: state.plan,
        provider,
        termsVersion: TERMS_VERSION,
        acceptedTerms: true,
      }),
    });
    if (!response.ok) {
      const message = body?.message === 'Selected payment provider is unavailable.'
        ? '支付宝电脑网站支付暂不可用，请稍后重试。'
        : body?.message || '订单创建失败，请稍后重试。';
      throw new Error(message);
    }
    const checkout = body.checkout ?? {};
    if (!checkout.checkoutUrl) {
      throw new Error('支付渠道未返回可用的结账信息。');
    }
    byId('checkout-order').textContent = `订单 ${body.order.orderId} · ¥${(body.order.amountFen / 100).toFixed(2)}`;
    byId('checkout-title').textContent = '支付宝订单已创建，正在前往付款页';
    const link = byId('checkout-link');
    link.href = checkout.checkoutUrl;
    link.textContent = '继续前往支付宝';
    byId('checkout-result').hidden = false;
    window.location.assign(checkout.checkoutUrl);
  } catch (error) {
    setMessage('payment-message', error.message);
    setBusy(button, false);
  }
}

byId('pay-alipay').addEventListener('click', (event) => createCheckout('alipay', event.currentTarget));

const params = new URLSearchParams(window.location.search);
const requestedPlan = params.get('plan');
const requestedPlanIsValid = ['monthly', 'annual', 'single'].includes(requestedPlan);
selectPlan(requestedPlanIsValid ? requestedPlan : 'monthly');
if (requestedPlanIsValid) {
  updateSteps();
}
setPaymentEnabled(false);

(async () => {
  const verified = await loadAccount().catch(() => {
    clearAccount();
    return false;
  });
  if (!verified) {
    byId('email').focus({ preventScroll: true });
  }
  if (requestedPlanIsValid) {
    if (verified) {
      byId('payment-section').scrollIntoView({ block: 'start' });
    } else {
      byId('account-section').scrollIntoView({ block: 'start' });
      byId('email').focus({ preventScroll: true });
    }
  }
  if (params.get('payment') === 'return') {
    const active = Boolean(state.account?.entitlement?.active);
    showPaymentReturnNotice(active);
    if (active) {
      byId('local-boards-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (!active) {
      setTimeout(async () => {
        const refreshed = await loadAccount().catch(() => false);
        if (refreshed && state.account?.entitlement?.active) {
          showPaymentReturnNotice(true);
        }
      }, 1500);
    }
  }
})();
}
