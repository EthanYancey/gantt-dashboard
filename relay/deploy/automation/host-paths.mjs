export const HOST_PATHS = Object.freeze({
  stateRoot: "/var/lib/gantt-deploy",
  appRoot: "/opt/gantt-dashboard",
  releasesRoot: "/opt/gantt-dashboard-releases",
  serviceUnit: "/etc/systemd/system/gantt-relay.service",
  caddyFile: "/etc/caddy/Caddyfile",
  database: "/var/lib/gantt-relay/relay.sqlite",
});

export function assertHostPaths(paths = HOST_PATHS) {
  for (const key of Object.keys(HOST_PATHS)) {
    const value = paths[key];
    if (typeof value !== "string" || !value.startsWith("/") || value.includes("..")) throw new Error(`invalid host path: ${key}`);
  }
  return paths;
}
