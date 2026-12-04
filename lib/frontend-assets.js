const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// A browser upgrading from an earlier release must not reuse old CSS/JS.
// Build once at startup: no per-request disk scan and no database access.
function versionFrontendHtml(publicDir) {
  return fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8')
    .replace(/\b(src|href)="(\/(?:css|js)\/[^"?]+\.(?:css|js))(?:\?[^\"]*)?"/g,
      (match, attribute, resource) => {
        // These routes are generated from live configuration, not static files.
        if (resource === '/js/project-catalog.js' || resource === '/js/rollout-config.js') return match;
        const content = fs.readFileSync(path.join(publicDir, resource), 'utf8');
        const version = crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
        return `${attribute}="${resource}?v=${version}"`;
      });
}

module.exports = { versionFrontendHtml };
