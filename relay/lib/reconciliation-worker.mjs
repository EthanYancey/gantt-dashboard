import {
  runPaymentReconciliation,
  runRefundReconciliation,
} from './reconciliation-scheduler.mjs';

export function createPaymentReconciliationWorker({
  billing,
  paymentProviders = {},
  intervalMs = 5 * 60_000,
  olderThanMinutes = 1,
  lookbackHours = 24,
  onError = () => {},
} = {}) {
  const normalizedInterval = Number(intervalMs);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval < 1000) {
    throw new Error('Reconciliation worker interval must be at least 1000ms.');
  }
  let timer = null;
  let running = false;

  async function runOnce() {
    if (running) return { skipped: true };
    running = true;
    try {
      return await runPaymentReconciliation({
        billing,
        paymentProviders,
        olderThanMinutes,
        lookbackHours,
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

export function createRefundReconciliationWorker({
  billing,
  paymentProviders = {},
  intervalMs = 5 * 60_000,
  olderThanMinutes = 1,
  lookbackHours = 24,
  onError = () => {},
} = {}) {
  const normalizedInterval = Number(intervalMs);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval < 1000) {
    throw new Error('Refund reconciliation worker interval must be at least 1000ms.');
  }
  let timer = null;
  let running = false;

  async function runOnce() {
    if (running) return { skipped: true };
    running = true;
    try {
      return await runRefundReconciliation({
        billing,
        paymentProviders,
        olderThanMinutes,
        lookbackHours,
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
