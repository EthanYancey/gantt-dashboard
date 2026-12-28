export async function waitForHealth({ url, deadlineMs = 120000, intervalMs = 2000, consecutive = 3, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  const started = now(); let streak = 0; let last = "no response";
  while (now() - started <= deadlineMs) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(Math.min(5000, deadlineMs)) });
      const body = await response.json();
      if (response.ok && body?.ok === true) { streak += 1; if (streak >= consecutive) return; }
      else { streak = 0; last = `HTTP ${response.status}`; }
    } catch (error) { streak = 0; last = String(error?.message ?? error); }
    if (now() - started + intervalMs > deadlineMs) break;
    await sleep(intervalMs);
  }
  throw new Error(`health deadline exceeded after ${deadlineMs}ms: ${last}`);
}
