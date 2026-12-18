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
  try { body = await response.json(); } catch { /* empty */ }
  return { response, body };
}

function setError(id, message) {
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

function showAuth() {
  byId('auth-view').hidden = false;
  byId('billing-view').hidden = true;
  byId('account-pill').hidden = true;
}

function showBilling(accountState) {
  state.account = accountState;
  byId('auth-view').hidden = true;
  byId('billing-view').hidden = false;
  byId('account-pill').hidden = false;
  byId('account-email').textContent = accountState.account.email;

  const entitlement = accountState.entitlement;
  byId('subscription-status').textContent = entitlement.active ? '生效中' : '未订阅';
  byId('subscription-expiry').textContent = entitlement.activeUntil
    ? new Date(entitlement.activeUntil).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';
  byId('active-links').textContent = String(entitlement.activeLinks ?? 0);
  byId('creation-credits').textContent = String(entitlement.newLinkCredits ?? 0);
  byId('quota-note').textContent = entitlement.active
    ? '已有链接同步、续期、撤销和改密码不消耗新建额度。'
    : '选择套餐并完成支付后，即可在本地看板发布托管实时链接。';
}

function selectPlan(plan) {
  state.plan = plan;
  for (const button of document.querySelectorAll('.plan-card')) {
    const selected = button.dataset.plan === plan;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-checked', String(selected));
  }
}

async function loadAccount() {
  const { response, body } = await api('/api/billing/account');
  if (response.ok) {
    showBilling(body);
  } else {
    showAuth();
  }
}

byId('email-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('auth-error', '');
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
    const expires = new Date(body.expiresAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    byId('code-hint').textContent = `验证码已发送至 ${body.email}，有效期至 ${expires}。`;
  } catch (error) {
    setError('auth-error', error.message);
  } finally {
    setBusy(button, false);
  }
});

byId('code-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('auth-error', '');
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
    showBilling(body);
  } catch (error) {
    setError('auth-error', error.message);
  } finally {
    setBusy(button, false);
  }
});

for (const button of document.querySelectorAll('.plan-card')) {
  button.addEventListener('click', () => selectPlan(button.dataset.plan));
}

async function createCheckout(provider, button) {
  setError('payment-message', '');
  if (!byId('terms-accepted').checked) {
    setError('payment-message', '请先确认订阅权益、额度和退款规则。');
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
      throw new Error(body?.message === 'Selected payment provider is unavailable.'
        ? '该支付方式暂不可用，请选择另一种支付方式。'
        : body?.message || '订单创建失败，请稍后重试。');
    }
    const checkout = body.checkout ?? {};
    byId('checkout-order').textContent = `订单号 ${body.order.orderId} · ¥${(body.order.amountFen / 100).toFixed(2)}`;
    byId('checkout-title').textContent = provider === 'alipay' ? '支付宝订单已创建' : '微信支付订单已创建';
    const link = byId('checkout-link');
    const qr = byId('qr-payload');
    if (checkout.checkoutUrl) {
      link.href = checkout.checkoutUrl;
      link.textContent = '前往支付宝付款';
      link.hidden = false;
      qr.hidden = true;
    } else if (checkout.qrPayload) {
      link.href = checkout.qrPayload;
      link.textContent = '在微信中打开';
      link.hidden = false;
      qr.textContent = checkout.qrPayload;
      qr.hidden = false;
    } else {
      throw new Error('支付渠道未返回可用的结账信息。');
    }
    byId('checkout-result').hidden = false;
  } catch (error) {
    setError('payment-message', error.message);
  } finally {
    setBusy(button, false);
  }
}

byId('pay-alipay').addEventListener('click', (event) => createCheckout('alipay', event.currentTarget));
byId('pay-wechat').addEventListener('click', (event) => createCheckout('wechat', event.currentTarget));

loadAccount().catch(() => showAuth());
