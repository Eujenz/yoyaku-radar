// The product card, shared by the build (server-rendered lists) and the browser (filtered lists, the cabinet),
// so a card looks the same wherever it was made. Everything works on a "piece", the short form of a product:
//   id, n name, t thumbnail, p price in yen, e deadline (YYYY-MM-DD, Japan), a closing time (ISO), s first seen,
//   o day preorders open, m release month (YYYY-MM), x status ('' = open for preorder), ty type key, tn type or
//   line name, w work name, wj the work name is Japanese, sc scale, h height in mm, re rerelease, bo bonus,
//   sh data from a shop.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ESC[c]);
export const yen = (n) => `¥${Number(n).toLocaleString('en-US')}`;
// Icons live in one file (site/icons.svg); its address is set once by the build and once by the browser.
let sprite = '';
export const setSprite = (url) => { sprite = url; };
export const icon = (id) => `<svg aria-hidden="true"><use href="${sprite}#${id}"/></svg>`;

const DAY = 864e5;
const WD = '日一二三四五六';
// Deadlines are Japan-time calendar dates.
export const jstDay = (now = Date.now()) => Math.floor((now + 9 * 36e5) / DAY);
export const jstDate = (now = Date.now()) => new Date(now + 9 * 36e5).toISOString().slice(0, 10);
const dayOf = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
export function daysLeft(end, at, now = Date.now()) {
  if (!end) return null;
  if (at && now >= Date.parse(at)) return -1;
  return dayOf(end) - jstDay(now);
}
export const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const mdw = (d) => `${md(d)}（${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;
export const ym = (m) => `${Number(m.slice(0, 4))}/${Number(m.slice(5))}`;
export const ymLong = (m) => `${Number(m.slice(0, 4))} 年 ${Number(m.slice(5))} 月`;

export const OFF = { announced: '新品預告', closed: '預購已截止', delisted: '店家已下架', unknown: '暫無最新資料' };
export const isOpen = (i, now) => {
  const d = daysLeft(i.e, i.a, now);
  return !OFF[i.x] && (d === null || d >= 0);
};
// What the shelf rail says about time: { cls, text, date }. `date` is the smaller part, left out where there is little room.
export function timing(i, now) {
  if (i.x === 'announced') return i.o ? { cls: '', text: `${md(i.o)} 開放預購` } : i.m ? { cls: 'none', text: ym(i.m), date: i.re ? '再販' : '發售' } : { cls: 'none', text: '發售日未定' };
  if (OFF[i.x]) return { cls: 'closed', text: OFF[i.x] };
  const d = daysLeft(i.e, i.a, now);
  if (d === null) return { cls: 'none', text: '截止未標示' };
  if (d < 0) return { cls: 'closed', text: '預購已截止' };
  return { cls: d <= 3 ? 'urgent' : d <= 7 ? 'soon' : '', text: d === 0 ? '今天截止' : d === 1 ? '明天截止' : `剩 ${d} 天`, date: md(i.e) };
}
export const sizeText = (i) => [i.sc, i.h && `${i.h / 10} cm`].filter(Boolean).join('・');
export const pathOf = (id) => `/item/${id}/`;

// The photo in its niche. Without one, an unpainted silhouette of that kind of product stands there instead.
// `fitPhoto` in app.js deals with photos that are not square.
export function photo(i, { eager = false, alt = '' } = {}) {
  if (!i.t) return `<span class="case-img empty">${icon(`t-${esc(i.ty || 'figure')}`)}</span>`;
  return `<span class="case-img"><img src="${esc(i.t)}" alt="${esc(alt)}" width="300" height="300"${eager ? '' : ' loading="lazy"'} decoding="async" referrerpolicy="no-referrer" data-ty="${esc(i.ty || '')}"></span>`;
}
// What the browser needs to remember a product without asking the server again.
export const dataAttrs = (i) =>
  `data-id="${esc(i.id)}"${['p', 'e', 'a', 's', 'm', 'ty', 'x'].map((k) => (i[k] ? ` data-${k}="${esc(i[k])}"` : '')).join('')}`;

// below: extra HTML under the text (the cabinet puts its controls there).
// st: the visitor has preordered or received it, so the shelf rail shows when it ships instead of the deadline.
export function card(i, { base = '', now, below = '', saved = false, st = '' } = {}) {
  const when = st ? { cls: 'none', text: i.m ? ym(i.m) : '出貨月份未定', date: i.m ? '出貨' : '' } : timing(i, now);
  const tags = [i.x === 'announced' && '預告', i.sh && '店家資料', i.re && '再販', i.bo && '特典'].filter(Boolean);
  const month = i.m && i.x !== 'announced' ? `${ym(i.m)} ${i.sh ? '出貨' : i.re ? '再販' : '發售'}` : '';
  const kind = [i.tn, sizeText(i)].filter(Boolean).join(' ');
  return `<li class="case" ${dataAttrs(i)}><a class="case-link" href="${base}${pathOf(i.id)}">${photo(i)}${tags.length ? `<span class="case-tags">${tags.map((t) => `<span>${t}</span>`).join('')}</span>` : ''}<span class="rail"><span class="when ${when.cls}"${i.e && !i.x && !st ? ' data-when' : ''}>${when.text}${when.date ? `<small>${when.date}</small>` : ''}</span>${i.p ? `<span class="rail-price">${yen(i.p)}</span>` : ''}</span><span class="case-text">${i.w ? `<span class="case-work"${i.wj ? ' lang="ja"' : ''}>${esc(i.w)}</span>` : ''}<span class="case-name" lang="ja">${esc(i.n)}</span><span class="case-meta">${kind ? `<span class="kind">${esc(kind)}</span>` : ''}${month ? `<span>${month}</span>` : ''}</span></span></a><button class="fav" type="button" aria-pressed="${saved}" aria-label="放進我的展示櫃：${esc(i.n)}">${icon('heart')}</button>${below}</li>`;
}

// Longer lists sorted by deadline or by month carry headings, so the eye can jump.
const PERIODS = [[3, '3 天內截止'], [7, '4 到 7 天內截止'], [14, '8 到 14 天內截止'], [30, '15 到 30 天內截止'], [Infinity, '30 天後才截止']];
export function groupKey(i, sort, now) {
  if (sort === 'month') return i.m || 'none';
  if (i.x) return i.x;
  const d = daysLeft(i.e, i.a, now);
  return d === null ? 'none' : String(PERIODS.findIndex(([n]) => d <= n));
}
export function groupTitle(key, sort) {
  if (sort === 'month') return key === 'none' ? '月份未公布' : ymLong(key);
  return key === 'none' ? '截止日未標示' : key === 'announced' ? '新品預告，還沒開放預購' : PERIODS[key]?.[1] || OFF[key];
}
// cards for one screenful. counts: Map of group key -> how many in the whole list; last: the key shown before this batch.
export function cards(list, { sort, counts, last = null, ...opts } = {}) {
  let html = '';
  for (const i of list) {
    const key = counts ? groupKey(i, sort, opts.now) : null;
    if (key && key !== last) {
      html += `<li class="shelf-head"><h2>${groupTitle(key, sort)}</h2><span>${counts.get(key) ?? ''} 件</span></li>`;
      last = key;
    }
    html += card(i, opts);
  }
  return html;
}
export function countGroups(list, sort, now) {
  if ((sort !== 'end' && sort !== 'month') || list.length < 18) return null;
  const m = new Map();
  for (const i of list) {
    const k = groupKey(i, sort, now);
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

// Orders. Pieces without the value being sorted by always come last; within a date, pieces with a photo first.
const last = (v, dir) => (v ? v : dir > 0 ? '\uffff' : '');
const byText = (k, dir) => (a, b) => (last(a[k], dir) < last(b[k], dir) ? -dir : last(a[k], dir) > last(b[k], dir) ? dir : 0);
const pictured = (a, b) => (a.t ? 0 : 1) - (b.t ? 0 : 1);
export const SORTS = {
  end: ['截止日近到遠', (a, b) => (a.x === 'announced' ? 1 : 0) - (b.x === 'announced' ? 1 : 0) || byText('e', 1)(a, b) || pictured(a, b) || (b.p || 0) - (a.p || 0)],
  new: ['最新上架', (a, b) => byText('s', -1)(a, b) || pictured(a, b)],
  month: ['出貨月份近到遠', (a, b) => byText('m', 1)(a, b) || pictured(a, b) || (b.p || 0) - (a.p || 0)],
  low: ['價格低到高', (a, b) => (a.p || 1e12) - (b.p || 1e12)],
  high: ['價格高到低', (a, b) => (b.p || 0) - (a.p || 0)],
};
