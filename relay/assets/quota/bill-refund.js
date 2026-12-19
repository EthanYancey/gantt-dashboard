import { createAccountMenu } from '/shared/account.js';

const byId = (id) => document.getElementById(id);

const REASON_COPY = {
  refund_window_ended: '已超过支付后 7 天的退款申请期限。',
  credits_used: '支付后已经使用过新建额度，不再支持自助退款。',
  active_links: '当前仍有活跃分享链接，不再支持自助退款。',
  refund_limit_reached: '同一购买邮箱在最近 30 天内已经成功退款一次。',
  refund_already_pending: '该购买邮箱已有一笔退款申请正在处理中。',
  refund_pending: '退款申请已提交，正在等待系统处理。',
  manual_review: '退款申请等待时间已超过 7 天，已转人工处理。',
  already_refunded: '该订单已经退款完成。',
  refund_not_available: '当前订单不支持自助退款。',
};

const orderMatch = /^\/quota\/bills\/(ord_[A-Za-z0-9_-]+)\/refund\/?$/u.exec(
  window.location.pathname,
);
const orderId = orderMatch?.[1] ?? '';

function money(amountFen) {
  return `¥${(Number(amountFen) / 100).toFixed(2)}`;
}

function dateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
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

function setError(message = '') {
  const error = byId('refund-error');
  error.textContent = message;
  error.hidden = !message;
}

function finishLoading() {
  const loading = byId('refund-loading');
  loading.hidden = true;
  loading.setAttribute('aria-busy', 'false');
}

function showInvalid(message = '', needsLogin = false) {
  finishLoading();
  byId('refund-content').hidden = true;
  byId('refund-invalid').hidden = false;
  if (message) byId('refund-invalid-copy').textContent = message;
  if (needsLogin) {
    byId('refund-invalid-title').textContent = '请先登录分享邮箱';
    byId('refund-invalid-copy').textContent = '退款申请只对付款时的已验证分享邮箱开放。';
    byId('refund-invalid-help').textContent = '请先在订阅额度页完成邮箱验证码登录，然后回到账单页。';
  }
}

function renderStatus(state) {
  finishLoading();
  byId('refund-invalid').hidden = true;
  byId('refund-content').hidden = false;
  byId('refund-amount').textContent = money(state.amountFen);
  byId('refund-paid-at').textContent = dateTime(state.paidAt);
  byId('refund-deadline').textContent = dateTime(state.refundWindowEndsAt);

  const status = byId('refund-status');
  const title = byId('refund-status-title');
  const copy = byId('refund-status-copy');
  const list = byId('refund-reasons');
  const actionPanel = byId('refund-action-panel');
  const actionNote = byId('refund-action-note');
  const button = byId('refund-confirm');
  list.replaceChildren();
  status.className = 'refund-status';
  status.dataset.state = 'ineligible';
  actionPanel.hidden = true;
  button.hidden = true;

  if (state.canRequest) {
    status.classList.add('success');
    status.dataset.state = 'eligible';
    title.textContent = '符合全额退款条件';
    copy.textContent = '当前订单满足全部条件。确认后将立即冻结本订单相关付费权益，并尝试原路全额退款。';
    actionNote.textContent = '确认后会立即冻结本订单相关付费权益，并尝试原路全额退款。此操作提交后不能撤回。';
    actionPanel.hidden = false;
    button.hidden = false;
    status.hidden = false;
    return;
  }

  if (state.status === 'refund_pending') {
    status.classList.add(state.manualReview ? 'error' : 'pending');
    status.dataset.state = state.manualReview ? 'manual-review' : 'pending';
    title.textContent = state.manualReview ? '退款申请已转人工处理' : '退款申请已提交';
    copy.textContent = state.manualReview
      ? '系统已停止自动重试并保留你的退款队列，请等待人工处理。'
      : '系统每 15 分钟自动重试；支付宝余额恢复后会完成退款，最长自动排队 7 天。';
    status.hidden = false;
    return;
  }

  if (state.status === 'refunded') {
    status.classList.add('success');
    status.dataset.state = 'refunded';
    title.textContent = '退款已完成';
    copy.textContent = `退款已于 ${dateTime(state.refundedAt)} 原路退回支付宝付款账户。`;
    status.hidden = false;
    return;
  }

  status.classList.add('error');
  title.textContent = '暂不符合退款条件';
  copy.textContent = '当前订单不能满足自助全额退款条件：';
  for (const reason of state.reasons ?? []) {
    const item = document.createElement('li');
    item.textContent = REASON_COPY[reason] ?? '当前不满足退款条件。';
    list.append(item);
  }
  status.hidden = false;
}

async function loadState() {
  if (!orderId) {
    showInvalid('订单编号无效。');
    return;
  }
  const account = await api('/api/quota/account');
  if (account.response.status === 401) {
    accountMenu.clear();
    showInvalid('', true);
    return;
  }
  if (account.response.ok) accountMenu.update(account.body);
  const { response, body } = await api(
    `/api/quota/bills/${encodeURIComponent(orderId)}/refund`,
  );
  if (response.status === 401) {
    accountMenu.clear();
    showInvalid('', true);
    return;
  }
  if (!response.ok || !body) {
    showInvalid(body?.message || '订单不存在，或不属于当前已验证的分享邮箱。');
    return;
  }
  renderStatus(body);
}

byId('refund-confirm').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  setError();
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = '正在提交退款申请…';
  try {
    const { response, body } = await api(
      `/api/quota/bills/${encodeURIComponent(orderId)}/refund`,
      {
        method: 'POST',
        headers: { 'x-gd-refund-confirm': '1' },
        body: '{}',
      },
    );
    if (!response.ok && response.status !== 202) {
      throw new Error(body?.message || '退款申请失败，请稍后重试。');
    }
    await loadState();
  } catch (error) {
    setError(error.message);
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.textContent = '确认全额退款';
  }
});

const accountMenu = createAccountMenu(byId('account-pill'), {
  onLogout: () => showInvalid('', true),
});

loadState().catch(() => {
  showInvalid('暂时无法读取退款资格，请稍后刷新页面重试。');
});
