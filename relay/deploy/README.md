# Gantt Dashboard Relay deployment

This directory contains the server-side deployment shape for
`https://gantt.tryagainplz.com`. Nothing here deploys automatically.

1. Install Node.js 24 and Caddy.
2. Create the `gantt-relay` system user and `/var/lib/gantt-relay` with mode
   `0700`.
3. Install the application checkout at `/opt/gantt-dashboard`.
4. Copy `relay.env.example` to `/etc/gantt-relay/relay.env`, replace values,
   and keep the file readable only by the service account.
5. Put payment and email secrets in root-owned `0600` files or the
   environment; never in the repository or browser bundle.
6. Install `gantt-relay.service` under `/etc/systemd/system/`, then run
   `systemctl daemon-reload && systemctl enable --now gantt-relay`.
7. Install `Caddyfile` and reload Caddy after DNS points
   `gantt.tryagainplz.com` to the ECS address.
8. Verify `GET /api/health` returns `{"ok":true}` and
   `/api/billing/account` rejects unauthenticated requests, then perform an
   explicitly approved synthetic production test.

Back up `/var/lib/gantt-relay/relay.sqlite` using SQLite online backup or a
quiesced copy. Test restore before relying on it. Rollback: stop Caddy/service,
remove the domain route, and keep local tracking and exports usable on v1.
