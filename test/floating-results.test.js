const test = require('node:test');
const assert = require('node:assert/strict');
const { placement } = require('../public/js/floating-results');

test('dropdown below the input uses generous visible height, independent of form body height', () => {
  assert.deepEqual(placement({ left: 200, width: 560, top: 600, bottom: 642 }, { width: 2560, height: 1440 }),
    { left: 200, top: 648, width: 560, height: 360, direction: 'down' });
});
test('near the viewport bottom dropdown opens upwards rather than being clipped', () => {
  const result = placement({ left: 200, width: 560, top: 680, bottom: 722 }, { width: 1366, height: 768 });
  assert.equal(result.direction, 'up');
  assert.equal(result.height, 360);
  assert.equal(result.top + result.height, 674);
});
test('narrow viewports keep results within screen bounds', () => {
  const result = placement({ left: 100, width: 560, top: 120, bottom: 162 }, { width: 320, height: 480 });
  assert.equal(result.left, 12);
  assert.equal(result.width, 296);
  assert.ok(result.top + result.height <= 468);
});
