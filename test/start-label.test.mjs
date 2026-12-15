import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { translate } from '../skills/gantt-diagram-dashboard/assets/dashboard/i18n.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('project start label is localized and used by the timer note', () => {
  assert.equal(translate('en', 'started'), 'Started');
  assert.equal(translate('zh', 'started'), '开始');
  const app = fs.readFileSync(
    path.resolve(HERE, '..', 'skills', 'gantt-diagram-dashboard', 'assets', 'dashboard', 'app.js'),
    'utf8',
  );
  assert.match(app, /translate\(lang, 'started'\)/);
  assert.doesNotMatch(app, /translate\(lang, 'target'\).*startedAt/);
});
