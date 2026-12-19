export async function runRenewalReminders({
  quota,
  mailQueue,
  withinDays = 7,
} = {}) {
  if (!quota || typeof quota.listExpiringAccounts !== 'function') {
    throw new Error('Quota service with expiring-account lookup is required.');
  }
  if (!mailQueue || typeof mailQueue.enqueue !== 'function') {
    throw new Error('Mail queue with enqueue() is required.');
  }
  const accounts = quota.listExpiringAccounts({ withinDays });
  let queued = 0;
  for (const account of accounts) {
    const reminderKey = `renewal:${account.activeUntil}:7d`;
    if (!quota.claimReminder({ accountId: account.accountId, reminderKey })) continue;
    try {
      mailQueue.enqueue({
        to: account.email,
        type: 'renewal_reminder',
        activeUntil: account.activeUntil,
      });
      queued += 1;
    } catch {
      quota.releaseReminder({ accountId: account.accountId, reminderKey });
    }
  }
  return { checked: accounts.length, queued };
}

export async function runExpiryNotices({
  quota,
  mailQueue,
  withinDays = 7,
} = {}) {
  if (!quota || typeof quota.listRecentlyExpiredAccounts !== 'function') {
    throw new Error('Quota service with expired-account lookup is required.');
  }
  if (!mailQueue || typeof mailQueue.enqueue !== 'function') {
    throw new Error('Mail queue with enqueue() is required.');
  }
  const accounts = quota.listRecentlyExpiredAccounts({ withinDays });
  let queued = 0;
  for (const account of accounts) {
    const reminderKey = `expired:${account.activeUntil}`;
    if (!quota.claimReminder({ accountId: account.accountId, reminderKey })) continue;
    try {
      mailQueue.enqueue({
        to: account.email,
        type: 'expiry_notice',
        activeUntil: account.activeUntil,
      });
      queued += 1;
    } catch {
      quota.releaseReminder({ accountId: account.accountId, reminderKey });
    }
  }
  return { checked: accounts.length, queued };
}
