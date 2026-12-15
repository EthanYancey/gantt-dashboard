import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { translate } from '../skills/gantt-diagram-dashboard/assets/dashboard/i18n.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('project start label is localized and integrated into hero timing', () => {
  assert.equal(translate('en', 'started'), 'Started');
  assert.equal(translate('zh', 'started'), '开始');
  const html = fs.readFileSync(
    path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard', 'index.html'),
    'utf8',
  );
  const app = fs.readFileSync(
    path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard', 'app.js'),
    'utf8',
  );
  assert.match(html, /data-i18n="started"/);
  assert.match(html, /id="hero-started"/);
  assert.doesNotMatch(html, /id="header-started-chip"|class="project-chips"/);
  assert.match(app, /projectStartedAt/);
  assert.match(app, /setText\('hero-started', startedAt \? formatShortDate\(lang, startedAt\) : '—'\)/);
  assert.doesNotMatch(app, /translate\(lang, 'target'\).*startedAt/);
});
