const inFlightRefunds = new Set();

function nowIso(now) {
  const date = typeof now === 'function' ? now() : new Date();
  return (date instanceof Date ? date : new Date(date)).toISOString();
}

function providerErrorCode(error) {
  const code = String(error?.providerCode ?? error?.code ?? '').trim();
  return code || 'refund_failed';
}

export function isBalanceInsufficient(errorCode) {
  return /SELLER_BALANCE_NOT_ENOUGH|INSUFFICIENT_BALANCE/iu.test(String(errorCode ?? ''));
}

export function maybeQueueRefundBalanceAlert({
  billing,
  mailQueue,
  alertEmail,
  now = () => new Date(),
  force = false,
} = {}) {
  if (!alertEmail || !mailQueue || typeof mailQueue.enqueue !== 'function') return false;
  const summary = billing.getPendingRefundSummary();
  if (!summary || summary.totalFen <= 0) return false;
  if (!force && !billing.shouldSendRefundAlert({ totalFen: summary.totalFen })) return false;
  try {
    mailQueue.enqueue({
      to: alertEmail,
      type: 'refund_alert',
      totalRefundFen: summary.totalFen,
      pendingCount: summary.count,
      occurredAt: nowIso(now),
      manualReview: force,
    });
    billing.markRefundAlertSent({ totalFen: summary.totalFen });
    return true;
  } catch {
    return false;
  }
}

export async function attemptRefundOrder({
  billing,
  paymentProviders = {},
  orderId,
  mailQueue,
  alertEmail,
  now = () => new Date(),
} = {}) {
  const normalizedOrderId = String(orderId ?? '').trim();
  if (inFlightRefunds.has(normalizedOrderId)) {
    return { status: 'processing', orderId: normalizedOrderId };
  }
  inFlightRefunds.add(normalizedOrderId);
  try {
    const order = billing.getOrder(normalizedOrderId);
    if (!order || order.status !== 'refund_pending') {
      return {
        status: order?.status ?? 'not_found',
        orderId: normalizedOrderId,
        amountFen: order?.amountFen ?? 0,
      };
    }
    const adapter = paymentProviders[order.provider];
    if (!adapter || typeof adapter.refund !== 'function') {
      const failed = billing.recordRefundAttemptFailure({
        orderId: order.orderId,
        errorCode: 'provider_unavailable',
        at: nowIso(now),
      });
      return {
        status: failed.order.status,
        orderId: order.orderId,
        amountFen: order.amountFen,
        manualReview: failed.manualReview,
        errorCode: 'provider_unavailable',
      };
    }
    try {
      const providerResult = await adapter.refund({
        order,
        amountFen: order.amountFen,
        currency: order.currency,
        refundId: `refund_${order.orderId}`,
      });
      if (String(providerResult?.status ?? '').toLowerCase() !== 'succeeded') {
        const failed = billing.recordRefundAttemptFailure({
          orderId: order.orderId,
          errorCode: 'provider_pending',
          at: nowIso(now),
        });
        return {
          status: failed.order.status,
          orderId: order.orderId,
          amountFen: order.amountFen,
          manualReview: failed.manualReview,
          errorCode: 'provider_pending',
        };
      }
      const completed = billing.recordVerifiedRefund({
        provider: order.provider,
        providerEventId: String(providerResult.eventId ?? `self:${order.orderId}`),
        orderId: order.orderId,
        providerRefundId: String(
          providerResult.providerRefundId ?? `refund_${order.orderId}`,
        ),
        amountFen: order.amountFen,
        currency: order.currency,
        status: 'succeeded',
      });
      return {
        status: completed.order.status,
        orderId: order.orderId,
        amountFen: order.amountFen,
        manualReview: false,
      };
    } catch (error) {
      const errorCode = providerErrorCode(error);
      const failed = billing.recordRefundAttemptFailure({
        orderId: order.orderId,
        errorCode,
        at: nowIso(now),
      });
      const alertQueued = isBalanceInsufficient(errorCode)
        ? maybeQueueRefundBalanceAlert({
          billing,
          mailQueue,
          alertEmail,
          now,
          force: failed.manualReview,
        })
        : false;
      return {
        status: failed.order.status,
        orderId: order.orderId,
        amountFen: order.amountFen,
        manualReview: failed.manualReview,
        errorCode,
        alertQueued,
      };
    }
  } finally {
    inFlightRefunds.delete(normalizedOrderId);
  }
}

export async function runRefundRetryBatch({
  billing,
  paymentProviders = {},
  mailQueue,
  alertEmail,
  now = () => new Date(),
  limit = 50,
} = {}) {
  const due = billing.listDueRefundRetries({ limit });
  let refunded = 0;
  let pending = 0;
  let manualReview = 0;
  for (const order of due) {
    const result = await attemptRefundOrder({
      billing,
      paymentProviders,
      orderId: order.orderId,
      mailQueue,
      alertEmail,
      now,
    });
    if (result.status === 'refunded') refunded += 1;
    else if (result.manualReview) manualReview += 1;
    else pending += 1;
  }
  return { checked: due.length, refunded, pending, manualReview };
}

export function createAutoRefundWorker({
  billing,
  paymentProviders = {},
  mailQueue,
  alertEmail,
  intervalMs = 60_000,
  limit = 50,
  now = () => new Date(),
  onError = () => {},
} = {}) {
  const normalizedInterval = Number(intervalMs);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval < 1000) {
    throw new Error('Auto-refund worker interval must be at least 1000ms.');
  }
  let timer = null;
  let running = false;

  async function runOnce() {
    if (running) return { skipped: true };
    running = true;
    try {
      return await runRefundRetryBatch({
        billing,
        paymentProviders,
        mailQueue,
        alertEmail,
        now,
        limit,
      });
    } finally {
      running = false;
    }
  }

  return {
    runOnce,
    start() {
      if (timer) return;
      void runOnce().catch(onError);
      timer = setInterval(() => {
        void runOnce().catch(onError);
      }, normalizedInterval);
      timer.unref?.();
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    },
    get running() {
      return Boolean(timer);
    },
  };
}
