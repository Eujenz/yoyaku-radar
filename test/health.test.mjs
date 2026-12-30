import assert from 'node:assert';
import { test } from 'node:test';
import { judge, trouble } from '../scripts/health.mjs';

const H = 36e5;
const now = Date.parse('2027-01-10T00:00:00Z');
const at = (hoursAgo) => new Date(now - hoursAgo * H).toISOString();
const items = (n, priced) => Array.from({ length: n }, (_, k) => ({ priceJpy: k < priced ? 1 : null, thumb: 'x' }));

test('a sudden loss of a field is reported after a day and cleared on recovery', () => {
  let r = judge({}, items(20, 20), now);
  assert.equal(r.usual.priceJpy, 1);
  assert.equal(r.drop, undefined);
  r = judge(r, items(20, 3), now);
  assert.match(r.drop, /價格 100% → 15%/);
  assert.equal(trouble('sentinel', r, at(1), now), null);
  r = judge(r, items(20, 3), now + 25 * H);
  assert.match(trouble('sentinel', r, at(0), now + 25 * H).what, /資料突然變少/);
  assert.equal(judge(r, items(20, 19), now + 26 * H).drop, undefined);
});

test('after two weeks the smaller amount becomes the new normal', () => {
  const r = judge({ usual: { priceJpy: 1 }, dropSince: at(0) }, items(20, 3), now + 15 * 24 * H);
  assert.equal(r.drop, undefined);
  assert.equal(r.usual.priceJpy, 0.15);
});

test('a handful of items says nothing about a source', () => {
  assert.equal(judge({ usual: { priceJpy: 1 } }, items(5, 0), now).drop, undefined);
});

test('failing sources are reported after a day, unread ones after two', () => {
  assert.equal(trouble('sentinel', { failingSince: at(5), error: 'x' }, at(9), now), null);
  assert.match(trouble('sentinel', { failingSince: at(30), error: 'HTTP 500' }, at(31), now).what, /HTTP 500/);
  assert.match(trouble('sentinel', {}, at(50), now).what, /48 小時/);
  assert.match(trouble('sentinel', {}, undefined, now).what, /48 小時/);
  // A failed Good Smile scrape fails the whole run, which has its own issue.
  assert.equal(trouble('gsc', { failingSince: at(99), error: 'x' }, at(99), now), null);
});
