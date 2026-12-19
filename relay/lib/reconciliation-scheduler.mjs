export async function runPaymentReconciliation({
  quota,
  paymentProviders = {},
  olderThanMinutes = 1,
  lookbackHours = 24,
} = {}) {
  if (!quota || typeof quota.listReconcilableOrders !== 'function') {
    throw new Error('Quota service with reconcilable-order lookup is required.');
  }
  const orders = quota.listReconcilableOrders({ olderThanMinutes, lookbackHours });
  let paid = 0;
  let failed = 0;
  for (const order of orders) {
    const adapter = paymentProviders[order.provider];
    if (!adapter || typeof adapter.queryPayment !== 'function') {
      failed += 1;
      continue;
    }
    try {
      const result = await adapter.queryPayment({ order });
      if (String(result?.status ?? '').toLowerCase() !== 'succeeded') continue;
      quota.recordVerifiedPayment({
        provider: order.provider,
        providerEventId: result.eventId,
        orderId: order.orderId,
        providerTransactionId: result.transactionId,
        amountFen: result.amountFen,
        currency: result.currency,
        status: 'succeeded',
      });
      paid += 1;
    } catch {
      failed += 1;
    }
  }
  return { checked: orders.length, paid, failed };
}

export async function runRefundReconciliation({
  quota,
  paymentProviders = {},
  olderThanMinutes = 1,
  lookbackHours = 24,
} = {}) {
  if (!quota || typeof quota.listRefundPendingOrders !== 'function') {
    throw new Error('Quota service with refund-pending lookup is required.');
  }
  const orders = quota.listRefundPendingOrders({ olderThanMinutes, lookbackHours });
  let refunded = 0;
  let failed = 0;
  for (const order of orders) {
    const adapter = paymentProviders[order.provider];
    if (!adapter || typeof adapter.queryRefund !== 'function') continue;
    try {
      const result = await adapter.queryRefund({
        order,
        refundId: `refund_${order.orderId}`,
      });
      if (String(result?.status ?? '').toLowerCase() !== 'succeeded') continue;
      quota.recordVerifiedRefund({
        provider: order.provider,
        providerEventId: result.eventId,
        orderId: order.orderId,
        providerRefundId: result.providerRefundId,
        amountFen: result.amountFen,
        currency: result.currency,
        status: 'succeeded',
      });
      refunded += 1;
    } catch {
      failed += 1;
    }
  }
  return { checked: orders.length, refunded, failed };
}
