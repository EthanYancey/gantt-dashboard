import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (relativePath) => fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');

test('V3 public chrome uses the shared restrained visual tokens', () => {
  const css = read('relay/assets/shared/chrome.css');
  assert.match(css, /--shared-ink:\s*#142033/);
  assert.match(css, /--shared-muted:\s*#526174/);
  assert.match(css, /--shared-border:\s*#dce3ec/);
  assert.match(css, /\.site-nav \.nav-action\s*\{[^}]*background:\s*var\(--shared-accent\)/);
  assert.match(css, /\.account-popover-kicker,[\s\S]*?font-size:\s*12px/);
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*3px solid/);
});

test('V3 public, quota, refund, viewer, confirmation, and share dialogs share readable controls', () => {
  const site = read('relay/assets/site/styles.css');
  const quota = read('relay/assets/quota/styles.css');
  const refund = read('relay/assets/quota/refund.css');
  const viewer = read('relay/assets/viewer/styles.css');
  const confirm = read('skills/gantt-dashboard/assets/dashboard/share-confirm.css');
  const dialogs = read('skills/gantt-dashboard/assets/dashboard/styles.css');

  assert.match(site, /V3 evidence-first public home/);
  assert.match(site, /\.button,\s*\.button:hover\s*\{[^}]*background:\s*var\(--accent\)/);
  assert.match(quota, /V3 subscription surfaces/);
  assert.match(quota, /\.section-label,\s*\.step-number,\s*\.plan-price small\s*\{[^}]*font-size:\s*12px/);
  assert.match(quota, /\.button\s*\{[^}]*min-height:\s*44px/);
  assert.match(refund, /V3 refund and bill surfaces/);
  assert.match(refund, /width:\s*calc\(100% - 20px\)/);
  assert.match(refund, /\.refund-confirm-button,\s*\.refund-secondary-button\s*\{[^}]*min-height:\s*44px/);
  assert.match(viewer, /V3 read-only viewer/);
  assert.match(viewer, /\.progress-label,[\s\S]*?font-size:\s*12px/);
  assert.match(viewer, /\.task-title\s*\{\s*font-size:\s*16px/);
  assert.match(confirm, /V3 local share confirmation/);
  assert.match(confirm, /\.button\.primary\s*\{[^}]*background:\s*var\(--blue\)/);
  assert.match(dialogs, /V3 sharing dialogs/);
  assert.match(dialogs, /\.share-dialog small,[\s\S]*?font-size:\s*12px/);
  assert.match(dialogs, /\.share-button\s*\{[^}]*min-height:\s*44px/);
});
