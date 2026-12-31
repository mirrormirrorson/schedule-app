const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('all browser scripts parse as JavaScript', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const scriptPaths = [...html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/gi)]
    .map(match => match[1])
    .filter(source => source.startsWith('/js/'));
  assert.deepEqual(scriptPaths, [
    '/js/state-sync.js',
    '/js/rollout-config.js',
    '/js/rollout-policy.js',
    '/js/rollout-ui.js',
    '/js/work-calendar.js?v=2027-official',
    '/js/grid-clipboard.js',
    '/js/project-catalog.js',
    '/js/score-rules.js',
    '/js/schedule-domain.js',
    '/js/schedule-points.js',
    '/js/point-view.js',
    '/js/schedule-spans.js',
    '/js/floating-results.js',
    '/js/structured-schedule.js?v=card-lines-20261123',
    '/js/schedule-core.js',
    '/js/management.js',
    '/js/performance-audit.js',
    '/js/view-export.js',
    '/js/identity-history.js',
    '/js/permissions.js',
    '/js/dingtalk-notifications.js',
    '/js/presence.js',
    '/js/onboarding-tour.js',
    '/js/onboarding-virtual-host.js',
    '/js/user-support.js',
    '/js/bootstrap.js',
    '/js/feishu-sync-status.js',
    '/js/background.js',
  ]);
  scriptPaths.concat(['/js/onboarding-virtual-runtime.js','/js/onboarding-virtual-boot.js']).forEach(scriptPath => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', scriptPath.split('?')[0]), 'utf8');
    assert.doesNotThrow(
      () => new vm.Script(source, { filename: scriptPath }),
      `${scriptPath} should parse`,
    );
  });
});

test('frontend entrypoint references extracted stylesheet and contains no large inline code blocks', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="\/css\/app\.css\?v=account-permissions-20260803">/);
  assert.match(html, /<link rel="stylesheet" href="\/css\/enhancements\.css">/);
  assert.doesNotMatch(html, /<style>/i);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>[\s\S]{200,}<\/script>/i);
});
