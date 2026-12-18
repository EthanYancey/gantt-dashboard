export function createMailWorker({
  queue,
  mailer,
  intervalMs = 30_000,
  onError = () => {},
} = {}) {
  if (!queue || typeof queue.drain !== 'function') {
    throw new Error('A mail queue with drain() is required.');
  }
  if (!mailer || typeof mailer.deliverEmail !== 'function') {
    throw new Error('A mailer with deliverEmail() is required.');
  }
  const normalizedInterval = Number(intervalMs);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval < 1000) {
    throw new Error('Mail worker interval must be at least 1000ms.');
  }
  let timer = null;
  let running = false;

  async function runOnce() {
    if (running) return { skipped: true };
    running = true;
    try {
      return await queue.drain({ mailer });
    } finally {
      running = false;
    }
  }

  return {
    async runOnce() {
      return runOnce();
    },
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
