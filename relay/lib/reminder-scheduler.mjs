export async function runRenewalReminders({
  billing,
  mailQueue,
  withinDays = 7,
} = {}) {
  if (!billing || typeof billing.listExpiringAccounts !== 'function') {
    throw new Error('Billing service with expiring-account lookup is required.');
  }
  if (!mailQueue || typeof mailQueue.enqueue !== 'function') {
    throw new Error('Mail queue with enqueue() is required.');
  }
  const accounts = billing.listExpiringAccounts({ withinDays });
  let queued = 0;
  for (const account of accounts) {
    const reminderKey = `renewal:${account.activeUntil}:7d`;
    if (!billing.claimReminder({ accountId: account.accountId, reminderKey })) continue;
    try {
      mailQueue.enqueue({
        to: account.email,
        type: 'renewal_reminder',
        activeUntil: account.activeUntil,
      });
      queued += 1;
    } catch {
      billing.releaseReminder({ accountId: account.accountId, reminderKey });
    }
  }
  return { checked: accounts.length, queued };
}
