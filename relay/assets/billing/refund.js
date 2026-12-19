const byId = (id) => document.getElementById(id);

const REASON_COPY = {
  refund_window_ended: '已超过支付后 7 天的退款申请期限。',
  credits_used: '支付后已经使用过新建额度，不再支持自助退款。',
  active_links: '当前仍有活跃托管链接，不再支持自助退款。',
  refund_limit_reached: '同一订阅邮箱在最近 30 天内已经成功退款一次。',
  refund_already_pending: '该订阅邮箱已有一笔退款申请正在处理中。',
  refund_pending: '退款申请已提交，正在等待系统处理。',
  manual_review: '退款申请等待时间已超过 7 天，已转人工处理。',
  already_refunded: '该订单已经退款完成。',
  refund_not_available: '当前订单不支持自助退款。',
};

function tokenFromPath() {
  const segments = window.location.pathname.split('/').filter(Boolean);
  const token = segments.at(-1) ?? '';
  return /^[A-Za-z0-9_-]{32,128}$/u.test(token) ? token : '';
}

const token = tokenFromPath();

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

function renderStatus(state) {
  byId('refund-loading').hidden = true;
  byId('refund-invalid').hidden = true;
  byId('refund-content').hidden = false;
  byId('refund-amount').textContent = money(state.amountFen);
  byId('refund-paid-at').textContent = dateTime(state.paidAt);
  byId('refund-deadline').textContent = dateTime(state.refundWindowEndsAt);

  const status = byId('refund-status');
  const title = byId('refund-status-title');
  const copy = byId('refund-status-copy');
  const list = byId('refund-reasons');
  const button = byId('refund-confirm');
  list.replaceChildren();
  status.className = 'refund-status';
  button.hidden = true;
  if (state.canRequest) {
    status.classList.add('success');
    title.textContent = '符合全额退款条件';
    copy.textContent = '确认后将立即冻结本订单相关付费权益，并尝试原路全额退款。';
    button.hidden = false;
    status.hidden = false;
    return;
  }
  if (state.status === 'refund_pending') {
    status.classList.add(state.manualReview ? 'error' : 'pending');
    title.textContent = state.manualReview ? '退款申请已转人工处理' : '退款申请已提交';
    copy.textContent = state.manualReview
      ? '系统已停止自动重试并保留你的退款队列，请等待人工处理。'
      : '系统每 15 分钟自动重试；支付宝余额恢复后会完成退款，最长自动排队 7 天。';
    status.hidden = false;
    return;
  }
  if (state.status === 'refunded') {
    status.classList.add('success');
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
  if (!token) {
    byId('refund-loading').hidden = true;
    byId('refund-content').hidden = true;
    byId('refund-invalid').hidden = false;
    return;
  }
  const { response, body } = await api(`/api/billing/refund/${token}`);
  if (!response.ok || !body) {
    byId('refund-loading').hidden = true;
    byId('refund-content').hidden = true;
    byId('refund-invalid').hidden = false;
    byId('refund-invalid-copy').textContent = body?.message || '退款链接无效、已过期或不属于当前订单。';
    return;
  }
  renderStatus(body);
}

byId('refund-confirm').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  setError();
  button.disabled = true;
  button.textContent = '正在提交退款申请…';
  try {
    const { response, body } = await api(`/api/billing/refund/${token}`, {
      method: 'POST',
      headers: { 'x-gd-refund-confirm': '1' },
      body: '{}',
    });
    if (!response.ok && response.status !== 202) {
      throw new Error(body?.message || '退款申请失败，请稍后重试。');
    }
    await loadState();
  } catch (error) {
    setError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = '确认全额退款';
  }
});

loadState().catch(() => {
  byId('refund-loading').hidden = true;
  byId('refund-invalid').hidden = false;
});
