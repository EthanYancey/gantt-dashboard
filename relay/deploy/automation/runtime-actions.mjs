import { runChecked } from "./command-runner.mjs";
import { waitForHealth } from "./health-gate.mjs";

export function reloadRelayAndCaddy({ run = runChecked } = {}) {
  run("systemctl", ["daemon-reload"]);
  run("systemctl", ["restart", "gantt-relay.service"]);
  run("systemctl", ["reload", "caddy.service"]);
}

export async function verifyRelay({ run = runChecked, health = waitForHealth, url = "http://127.0.0.1:8787/api/health" } = {}) {
  const relay = run("systemctl", ["is-active", "gantt-relay.service"]).trim();
  const caddy = run("systemctl", ["is-active", "caddy.service"]).trim();
  if (relay !== "active" || caddy !== "active") throw new Error(`services not active: relay=${relay} caddy=${caddy}`);
  await health({ url });
  return true;
}
