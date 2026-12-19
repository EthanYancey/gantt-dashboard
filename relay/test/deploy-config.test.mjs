import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..', 'deploy');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('production deploy configs pin the domain, loopback relay, and hardened systemd service', () => {
  const caddy = read('Caddyfile');
  assert.match(caddy, /^seekskills\.online \{$/m);
  assert.match(caddy, /reverse_proxy 127\.0\.0\.1:8787/);
  assert.match(caddy, /Strict-Transport-Security/);

  const service = read('gantt-relay.service');
  assert.match(service, /User=gantt-relay/);
  assert.match(service, /EnvironmentFile=\/etc\/gantt-relay\/relay\.env/);
  assert.match(service, /NoNewPrivileges=true/);
  assert.match(service, /ProtectSystem=strict/);
  assert.match(service, /ReadWritePaths=\/var\/lib\/gantt-relay/);
  assert.match(service, /Restart=on-failure/);

  const env = read('relay.env.example');
  assert.match(env, /^GANTT_RELAY_HOST=127\.0\.0\.1$/m);
  assert.match(env, /^GANTT_RELAY_PORT=8787$/m);
  assert.match(env, /^GANTT_RELAY_DB=\/var\/lib\/gantt-relay\/relay\.sqlite$/m);
  assert.match(env, /^GANTT_BILLING_CODE_SECRET=$/m);
  assert.match(env, /^GANTT_PUBLIC_URL=https:\/\/seekskills\.online$/m);
  assert.match(env, /^GANTT_REFUND_ALERT_EMAIL=$/m);
  assert.equal(/NPM_TOKEN|NODE_AUTH_TOKEN/.test(env), false);
  assert.equal(/BEGIN (RSA |EC )?PRIVATE KEY/.test(env), false);
  assert.match(env, /^GANTT_MAIL_FROM=no-reply@seekskills\.online$/m);
});

test('public relay pages expose the approved ICP filing link', () => {
  const assets = path.resolve(import.meta.dirname, '..', 'assets');
  for (const page of [
    path.join(assets, 'site', 'index.html'),
    path.join(assets, 'site', 'pricing.html'),
    path.join(assets, 'billing', 'index.html'),
    path.join(assets, 'billing', 'refund.html'),
    path.join(assets, 'viewer', 'index.html'),
  ]) {
    const html = fs.readFileSync(page, 'utf8');
    assert.match(html, /href="https:\/\/beian\.miit\.gov\.cn\/"/);
    assert.match(html, /皖ICP备2026041999号-1/);
  }
});

test('Relay runbook documents backup, monitoring, rollback, redaction, and approval gates', () => {
  const relayRoot = path.resolve(import.meta.dirname, '..');
  const readRelay = (name) => fs.readFileSync(path.join(relayRoot, name), 'utf8');
  const readme = readRelay('README.md');
  for (const phrase of [
    'encrypted read-only progress shares',
    'never plaintext snapshots, content keys, or passcodes',
    'SQLite snapshot',
    'Test restore',
    'Monitor process state',
    'Rollback:',
    'separate explicit human approval',
    'Do not enable reverse',
  ]) {
    assert.match(readme, new RegExp(phrase, 'i'));
  }
  const entrypoint = readRelay('bin/relay.mjs');
  assert.match(entrypoint, /Gantt Relay listening on/);
  assert.doesNotMatch(entrypoint, /console\.(log|error|warn)/);
  const server = readRelay('lib/server.mjs');
  assert.doesNotMatch(server, /console\.(log|error|warn)/);
});
