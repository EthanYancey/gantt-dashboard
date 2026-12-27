import { runChecked } from "./command-runner.mjs";
import { waitForHealth } from "./health-gate.mjs";

export function reloadRelayAndCaddy({ run = runChecked } = {}) {
  run("systemctl", ["daemon-reload"]);
  run("systemctl", ["restart", "gantt-relay.service"]);
  run("systemctl", ["reload", "caddy.service"]);
}

export async function verifyRelay({ run = runChecked, health = waitForHealth, url = "http://127.0.0.1:8787/api/health", deadlineMs = 120000, intervalMs = 2000, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now } = {}) {
  const started = now(); let last = "inactive";
  while (now() - started <= deadlineMs) {
    try {
      const relay = run("systemctl", ["is-active", "gantt-relay.service"]).trim();
      const caddy = run("systemctl", ["is-active", "caddy.service"]).trim();
      last = `relay=${relay} caddy=${caddy}`;
      if (relay === "active" && caddy === "active") { await health({ url }); return true; }
    } catch (error) { last = String(error?.message ?? error); }
    if (now() - started + intervalMs > deadlineMs) break;
    await sleep(intervalMs);
  }
  throw new Error(`services not active before deadline: ${last}`);
}
