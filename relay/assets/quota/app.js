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
    const accountResponse = await fetch('/api/quota/account', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (accountResponse.status === 401) {
      notify({ status: 'signed_out' });
      return;
    }
    if (!accountResponse.ok) throw new Error('无法读取浏览器登录状态。');
    const codeResponse = await fetch('/api/quota/connect-code', {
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
const BRIDGE_STORAGE_KEY = 'gdt-local-quota-bridge-v1';
const BRIDGE_ORIGIN = 'http://127.0.0.1:4277';
const BRIDGE_TIMEOUT_MS = 2500;

const state = {
  account: null,
  plan: 'monthly',
  email: '',
  localBoards: [],
  localBoardsStatus: 'idle',
  localBoardsMessage: '',
  bridgeOrigin: BRIDGE_ORIGIN,
  bridgeToken: null,
};

const byId = (id) => document.getElementById(id);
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

function validBridgeTargets(value) {
  if (!Array.isArray(value) || value.length > 5) return null;
  const targets = [];
  const seenIds = new Set();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    if (Object.keys(item).some((key) => !['id', 'name'].includes(key))) return null;
    const id = String(item.id ?? '').trim();
    const name = String(item.name ?? '').trim();
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(id)
      || !name
      || name.length > 200
      || /[\u0000-\u001f\u007f]/.test(name)
      || seenIds.has(id)
    ) {
      return null;
    }
    seenIds.add(id);
    targets.push({ id, name });
  }
  return targets;
}

function readStoredBridgePairing() {
  try {
    const stored = JSON.parse(localStorage.getItem(BRIDGE_STORAGE_KEY) || 'null');
    const origin = loopbackOrigin(stored?.origin);
    const token = String(stored?.token ?? '');
    if (!origin || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    return { origin, token };
  } catch {
    return null;
  }
}

function storeBridgePairing(origin, token) {
  try {
    localStorage.setItem(BRIDGE_STORAGE_KEY, JSON.stringify({ origin, token }));
  } catch {
    // Storage can be unavailable in private browsing; pairing remains memory-only.
  }
  state.bridgeOrigin = origin;
  state.bridgeToken = token;
}

function clearStoredBridgePairing() {
  try {
    localStorage.removeItem(BRIDGE_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
  state.bridgeToken = null;
  state.bridgeOrigin = BRIDGE_ORIGIN;
  state.localBoards = [];
  state.localBoardsStatus = 'unpaired';
}

function restoreStoredBridgePairing() {
  const stored = readStoredBridgePairing();
  if (!stored) return false;
  state.bridgeOrigin = stored.origin;
  state.bridgeToken = stored.token;
  return true;
}

async function pairBridgeFromFragment() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = String(params.get('gd-bridge-pair') ?? '').trim();
  if (!code) return false;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(code)) {
    state.localBoardsStatus = 'unpaired';
    state.localBoardsMessage = '配对码无效，请回到本机分享面板重新连接。';
    return false;
  }
  try {
    const response = await fetch(`${BRIDGE_ORIGIN}/api/quota/bridge/pair`, {
      method: 'POST',
      mode: 'cors',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const body = await response.json().catch(() => null);
    const token = String(body?.token ?? '');
    const origin = loopbackOrigin(body?.bridgeOrigin) ?? BRIDGE_ORIGIN;
    if (!response.ok || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new Error(body?.error || 'Pairing failed.');
    }
    storeBridgePairing(origin, token);
    state.localBoardsStatus = 'idle';
    state.localBoardsMessage = '';
    return true;
  } catch {
    clearStoredBridgePairing();
    state.localBoardsMessage = '无法连接本机分享桥接。请确认本机 Gantt Dashboard 已启动并重试。';
    return false;
  }
}

async function loadLocalBridgeTargets() {
  if (!state.bridgeToken && !restoreStoredBridgePairing()) {
    state.localBoards = [];
    state.localBoardsStatus = 'unpaired';
    renderLocalBoards();
    return;
  }
  state.localBoardsStatus = 'loading';
  state.localBoardsMessage = '';
  renderLocalBoards();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);
  try {
    const response = await fetch(`${state.bridgeOrigin}/api/quota/bridge/targets`, {
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'x-gd-bridge-token': state.bridgeToken },
    });
    const body = await response.json().catch(() => null);
    if (response.status === 401 || response.status === 403) {
      clearStoredBridgePairing();
      state.localBoardsMessage = '本机配对已失效，请在本机分享面板重新连接订阅额度页。';
      return;
    }
    if (!response.ok) throw new Error(body?.error || 'Bridge unavailable.');
    const targets = validBridgeTargets(body?.targets);
    if (!targets) throw new Error('Bridge returned invalid targets.');
    state.localBoards = targets;
    state.localBoardsStatus = targets.length ? 'ready' : 'empty';
  } catch {
    state.localBoards = [];
    state.localBoardsStatus = 'offline';
    state.localBoardsMessage = '本机桥接暂不可用。请确认 Gantt Dashboard 已启动，然后重试。';
  } finally {
    clearTimeout(timer);
    renderLocalBoards();
  }
}

function ensureLocalBoardsLoaded() {
  if (state.localBoardsStatus === 'loading') return;
  void loadLocalBridgeTargets();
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
  const received = ['ready', 'empty'].includes(state.localBoardsStatus);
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
  const status = state.localBoardsStatus;
  const pending = status === 'loading' || status === 'idle';
  const loaded = status === 'ready' || status === 'empty';
  byId('local-boards-pending').hidden = !pending;
  byId('local-boards-empty').hidden = loaded || pending;
  const summary = byId('local-boards-summary');
  const creditNote = byId('local-boards-credit-note');
  const list = byId('local-boards-list');
  const retry = byId('local-boards-retry');
  const empty = byId('local-boards-empty');
  list.replaceChildren();
  list.dataset.count = String(state.localBoards.length);
  creditNote.hidden = false;
  creditNote.dataset.state = canCreateDirectly ? 'ready' : 'empty';
  creditNote.textContent = canCreateDirectly
    ? `当前有 ${credits} 次新建额度，可直接回到本机看板确认并创建分享链接。`
    : '当前没有可用新建额度。请先在下方选择套餐充值，再使用“直接创建分享链接”。';

  if (status === 'unpaired') {
    empty.querySelector('strong').textContent = '尚未连接本机 Gantt Dashboard';
    empty.querySelector('p').textContent = state.localBoardsMessage
      || '请在本机看板的分享面板中连接订阅额度页，然后返回这里重试。';
  } else if (status === 'offline') {
    empty.querySelector('strong').textContent = '本机桥接暂不可用';
    empty.querySelector('p').textContent = state.localBoardsMessage;
  } else if (status === 'empty') {
    empty.querySelector('strong').textContent = '当前没有可连接的目标看板';
    empty.querySelector('p').textContent = '只收录进行中且已确认的目标；最多显示最近追踪的 5 个。';
  } else {
    empty.querySelector('strong').textContent = '尚未收到本机看板名称';
    empty.querySelector('p').textContent = '请在本机看板的分享面板中连接订阅额度页。';
  }
  if (retry) {
    retry.hidden = pending;
    retry.disabled = pending;
  }

  if (status === 'ready') {
    byId('local-privacy-copy').textContent = state.localBoards.length
      ? `已通过本机桥接接收 ${state.localBoards.length} 个看板名称。除此之外未读取进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码；这些信息不上传云端，也不写入账单服务。`
      : '已确认本机看板没有可分享名称。本页未读取进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码。';
    summary.hidden = false;
    summary.textContent = state.localBoards.length
      ? `当前只加载了 ${state.localBoards.length} 个看板名称（最多 5 个）`
      : '当前没有可连接的看板名称';
    for (const board of state.localBoards) {
      const card = document.createElement('article');
      card.className = 'local-board-card';
      const title = document.createElement('strong');
      title.textContent = board.name;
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
      direct.addEventListener('click', () => openLocalBoard(board, 'share', direct));
      const codeButton = document.createElement('button');
      codeButton.type = 'button';
      codeButton.className = 'button subtle';
      codeButton.textContent = '用一次性连接码创建分享链接';
      codeButton.addEventListener('click', () => openLocalBoard(board, 'connect', codeButton));
      actions.append(direct, codeButton);
      card.append(title, actions);
      list.append(card);
    }
  } else {
    byId('local-privacy-copy').textContent = '项目数据只收录看板名称，最多 5 个。不会读取或接收进度、状态、更新时间、内部编号、文件路径、任务、日志或源代码；这些信息不上传云端，也不写入账单服务。';
    summary.hidden = true;
    summary.textContent = '';
  }
  updateSteps();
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

async function openBridgeTargetUrl(targetId) {
  const response = await fetch(`${state.bridgeOrigin}/api/quota/bridge/open`, {
    method: 'POST',
    mode: 'cors',
    cache: 'no-store',
    headers: {
      'content-type': 'application/json',
      'x-gd-bridge-token': state.bridgeToken,
    },
    body: JSON.stringify({ targetId }),
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401 || response.status === 403) {
    clearStoredBridgePairing();
    renderLocalBoards();
    throw new Error('本机配对已失效，请在本机分享面板重新连接订阅额度页。');
  }
  if (!response.ok || !body?.url) {
    throw new Error(body?.error || '无法打开本机看板，请稍后重试。');
  }
  return body.url;
}

function navigateReservedWindow(target, url) {
  target.opener = null;
  target.location.replace(url);
}

async function openLocalBoard(board, mode, button) {
  const target = openLoopbackWindow();
  if (!target) return;
  setBusy(button, true);
  try {
    let url = await openBridgeTargetUrl(board.id);
    if (mode === 'connect') {
      const { response, body } = await api('/api/quota/connect-code', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!response.ok || !body?.code) {
        throw new Error('无法生成本地连接码，请稍后重试。');
      }
      const targetUrl = new URL(url);
      targetUrl.hash = new URLSearchParams({
        'gd-connect': body.code,
        board: board.name,
      }).toString();
      url = targetUrl.href;
    }
    navigateReservedWindow(target, url);
    byId('local-boards-message').hidden = false;
    byId('local-boards-message').dataset.state = 'success';
    byId('local-boards-message').textContent = mode === 'connect'
      ? `已打开本机看板，正在登录并定位“${board.name}”。`
      : `已打开本机看板“${board.name}”，请确认披露后创建分享链接。`;
  } catch (error) {
    try { target.close(); } catch { /* blank tab already closed */ }
    setMessage('local-boards-message', error.message || '无法打开本机看板，请稍后重试。');
    byId('local-boards-message').dataset.state = 'error';
  } finally {
    setBusy(button, false);
  }
}

function refreshLocalBoardsFromUser() {
  setMessage('local-boards-message', '');
  void loadLocalBridgeTargets();
}

byId('local-boards-retry')?.addEventListener('click', refreshLocalBoardsFromUser);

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
  state.localBoards = [];
  state.localBoardsStatus = 'idle';
  state.localBoardsMessage = '';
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
  state.localBoards = [];
  state.localBoardsStatus = 'idle';
  state.localBoardsMessage = '';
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
  const { response, body } = await api('/api/quota/account');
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
    const { response, body } = await api('/api/quota/email/request', {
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
    const { response, body } = await api('/api/quota/email/verify', {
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
    const { response, body } = await api('/api/quota/orders', {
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
  await pairBridgeFromFragment();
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
