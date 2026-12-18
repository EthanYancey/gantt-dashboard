import qrcode from './vendor/qrcode-generator/qrcode.mjs';

const TERMS_VERSION = 'v1';

const state = {
  account: null,
  plan: 'monthly',
  email: '',
};

const byId = (id) => document.getElementById(id);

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
  byId('terms-accepted').disabled = !enabled;
  byId('pay-alipay').disabled = !enabled;
  byId('pay-wechat').disabled = !enabled;
  byId('payment-lock').hidden = enabled;
}

function applyAccount(accountState) {
  state.account = accountState;
  byId('account-pill').hidden = false;
  byId('account-email').textContent = accountState.account.email;
  byId('verified-email').textContent = accountState.account.email;
  byId('auth-form-area').hidden = true;
  byId('verified-account').hidden = false;
  byId('entitlement-section').hidden = false;
  setPaymentEnabled(true);
  renderEntitlement(accountState.entitlement);
}

function clearAccount() {
  state.account = null;
  byId('account-pill').hidden = true;
  byId('auth-form-area').hidden = false;
  byId('verified-account').hidden = true;
  byId('entitlement-section').hidden = true;
  setPaymentEnabled(false);
}

function renderEntitlement(entitlement) {
  byId('subscription-status').textContent = entitlement.active ? '生效中' : '未订阅';
  byId('subscription-expiry').textContent = entitlement.activeUntil
    ? new Date(entitlement.activeUntil).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    : '—';
  byId('active-links').textContent = String(entitlement.activeLinks ?? 0);
  byId('creation-credits').textContent = String(entitlement.newLinkCredits ?? 0);
  const activeLinks = Math.max(0, Math.min(5, Number(entitlement.activeLinks) || 0));
  byId('active-links-meter').style.width = `${activeLinks / 5 * 100}%`;
}

function renderQr(container, payload) {
  const generator = qrcode(0, 'M');
  generator.addData(payload);
  generator.make();
  container.innerHTML = generator.createSvgTag({
    cellSize: 6,
    margin: 2,
    scalable: true,
    alt: '微信支付二维码',
    title: '微信支付二维码',
  });
  const svg = container.querySelector('svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '微信支付二维码');
}

function selectPlan(plan) {
  state.plan = plan;
  for (const button of document.querySelectorAll('.plan-option')) {
    const selected = button.dataset.plan === plan;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-checked', String(selected));
  }
}

async function loadAccount() {
  const { response, body } = await api('/api/billing/account');
  if (response.ok) applyAccount(body);
  else clearAccount();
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
  } catch (error) {
    setMessage('auth-error', error.message);
  } finally {
    setBusy(button, false);
  }
});

for (const button of document.querySelectorAll('.plan-option')) {
  button.addEventListener('click', () => selectPlan(button.dataset.plan));
}

async function createCheckout(provider, button) {
  setMessage('payment-message', '');
  if (!byId('terms-accepted').checked) {
    setMessage('payment-message', '请先确认订阅权益、额度和退款规则。');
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
        ? '该支付方式暂不可用，请选择另一种支付方式。'
        : body?.message || '订单创建失败，请稍后重试。';
      throw new Error(message);
    }
    const checkout = body.checkout ?? {};
    byId('checkout-order').textContent = `订单 ${body.order.orderId} · ¥${(body.order.amountFen / 100).toFixed(2)}`;
    byId('checkout-title').textContent = provider === 'alipay' ? '支付宝订单已创建' : '微信支付订单已创建';
    const link = byId('checkout-link');
    const qr = byId('qr-payload');
    const qrContainer = byId('checkout-qr');
    if (checkout.checkoutUrl) {
      link.href = checkout.checkoutUrl;
      link.textContent = '前往支付宝付款';
      link.hidden = false;
      qr.hidden = true;
      qrContainer.hidden = true;
      qrContainer.replaceChildren();
    } else if (checkout.qrPayload) {
      link.href = checkout.qrPayload;
      link.textContent = '在微信中打开';
      link.hidden = false;
      renderQr(qrContainer, checkout.qrPayload);
      qrContainer.hidden = false;
      qr.textContent = '';
      qr.hidden = true;
    } else {
      throw new Error('支付渠道未返回可用的结账信息。');
    }
    byId('checkout-result').hidden = false;
  } catch (error) {
    setMessage('payment-message', error.message);
  } finally {
    setBusy(button, false);
  }
}

byId('pay-alipay').addEventListener('click', (event) => createCheckout('alipay', event.currentTarget));
byId('pay-wechat').addEventListener('click', (event) => createCheckout('wechat', event.currentTarget));
byId('logout-button').addEventListener('click', async () => {
  await api('/api/billing/logout', { method: 'POST' });
  byId('code-form').hidden = true;
  clearAccount();
});

setPaymentEnabled(false);
loadAccount().catch(() => clearAccount());
