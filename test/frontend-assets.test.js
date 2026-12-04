const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { versionFrontendHtml } = require('../lib/frontend-assets');

test('every shipped static stylesheet and script gets its actual content fingerprint', () => {
  const root = path.join(__dirname, '..', 'public');
  const html = versionFrontendHtml(root);
  const resources = [...html.matchAll(/(?:src|href)="(\/(?:css|js)\/[^"?]+)(?:\?([^\"]*))?"/g)];
  assert.ok(resources.length > 20);
  for (const [, resource, query] of resources) {
    if (['/js/project-catalog.js', '/js/rollout-config.js'].includes(resource)) {
      assert.equal(query, undefined);
      continue;
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, resource), 'utf8')).digest('hex').slice(0, 16);
    assert.equal(query, 'v=' + hash, resource);
  }
  assert.match(html, /https:\/\/cdn\.jsdelivr\.net\/npm\/html2canvas@1\.4\.1\/dist\/html2canvas\.min\.js/);
});

test('changing asset content invalidates old URLs even with unchanged file size and mtime', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-assets-'));
  try {
    fs.mkdirSync(path.join(root, 'css'));
    const css = path.join(root, 'css', 'form.css');
    fs.writeFileSync(path.join(root, 'index.html'), '<link href="/css/form.css?v=old"><script src="/js/rollout-config.js"></script>');
    fs.writeFileSync(css, 'a{color:red}');
    const timestamp = fs.statSync(css).mtime;
    const before = versionFrontendHtml(root);
    fs.writeFileSync(css, 'b{color:red}');
    fs.utimesSync(css, timestamp, timestamp);
    assert.notEqual(versionFrontendHtml(root), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
