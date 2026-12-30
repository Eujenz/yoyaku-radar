import assert from 'node:assert';
import { test } from 'node:test';

// The modules expect a browser; these few names are all they touch when loaded.
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
globalThis.window = { addEventListener() {} };
globalThis.document = { dispatchEvent() {} };
globalThis.CustomEvent ??= class {};

const { card, countGroups, daysLeft, isOpen, timing } = await import('../site/client/card.js');
const { emptyState, readState, select, writeState } = await import('../site/client/browse.js');
const { fold, tokens, hits } = await import('../site/client/data.js');
const { calendar, packShare, readShare } = await import('../site/client/cabinet.js');
const { cleanFav } = await import('../site/client/store.js');

const now = Date.parse('2027-01-05T16:00:00Z'); // 01:00 on 6 January in Japan

test('deadlines are Japanese calendar dates, or the exact time when it is known', () => {
  assert.equal(daysLeft('2027-01-06', '', now), 0);
  assert.equal(timing({ e: '2027-01-06' }, now).text, '今天截止');
  assert.equal(isOpen({ e: '2027-01-05' }, now), false);
  assert.equal(isOpen({ e: '2027-01-06', a: '2027-01-06T00:30:00+09:00' }, now), false);
  assert.equal(isOpen({ e: '' }, now), true);
});

test('product names are escaped', () => {
  assert.doesNotMatch(card({ id: 'a-1', n: '<img src=x onerror=alert(1)>', t: '', p: 1 }, { now }), /<img src=x/);
});

test('filters survive a round trip through the address', () => {
  const s = { ...emptyState(), type: ['scale', 'chibi'], q: '初音', sort: 'low' };
  assert.deepEqual(readState(writeState(s)), s);
});

test('filters combine: any within a group, all across groups', () => {
  const make = (id, ty, wk, p) => ({ id, n: id, ty, wk, mk: 'm', ln: '', p, e: '2027-01-20', a: '', x: '', m: '', s: '', k: fold(id) });
  const list = [make('a', 'scale', 'w1', 300), make('b', 'chibi', 'w1', 100), make('c', 'kit', 'w1', 200), make('d', 'scale', 'w2', 50)];
  const out = select(list, { ...emptyState(), type: ['scale', 'chibi'], work: ['w1'], sort: 'low' }, { now, favs: {} });
  assert.deepEqual(out.map((i) => i.id), ['b', 'a']);
  assert.equal(countGroups(list, 'end', now), null); // short lists carry no headings
});

test('search ignores width, case and kana type', () => {
  assert.ok(hits(fold('ＦＩＧＭＡ 初音ミク'), tokens('figma ミク')));
});

test('a shared cabinet comes back as it was, and nonsense is dropped', () => {
  const favs = { 'gsc-1': { st: 'pre', q: 2 }, 'alter-9': {} };
  assert.deepEqual(readShare(packShare(favs)), favs);
  assert.deepEqual(readShare('<script>~pre,ok-1~zzz~-4'), { 'ok-1': {} });
});

test('entries from a backup file are made safe', () => {
  const f = cleanFav('x-1', { n: 'a', t: 'javascript:alert(1)', u: 'https://evil.example/', st: 'boss', q: 1e9, no: 'n'.repeat(999) });
  assert.equal(f.t, ''); assert.equal(f.u, '/item/x-1/'); assert.equal(f.st, ''); assert.equal(f.q, 99); assert.equal(f.no.length, 300);
});

test('the calendar holds wanted products with an open deadline only', () => {
  const c = calendar({ a: { n: 'A, B', e: '2999-01-01' }, b: { n: 'B', e: '2999-01-01', st: 'pre' }, c: { n: 'C', e: '2020-01-01' } }, 'https://yoyaku.fans');
  assert.equal(c.n, 1);
  assert.match(c.text, /SUMMARY:預購截止：A\\, B/);
});
