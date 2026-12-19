import { createAccountMenu } from '/shared/account.js';

const TERMS_VERSION = 'v1';

const state = {
  account: null,
  plan: 'monthly',
  planChosen: false,
  email: '',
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
  const planReady = state.planChosen || verified;
  const states = {
    'step-plan': planReady ? 'done' : 'active',
    'step-email': !planReady ? 'pending' : (verified ? 'done' : 'active'),
    'step-pay': verified && planReady ? 'active' : 'pending',
  };
  for (const [id, nextState] of Object.entries(states)) {
    const element = byId(id);
    if (element) element.dataset.state = nextState;
  }
}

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
  if (userInitiated) state.planChosen = true;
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
  byId('payment-section').hidden = false;
  setPaymentEnabled(true);
  syncPlanAvailability();
  renderSelectedPlan();
  updateSteps();
}

function clearAccount({ syncMenu = true } = {}) {
  state.account = null;
  state.email = '';
  if (syncMenu) accountMenu.clear();
  byId('account-section').hidden = false;
  byId('auth-form-area').hidden = false;
  byId('code-form').hidden = true;
  byId('code').value = '';
  byId('payment-section').hidden = true;
  const single = byId('plan-single');
  if (single) {
    single.disabled = false;
    single.querySelector('.plan-cta').textContent = '选择体验包';
  }
  setPaymentEnabled(false);
  updateSteps();
}

function resetSignedOutView() {
  state.planChosen = false;
  const notice = byId('payment-return-notice');
  notice.hidden = true;
  notice.textContent = '';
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
    byId('payment-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  state.planChosen = true;
  updateSteps();
}
setPaymentEnabled(false);

(async () => {
  const verified = await loadAccount().catch(() => {
    clearAccount();
    return false;
  });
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
