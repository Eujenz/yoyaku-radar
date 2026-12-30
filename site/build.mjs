// Static site generator. Reads data/items.json, writes dist/. No dependencies.
import { readFile, writeFile, mkdir, rm, copyFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE, SOURCES, SHOP_MAKERS, NOT_COVERED, PARTNERS } from './config.mjs';
import { cabinetPrompt, weeklyPrompt } from './muse.mjs';
import { TYPES, typeName, typeOf, lineOf, makeWorks } from './taxonomy.mjs';
// The product card, the filter panel and the product index are shared with the browser (site/client/).
import { card, cards, countGroups, dataAttrs, esc, icon, pathOf, photo as thumb, setSprite, sizeText, SORTS, timing, yen } from './client/card.js';
import { fold, pack, unpack } from './client/data.js';
import { emptyState, namesOf, PAGE_SIZE, panel, select } from './client/browse.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = `${ROOT}/dist`;
const data = JSON.parse(await readFile(`${ROOT}/data/items.json`, 'utf8'));
const HEALTH = JSON.parse(await readFile(`${ROOT}/data/health.json`, 'utf8').catch(() => '{}'));

// ---------- dates (everything is a Japan-time calendar date) ----------
const TODAY = process.env.BUILD_DATE || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const UPDATED = data.updatedAt;
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const dayNum = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 864e5);
const daysLeft = (d) => dayNum(d) - dayNum(TODAY);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fmtDate = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return `${y}/${m}/${dd}（${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;
};
const shortDate = (d) => {
  const [, m, dd] = d.split('-').map(Number);
  return `${m}/${dd}（${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;
};
const fmtLong = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return `${y} 年 ${m} 月 ${dd} 日`;
};
// "23:59（台灣時間 22:59）" from an ISO time in +09:00
const fmtTime = (iso) => {
  const [h, m] = iso.slice(11, 16).split(':').map(Number);
  const tw = (h + 23) % 24;
  return `日本時間 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}（台灣時間 ${h === 0 ? '前一天 ' : ''}${String(tw).padStart(2, '0')}:${String(m).padStart(2, '0')}）`;
};
const fmtMonth = (ym) => `${Number(ym.slice(0, 4))} 年 ${Number(ym.slice(5))} 月`;
const updatedText = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(UPDATED));

// ---------- helpers ----------
const href = (path) => SITE.base + encodeURI(path);
const abs = (path) => SITE.url + encodeURI(path);
const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
// Page addresses. Names are always handed in in the same order, so an address does not change from day to day.
function slugger() {
  const slugs = new Map(), used = new Set();
  return (name) => {
    if (slugs.has(name)) return slugs.get(name);
    let s = name.normalize('NFKC').toLowerCase()
      .replace(/[\s/\\?#%&:;"'<>|*.,!()[\]{}「」『』【】・、。~〜+=@^`]+/g, '-')
      .replace(/^-+|-+$/g, '').slice(0, 40);
    if (!s) s = createHash('sha1').update(name).digest('hex').slice(0, 8);
    let candidate = s;
    for (let n = 2; used.has(candidate); n++) candidate = `${s}-${n}`;
    used.add(candidate);
    slugs.set(name, candidate);
    return candidate;
  };
}

// ---------- Traditional Chinese names ----------
const ALIASES = JSON.parse(await readFile(`${ROOT}/data/aliases.json`, 'utf8'));
const zhSeries = (name) => ALIASES.series[name] || null;
const zhCategory = (name) => ALIASES.category[name?.trim()] || null;
// "蔚藍檔案（ブルーアーカイブ）" when a Chinese name is known, otherwise the Japanese name alone.
const both = (name, zh) => (zh && zh !== name ? `${zh}（${name}）` : name);

// ---------- editorial features (data/features/<item id>.json), written by hand, reviewed by the owner ----------
const FEATURES = new Map();
for (const f of (await readdir(`${ROOT}/data/features`).catch(() => [])).filter((f) => f.endsWith('.json'))) {
  const feat = JSON.parse(await readFile(`${ROOT}/data/features/${f}`, 'utf8'));
  FEATURES.set(feat.id, feat);
}

// ---------- model ----------
const NOW = process.env.BUILD_DATE ? Date.parse(`${TODAY}T00:00:00+09:00`) : Date.now();
// Items already listed when tracking began have no meaningful "first seen" date.
const SEED = {};
for (const i of data.items) if (!(SEED[i.source] <= i.firstSeen)) SEED[i.source] = i.firstSeen;
const startOf = (i) => i.preorderStart || (i.firstSeen > SEED[i.source] ? i.firstSeen : null);
// Scale and real height, read from the official spec line ("1/7スケール・全高：約243mm"). Null when not stated.
function measure(i) {
  const spec = (i.spec || '').normalize('NFKC');
  const h = spec.match(/(?:全高|頭頂高|高さ)[^0-9]{0,8}([\d.]+)\s*(mm|cm)/);
  const height = h ? Math.round(Number(h[1]) * (h[2] === 'cm' ? 10 : 1)) : null;
  const scale = `${spec} ${i.name.normalize('NFKC')}`.match(/(?<![\d/.])1\/\d{1,4}(?![\d/])/)?.[0] || null;
  return { height: height >= 20 && height <= 1200 ? height : null, scale };
}
// The same product can be on its maker's site and in another official shop: keep one entry, Good Smile first,
// then the one with a deadline. A source that has not been read for 10 days is dropped rather than shown as current.
const nameKey = (i) => i.name.normalize('NFKC').toLowerCase().replace(/【[^】]*】|[\s・/／'"「」『』()\-–—―!！?？:：]/g, '');
const rank = (i) => (i.status !== 'open' ? 4 : 0) + (i.source === 'gsc' ? 0 : SOURCES[i.source]?.shop ? 3.5 : i.preorderEnd ? 1 : i.stage === 'announced' ? 3 : 2);
const bestByName = new Map();
for (const i of data.items) {
  const k = nameKey(i);
  if (!bestByName.has(k) || rank(i) < rank(bestByName.get(k))) bestByName.set(k, i);
}
const fresh = (i) => i.source === 'gsc' || NOW - Date.parse(data.sourceUpdatedAt?.[i.source] || 0) < 10 * 864e5;
// A shop may only fill gaps: anything an official source already lists (same JAN) stays official.
const officialJan = new Set(data.items.filter((i) => i.jan && fresh(i) && !SOURCES[i.source]?.shop).map((i) => i.jan));
const listed = data.items.filter((i) => fresh(i) && !(SOURCES[i.source]?.shop && officialJan.has(i.jan)) && (i.source === bestByName.get(nameKey(i)).source || rank(i) >= 4));
const OFFICIAL = Object.values(SOURCES).filter((v) => !v.shop).length;

// Who makes it: one entry per maker (data/makers.json), because sources spell the same maker differently and
// some sources sell other makers' products.
const MAKERS = JSON.parse(await readFile(`${ROOT}/data/makers.json`, 'utf8')).makers;
const makerSlug = slugger();
MAKERS.forEach((m) => makerSlug(m.key));
const makerBySource = new Map(MAKERS.filter((m) => m.bySource).map((m) => [m.bySource, m]));
const makerByName = new Map(MAKERS.flatMap((m) => m.match.map((n) => [n, m])));
for (const n of [...new Set(data.items.map((i) => i.maker).filter(Boolean))].sort()) if (!makerByName.has(n)) makerByName.set(n, { key: makerSlug(n), name: n, match: [n] });
const makerOf = (i) => makerBySource.get(i.source) || makerByName.get(i.maker) || null;

// Which work it is from (data/works.json and data/aliases.json), what kind of thing it is, and its product line.
const workOf = makeWorks(JSON.parse(await readFile(`${ROOT}/data/works.json`, 'utf8')), ALIASES.series, data.items);
const THIS_MONTH = TODAY.slice(0, 7);
const items = listed.map((raw) => {
  const i = { ...raw, series: raw.series === 'なし' ? null : raw.series, ...measure(raw) };
  const left = i.preorderEnd ? daysLeft(i.preorderEnd) : null;
  // Announcement-only sources (stage 'announced') publish a release month and price but no preorder window,
  // so they are never counted as open preorders.
  const announced = i.stage === 'announced';
  const open = !announced && i.status === 'open' && (i.preorderEndAt ? NOW < Date.parse(i.preorderEndAt) : left === null || left >= 0);
  const status = announced && i.status === 'open' ? 'announced' : i.status === 'delisted' ? 'delisted' : open ? 'open' : 'closed';
  return {
    ...i, left, open, announced, status, delisted: status === 'delisted', shop: !!SOURCES[i.source]?.shop, path: pathOf(i.id),
    type: typeOf(i), line: lineOf(i), work: workOf(i), mk: makerOf(i), start: startOf(i),
    // A month that is over says nothing about a product that can still be preordered.
    month: i.releaseMonth && (i.releaseMonth >= THIS_MONTH || !(open || announced)) ? i.releaseMonth : null,
  };
});
const byDeadline = (a, b) => (a.preorderEnd || '9999').localeCompare(b.preorderEnd || '9999') || a.name.localeCompare(b.name, 'ja');
const open = items.filter((i) => i.open);
const upcoming = items.filter((i) => i.status === 'announced')
  .sort((a, b) => (a.month || '9999').localeCompare(b.month || '9999') || a.name.localeCompare(b.name, 'ja'));
const dated = open.filter((i) => i.preorderEnd).sort(byDeadline);
const undated = open.filter((i) => !i.preorderEnd).sort(byDeadline);
const closingSoon = dated.filter((i) => i.left <= 7);
const newest = open.filter((i) => i.start).sort((a, b) => b.start.localeCompare(a.start) || byDeadline(a, b));
const recent = newest.filter((i) => daysLeft(i.start) >= -14);

// Pages that gather products: kinds, works, product lines, makers. Each lists open preorders first, then announcements.
const catalog = [...open, ...upcoming];
const gather = (value) => {
  const map = new Map();
  for (const i of catalog) {
    const v = value(i);
    if (!v) continue;
    if (!map.has(v)) map.set(v, []);
    map.get(v).push(i);
  }
  return map;
};
const group = (list, rest) => ({ ...rest, list, open: list.filter((i) => i.open), next: list.filter((i) => i.open && i.preorderEnd).sort(byDeadline)[0] || null });
const bySize = (a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, 'ja');
const workSlug = slugger(), lineSlug = slugger();
const works = [...gather((i) => i.work)].sort((a, b) => (a[0].ja < b[0].ja ? -1 : 1))
  .map(([w, list]) => { const key = workSlug(w.ja); return group(list, { key, name: w.zh || w.ja, ja: w.ja, zh: w.zh, words: w.words, full: both(w.ja, w.zh), path: `/series/${key}/`, follow: `work:${key}` }); }).sort(bySize);
const lines = [...gather((i) => i.line)].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  .map(([n, list]) => { const key = lineSlug(n); return group(list, { key, name: zhCategory(n) || n, ja: n, zh: zhCategory(n), words: '', full: both(n, zhCategory(n)), path: `/category/${key}/`, follow: `line:${key}` }); }).sort(bySize);
const makers = [...gather((i) => i.mk)]
  .map(([m, list]) => group(list, { key: m.key, name: m.zh ? `${m.zh} ${m.name}` : m.name, ja: m.name, zh: m.zh, words: [m.words, ...m.match].join(' '), full: m.zh ? `${m.zh} ${m.name}` : m.name, path: `/makers/${m.key}/`, follow: `maker:${m.key}` })).sort(bySize);
const types = TYPES.map((t) => group(catalog.filter((i) => i.type === t.key), { key: t.key, name: t.zh, ja: t.zh, zh: t.zh, words: '', full: t.zh, note: t.note, path: `/type/${t.key}/`, follow: `type:${t.key}` })).filter((t) => t.list.length);
const byKey = (list, value) => new Map(list.map((g) => [value(g), g]));
const workPage = byKey(works, (g) => g.ja), linePage = byKey(lines, (g) => g.ja), makerPage = byKey(makers, (g) => g.key), typePage = byKey(types, (g) => g.key);

// ---------- the short form of a product (see site/client/card.js) and the index the browser filters ----------
const ICONS = `${href('/assets/icons.svg')}?v=${createHash('sha1').update(await readFile(`${ROOT}/site/icons.svg`)).digest('hex').slice(0, 8)}`;
setSprite(ICONS);
// Card titles drop the 【再販】 prefix (it becomes a tag); item pages keep the official name.
const shortName = (i) => i.name.replace(/^【[^】]*(?:再販|受注)】\s*/, '');
const piece = (i) => ({
  id: i.id, n: shortName(i), t: i.thumb || i.image || '', p: i.priceJpy || 0, e: i.preorderEnd || '', a: i.preorderEndAt || '', s: i.start || '', o: i.announced && i.preorderStart > TODAY ? i.preorderStart : '',
  m: i.month || '', x: i.status === 'open' ? '' : i.status, ty: i.type, tn: i.line ? zhCategory(i.line) || i.line : typeName(i.type), w: i.work ? i.work.zh || i.work.ja : i.series || '', wj: !i.work?.zh,
  sc: i.scale || '', h: i.height || 0, re: i.isRerelease, bo: !!i.bonus, sh: i.shop,
  wk: i.work && workPage.get(i.work.ja)?.key, ln: i.line && linePage.get(i.line)?.key, mk: i.mk && i.mk.key,
});
const dictionary = (list) => list.map((g) => [g.key, g.ja, g.zh && g.zh !== g.ja ? g.zh : '', g.words || '']);
const INDEX = pack(catalog.map(piece), { types: types.map((t) => [t.key, t.name]), works: dictionary(works), lines: dictionary(lines), makers: makers.map((g) => [g.key, g.ja, g.zh ? g.name : '', g.words]) });
const BROWSE = unpack(JSON.parse(JSON.stringify(INDEX))); // exactly what the browser will see
const NAMES = namesOf(BROWSE);
const inBrowse = new Map(BROWSE.items.map((i) => [i.id, i]));

// ---------- components ----------
const shelf = (list, cls = '') => `<ul class="shelf${cls}">${cards(list.map(piece), { base: SITE.base, now: NOW })}</ul>`;
const when = (i) => { const w = timing(piece(i), NOW); return `<span class="when ${w.cls}"${i.open && i.preorderEnd ? ' data-when' : ''}>${w.text}${w.date ? `<small>${w.date}</small>` : ''}</span>`; };
const largePhoto = (i, { priority = false } = {}) => (i.image || i.thumb
  ? `<span class="case-img"><img src="${esc(i.image || i.thumb)}" alt="${esc(i.name)}" width="${i.image ? 750 : 300}" height="${i.image ? 938 : 300}"${priority ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async" referrerpolicy="no-referrer" data-ty="${i.type}"></span>`
  : thumb(piece(i)));
// Hosts outside a card (the product page, the front case) carry their short form as JSON for the cabinet button.
const pieceAttrs = (i) => { const p = piece(i); return `${dataAttrs(p)} data-piece="${esc(JSON.stringify(Object.fromEntries(['id', 'n', 't', 'p', 'e', 'a', 'x', 'm', 'ty', 'tn', 'w', 'wj', 'sc', 'h', 're', 'bo', 'sh'].filter((k) => p[k]).map((k) => [k, p[k]]))))}"`; };
const clock = (i) =>
  i.open && i.preorderEndAt
    ? `<div class="clock" data-at="${i.preorderEndAt}" role="timer" aria-label="距離預購截止"><div><b>${i.left}</b><span>天</span></div><div><b>--</b><span>時</span></div><div><b>--</b><span>分</span></div><div><b>--</b><span>秒</span></div></div>`
    : '';
const itemList = (list, name) => ({
  '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: list.length,
  itemListElement: list.slice(0, 100).map((i, n) => ({ '@type': 'ListItem', position: n + 1, url: abs(i.path), name: i.name })),
});
const crumbs = (trail) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, path], n) => ({ '@type': 'ListItem', position: n + 1, name, item: abs(path) })),
});
const crumbNav = (trail) =>
  `<nav class="crumbs" aria-label="麵包屑">${trail.map(([name, path], n) => (n < trail.length - 1 ? `<a href="${href(path)}">${esc(name)}</a>` : `<span>${esc(name)}</span>`)).join(' › ')}</nav>`;

// The ways to look at the preorder list, shown on top of each of them.
const VIEWS = [['/closing/', '全部'], ['/week/', '本週截止'], ['/new/', '新上架'], ['/rerelease/', '再販'], ['/bonus/', '有特典'], ['/upcoming/', '新品預告']];
const views = (current) => `<nav class="tabs" aria-label="預購清單">${VIEWS.map(([p, t]) => `<a href="${href(p)}"${p === current ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
const kinds = (current) => `<nav class="kinds" aria-label="依種類看">${types.map((t) => `<a href="${href(t.path)}"${t.key === current ? ' aria-current="page"' : ''}>${icon(`t-${t.key}`)}<span>${t.name}</span><small>${t.list.length}</small></a>`).join('')}</nav>`;
const followButton = (g) => `<button class="follow" type="button" aria-pressed="false" data-follow="${esc(g.follow)}" data-name="${esc(g.name)}" hidden>${icon('bell')}<span>追蹤「${esc(g.name)}」的新品</span></button>`;

// A list the visitor can filter and sort. The page carries the first products and the filter panel; the browser takes
// over from there with the same code (site/client/browse.js). Short lists are shown whole, without tools.
function listing(pool, { base = {}, sort = 'end', defaults = {}, since = '', find = '在這份清單裡找' } = {}) {
  const all = pool.map((i) => inBrowse.get(i.id));
  const state = { ...emptyState(), ...defaults };
  const list = select(all, state, { sort, now: NOW });
  const counts = countGroups(list, sort, NOW);
  const first = `<ul class="shelf">${cards(list.slice(0, all.length < 12 ? list.length : PAGE_SIZE), { base: SITE.base, now: NOW, sort, counts })}</ul>`;
  if (all.length < 12) return first;
  const json = (o) => esc(JSON.stringify(o));
  const left = list.length - PAGE_SIZE;
  return `<div class="browse" data-base="${json(base)}" data-default="${json(defaults)}" data-sort="${sort}" data-day="${TODAY}"${since ? ` data-since="${since}"` : ''}>
<aside class="facets" aria-label="篩選條件"><form><div class="facet-q">${icon('search')}<input type="search" name="in-list" autocomplete="off" placeholder="${esc(find)}" aria-label="${esc(find)}"></div>
<div class="facet-list">${panel(all, state, { names: NAMES, hide: Object.keys(base), sort, now: NOW })}</div></form></aside>
<div class="browse-main">
<div class="browse-bar"><p class="browse-count" aria-live="polite"><b>${list.length.toLocaleString('en-US')}</b> 件</p><button type="button" class="browse-open js-open-filters">${icon('filter')}篩選<b class="js-filter-n" hidden></b></button><label class="browse-sort"><span>排序</span><select>${Object.entries(SORTS).map(([k, [t]]) => `<option value="${k}"${k === sort ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
<div class="browse-active" hidden></div>
${first}
<div class="browse-more"${left > 0 ? '' : ' hidden'}><p>已顯示 ${Math.min(PAGE_SIZE, list.length)} 件，共 ${list.length.toLocaleString('en-US')} 件</p><button type="button" class="btn">再看 ${Math.min(PAGE_SIZE, Math.max(left, 0))} 件</button></div>
${left > 0 ? `<noscript><p class="note">你的瀏覽器沒有開啟 JavaScript，這裡只顯示前 ${PAGE_SIZE} 件。全部商品請看<a href="${href('/closing/all/')}">文字清單</a>。</p></noscript>` : ''}
</div></div>`;
}
const filterSheet = () => `<dialog id="filter-sheet" class="sheet-dialog" aria-labelledby="filter-h"><div class="sheet-head"><h2 id="filter-h">篩選</h2><button type="button" class="js-close" aria-label="關閉">${icon('close')}</button></div><div class="sheet-body"></div><div class="sheet-foot"><button type="button" class="js-clear plain">全部清除</button><button type="button" class="btn js-apply js-close">看結果</button></div></dialog>`;

// ---------- what goes on the home page ----------
// Popular works and complete figures first; dear statues, clothing and swimsuit pieces stay in the lists, because the
// home page is the first thing every visitor sees. At most one per work, and not all of one kind.
// (Original characters without a franchise are left out as well: many are adult designs, and the name does not say so.)
const REVEALING = /水着|バニー|下着|ランジェリー|ビキニ|Relax|入浴|温泉|湯けむり/;
const PULL = { scale: 3, chibi: 2.6, figure: 2.4, action: 2.2, mecha: 2, statue: 1.6, doll: 1.5, plush: 1.3, kit: 1, trading: 0.6, vehicle: 0.5, prize: 0 };
const popular = (i) => (i.work ? Math.min(2, Math.log10(workPage.get(i.work.ja)?.list.length || 1)) + (i.work.zh ? 1 : 0) : 0);
const presentable = (i) => (i.thumb || i.image) && i.type !== 'goods' && !(i.priceJpy > 100000) && !REVEALING.test(i.name) && i.work?.ja !== 'オリジナル';
const appeal = (i) => (PULL[i.type] || 0) + popular(i);
function variety(list, n, { perKind = Math.ceil(n / 3), not = [] } = {}) {
  const seen = new Set(not.map((i) => i.work)), kind = {}, out = [];
  for (const i of list.filter((x) => presentable(x) && !not.includes(x)).sort((a, b) => appeal(b) - appeal(a) || (b.priceJpy || 0) - (a.priceJpy || 0))) {
    if ((i.work && seen.has(i.work)) || (kind[i.type] || 0) >= perKind) continue;
    seen.add(i.work); kind[i.type] = (kind[i.type] || 0) + 1;
    out.push(i);
    if (out.length === n) break;
  }
  return out;
}
// Photo, name and count of a work, product line or maker. Each tile takes a photo no other tile has used.
const used = new Set();
const face = (i) => (presentable(i) ? 10 : 0) + (i.type === 'chibi' ? 4 : PULL[i.type] || 0); // chibi photos show a face at any size
function tile(g, { lang } = {}) {
  const pics = g.list.filter((i) => i.thumb || i.image).sort((a, b) => face(b) - face(a));
  const pic = pics.find((i) => !used.has(i.id)) || pics[0];
  if (pic) used.add(pic.id);
  return `<li data-k="${esc(fold(`${g.ja} ${g.zh || ''} ${g.words || ''}`))}"><a class="tile" href="${href(g.path)}">${pic ? thumb(piece(pic)) : thumb({ ty: g.list[0].type })}<span class="tile-name"${lang && !g.zh ? ` lang="${lang}"` : ''}>${esc(g.name)}</span><small>${g.list.length} 件</small></a></li>`;
}
const row = (g, lang) => `<li data-k="${esc(fold(`${g.ja} ${g.zh || ''} ${g.words || ''}`))}"><a href="${href(g.path)}"><span${lang && !g.zh ? ` lang="${lang}"` : ''}>${esc(g.name)}</span><small>${g.list.length}</small></a></li>`;
const finder = (label, target) => `<p class="finder" hidden>${icon('search')}<input type="search" class="index-find" data-in="${target}" autocomplete="off" placeholder="${label}" aria-label="${label}"></p><p class="note index-none" hidden>找不到，用日文名稱試試，或直接搜尋商品。</p>`;

// Height ruler: this piece next to things of known size, drawn to one scale. Heights are the maker's own figures.
const median = (list) => list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : null;
const SCALE7 = median(items.filter((i) => i.scale === '1/7' && i.type === 'scale' && i.height).map((i) => i.height));
function ruler(i) {
  if (!i.height || ['vehicle', 'goods', 'plush'].includes(i.type)) return '';
  const refs = [
    { h: 86, w: 54, name: '悠遊卡', kind: 'card' },
    { h: 100, name: '一般黏土人', kind: 'chibi' },
    ...(SCALE7 && i.scale !== '1/7' ? [{ h: SCALE7, name: '1/7 模型中位數', kind: 'figure' }] : []),
  ];
  const chibi = i.type === 'chibi' || i.type === 'doll';
  const me = { h: i.height, name: '這一件', kind: chibi ? 'chibi' : 'figure', me: true };
  const all = [...refs.filter((r) => !(chibi && r.kind === 'chibi')), me];
  const top = Math.ceil((Math.max(...all.map((r) => r.h)) * 1.08) / 50) * 50;
  const H = 250, k = H / top, left = 46, slot = 124, W = left + slot * all.length + 8;
  const ticks = [];
  const step = top > 400 ? 100 : 50;
  for (let mm = 0; mm <= top; mm += step) ticks.push(`<line x1="${left - 10}" x2="${W}" y1="${H - mm * k + 16}" y2="${H - mm * k + 16}" class="${mm ? 'r-line' : 'r-base'}"/><text x="${left - 14}" y="${H - mm * k + 20}" text-anchor="end">${mm / 10}</text>`);
  const shape = (r, n) => {
    const h = r.h * k, x = left + slot * n + slot / 2, y = H + 16;
    if (r.kind === 'card') return `<rect x="${x - (r.w * k) / 2}" y="${y - h}" width="${r.w * k}" height="${h}" rx="${3.2 * k}"/>`;
    // Outlines are drawn in a 100-unit-tall box (y = 0 at the top of the head) and scaled to the real height.
    const body = r.kind === 'chibi'
      ? '<path d="M0 0C19 0 30 12 30 30S19 58 7 59.500L12 62 19 80 13.500 82 9 73 11 95H1.500L0 84-1.500 95H-11L-9 73-13.500 82-19 80-12 62-7 59.500C-19 58-30 48-30 30S-19 0 0 0Z"/>'
      : '<path d="M0 0C4.500 0 6.800 3 6.800 7S4.500 14 2.200 14.500V17.500C6 18.500 9 19.500 9.800 23L15 41 16 50 13.500 50.500 11 42 7.500 31 6.500 38C9.500 43 10 48 9 55L6.500 73 6 92 9 95H1.500L1 73 0 57-1 73-3 82-9 91-11 95-14 93-9 80-7.500 70-9 55C-10 48-9.500 43-6.500 38L-7.500 31-12 38-9 47-11.500 48.500-16 38-9.800 23C-9 19.500-6 18.500-2.200 17.500V14.500C-4.500 14-6.800 11-6.800 7S-4.500 0 0 0Z"/>';
    const plate = r.kind === 'chibi' ? 22 : 17;
    return `<g transform="translate(${x.toFixed(1)} ${(y - h).toFixed(1)}) scale(${(h / 100).toFixed(4)})">${body}<path d="M${-plate} 95.500H${plate}V100H${-plate}Z"/></g>`;
  };
  return `<section class="stack size"><h2>擺進櫃子有多大</h2>
<p>官方標示高度約 <strong>${i.height / 10} 公分</strong>${i.scale ? `，${i.scale} 比例` : ''}。下圖依實際高度等比例繪製，單位為公分。</p>
<div class="ruler"><svg viewBox="0 0 ${W} ${H + 62}" role="img" aria-label="${esc(`這一件約 ${i.height / 10} 公分，對照：${all.filter((r) => !r.me).map((r) => `${r.name} ${r.h / 10} 公分`).join('、')}`)}">${ticks.join('')}${all.map((r, n) => `<g class="${r.me ? 'r-me' : 'r-ref'}">${shape(r, n)}<text x="${left + slot * n + slot / 2}" y="${H + 36}" text-anchor="middle">${r.name}</text><text x="${left + slot * n + slot / 2}" y="${H + 54}" text-anchor="middle" class="r-num">${r.h / 10} cm</text></g>`).join('')}</svg></div>
<p class="note">人形為示意輪廓，只有高度依比例。寬度與姿勢請看官方照片，擺放時記得多留一點空間。</p></section>`;
}

// "Spatial photo": the official photo in three depth layers that drift apart as the reader tilts the
// phone or moves the mouse. Back: the photo, softly blurred. Middle: swatch cards. Front: the same photo
// cut to the figure with a silhouette mask (site/masks/, made with an anime segmentation model). Only the
// black-and-white silhouette is stored; the photo itself still loads from the official site.
function spatialPhoto(f, i) {
  const s = f.spatial;
  const img = (cls) => `<img class="${cls}" src="${esc(s.image)}" alt="" decoding="async" referrerpolicy="no-referrer">`;
  return `<figure class="spatial" style="--ar:${s.width}/${s.height};--mask:url('${href(`/assets/masks/${s.mask}`)}')" data-spatial>
<div class="sp-scene">
<div class="sp-layer sp-back">${img('')}</div>
<div class="sp-layer sp-mid">${s.cards.map((c, n) => `<span class="sp-card" style="--c:${esc(f.palette[c].hex)};--n:${n}"><span class="sp-chip"></span><span class="sp-cap"><b>YOYAKU ${String(c + 1).padStart(2, '0')}</b>${esc(f.palette[c].name)} ${esc(f.palette[c].hex.toUpperCase())}</span></span>`).join('')}</div>
<div class="sp-layer sp-front"><div class="sp-cut">${img('')}</div></div>
</div>
<figcaption class="note">空間照片：移動滑鼠或傾斜手機看看<button type="button" class="sp-gyro" hidden>啟用手機傾斜</button></figcaption>
</figure>`;
}

// "Color card" showcase, inspired by colour-swatch outfit videos: the official photo fades from grey
// to colour while swatch cards of the figure's main colours fan out behind it. Colours are sampled by
// hand from the official image; the image itself is still loaded from the official site, not stored.
function colorCard(f, i) {
  const slides = f.spin?.length ? f.spin : [{ image: i.image || i.thumb, label: '', colors: f.palette.map((_, n) => n) }];
  const cycle = slides.length * 4; // seconds: each angle turns in, colours in, then turns away
  return `<figure class="colorcard" style="--cycle:${cycle}s">
<div class="cc-stage" role="img" aria-label="${esc(i.name)} 的 ${slides.length} 個角度與主要配色">
${slides.map((s, k) => `<div class="cc-slide" style="--k:${k}">
${s.colors.map((c, n) => `<span class="cc-swatch" style="--c:${esc(f.palette[c].hex)};--n:${n}"><span class="cc-chip"></span><span class="cc-label"><b>YOYAKU ${String(c + 1).padStart(2, '0')}</b>${esc(f.palette[c].name)}<small>${esc(f.palette[c].hex.toUpperCase())}</small></span></span>`).join('')}
<div class="cc-photo"><img class="cc-grey" src="${esc(s.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><img class="cc-color" src="${esc(s.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>
${s.label ? `<span class="cc-angle">${esc(s.label)}</span>` : ''}
</div>`).join('\n')}
</div>
<figcaption><ul class="cc-legend">${f.palette.map((c) => `<li><span style="background:${esc(c.hex)}"></span>${esc(c.name)}<small>${esc(c.where)}</small></li>`).join('')}</ul>${f.paletteNote ? `<p class="note">${esc(f.paletteNote)}</p>` : ''}</figcaption>
</figure>`;
}

// A hand-written feature: the showcase format that doubles as a sample for future sponsored posts.
function featureBlock(f, i) {
  return `<article class="feature" aria-labelledby="feature-h">
<p class="feature-kicker">Yoyaku 精選</p>
<h2 id="feature-h">${esc(f.headline)}</h2>
<p class="feature-lede">${esc(f.lede)}</p>
${f.spatial ? spatialPhoto(f, i) : ''}
${f.palette ? colorCard(f, i) : ''}
<div class="feature-grid">
<section><h3>看點</h3><ul>${f.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>
<section><h3>購買前要知道</h3><ul>${f.buyNotes.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>
</div>
${f.body.map((p) => `<p>${esc(p)}</p>`).join('\n')}
${f.forWho ? `<p class="feature-who"><b>適合誰</b>${esc(f.forWho)}</p>` : ''}
<p class="note">撰文：${esc(f.author)}・${esc(f.published.replaceAll('-', '/'))}。本文為編輯整理，非廠商業配；商品資訊與圖片來自<a href="${esc(i.url)}" rel="noopener">官方商品頁</a>，以官方公布為準。</p>
</article>`;
}

// ---------- page shell ----------
const hash = (text) => createHash('sha1').update(text).digest('hex').slice(0, 8);
const CSS = await readFile(`${ROOT}/site/style.css`, 'utf8');
// The browser's script is the files in site/client/ joined into one. They share one scope there, so a name may be
// used at the top level of one file only; new Function() stops the build when that rule is broken.
const JS = await (async () => {
  let code = '';
  for (const f of ['card', 'data', 'browse', 'store', 'search', 'cabinet', 'app']) code += (await readFile(`${ROOT}/site/client/${f}.js`, 'utf8')).replace(/^import [^;]+;\n/gm, '').replace(/^export (?=const |let |function |async |class )/gm, '');
  new Function(code);
  return `(() => {\n'use strict';\n${code}\n})();\n`;
})();
const INDEX_JSON = JSON.stringify(INDEX);
const INDEX_URL = `${href('/assets/index.json')}?v=${hash(INDEX_JSON)}`;
const pages = []; // for sitemap
const files = new Map();
const put = (path, body) => files.set(path, body);

const NAV = [['/closing/', '全部預購'], ['/type/', '種類'], ['/series/', '作品'], ['/makers/', '廠商'], ['/upcoming/', '新品預告'], ['/picks/', '精選'], ['/subscribe/', '訂閱提醒']];
const TABS = [['/', 'home', '首頁'], ['/closing/', 'all', '全部預購'], ['/type/', 'kinds', '種類'], ['/series/', 'works', '作品'], ['/cabinet/', 'case', '展示櫃']];
function page({ path, title, description, body, ld = [], index = true, lastmod, noSuffix, image, section = path, bar = '' }) {
  const fullTitle = noSuffix ? title : `${title}｜${SITE.name}`;
  const canonical = abs(path);
  const here = (p) => ((p === '/' ? section === '/' : section.startsWith(p)) ? ' aria-current="page"' : '');
  if (index) pages.push({ path, lastmod: lastmod || UPDATED.slice(0, 10) });
  put(path.endsWith('/') ? `${path}index.html` : path, `<!doctype html>
<html lang="zh-Hant-TW" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
${index ? '' : '<meta name="robots" content="noindex">\n'}<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:locale" content="zh_TW">
${image ? `<meta property="og:image" content="${esc(image)}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
${SITE.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(SITE.googleSiteVerification)}">\n` : ''}<link rel="alternate" type="application/atom+xml" title="${esc(SITE.name)}：新開預購" href="${abs('/feed.xml')}">
<link rel="alternate" type="application/atom+xml" title="${esc(SITE.name)}：7 天內截止" href="${abs('/closing.xml')}">
<link rel="alternate" type="application/json" title="${esc(SITE.name)} 開放資料" href="${abs('/api/preorders.json')}">
<link rel="icon" href="${href('/assets/favicon.svg')}" type="image/svg+xml">
<meta name="theme-color" content="#15181a">
<script>document.documentElement.className='js'</script>
<link rel="stylesheet" href="${href('/assets/fonts.css')}?v=${UPDATED.slice(0, 13).replace(/\D/g, '')}">
<link rel="stylesheet" href="${href('/assets/style.css')}?v=${hash(CSS)}">
${ld.map(jsonLd).join('\n')}
</head>
<body data-base="${SITE.base}" data-site="${SITE.url}" data-icons="${ICONS}" data-index="${INDEX_URL}"${bar ? ' class="has-bar"' : ''}>
<a class="skip" href="#main">跳到主要內容</a>
<header class="site-header"><div class="wrap">
<a class="brand" href="${href('/')}" aria-label="${esc(SITE.name)} 首頁">${esc(SITE.name)}<span>.</span></a>
<nav aria-label="主選單">${NAV.map(([p, t]) => `<a href="${href(p)}"${here(p)}>${t}</a>`).join('')}</nav>
<form class="site-search" role="search" action="${href('/closing/')}" method="get"><label for="q" class="sr">搜尋商品、作品或廠商</label><input id="q" name="q" type="search" autocomplete="off" placeholder="找作品、角色或廠商" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="suggest"><button type="submit" aria-label="搜尋">${icon('search')}</button><ul class="suggest" id="suggest" role="listbox" aria-label="搜尋建議" hidden></ul></form>
<a class="mine" href="${href('/cabinet/')}"${here('/cabinet/')}>${icon('heart')}<span>我的展示櫃</span><b class="count js-fav-count" hidden>0</b></a>
</div></header>
<main class="wrap" id="main">
${body}
</main>
<footer class="site-footer"><div class="wrap">
<p class="footer-brand">${esc(SITE.name)}<span>.</span></p>
<nav aria-label="頁尾"><div><h2>逛展示櫃</h2><a href="${href('/closing/')}">全部預購</a><a href="${href('/week/')}">本週截止</a><a href="${href('/new/')}">新上架</a><a href="${href('/rerelease/')}">再販</a><a href="${href('/bonus/')}">有特典</a><a href="${href('/upcoming/')}">新品預告</a></div>
<div><h2>分類</h2><a href="${href('/type/')}">種類與產品線</a><a href="${href('/series/')}">作品</a><a href="${href('/makers/')}">廠商</a><a href="${href('/picks/')}">精選</a></div>
<div><h2>不錯過截止日</h2><a href="${href('/subscribe/')}">訂閱提醒</a><a href="${href('/calendar.ics')}">行事曆</a><a href="${href('/feed.xml')}">RSS</a>${SITE.threadsUrl ? `<a href="${esc(SITE.threadsUrl)}" rel="me">Threads</a>` : ''}</div>
<div><h2>關於</h2><a href="${href('/about/')}">本站與資料來源</a><a href="${href('/for-agents/')}">給 AI 代理與開發者</a></div></nav>
<div class="footer-notes"><p>資料最後更新：${esc(updatedText)}（台灣時間）。清單上的日期皆為日本時間。價格、截止時間與是否提前結束，請以官方商品頁為準。</p>
<p>本站整理公開的商品資訊並連回來源頁面，不販售商品，與各製造商沒有合作或隸屬關係。商品圖片直接由來源網站載入，圖片、商品名稱與作品名稱的權利屬於各權利人。${SITE.affiliateActive ? '部分店家連結為聯盟行銷連結，你透過連結購買時本站可能獲得分潤，價格不受影響。' : ''}</p></div>
</div></footer>
${bar || `<nav class="tabbar" aria-label="快速選單">${TABS.map(([p, ic, t]) => `<a href="${href(p)}"${here(p)}>${icon(ic)}<span>${t}</span>${p === '/cabinet/' ? '<b class="count js-fav-count" hidden>0</b>' : ''}</a>`).join('')}</nav>`}
${body.includes('class="browse"') ? filterSheet() : ''}
<script src="${href('/assets/app.js')}?v=${hash(JS)}" defer></script>
${SITE.cfAnalyticsToken ? `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${esc(JSON.stringify({ token: SITE.cfAnalyticsToken }))}'></script>\n` : ''}</body>
</html>
`);
}
// GitHub Pages cannot answer with a redirect, so an address that has moved gets a page that forwards at once.
const moved = new Map();
const move = (from, to) => { if (from !== to && !files.has(`${from}index.html`)) moved.set(from, to); };

// ---------- home ----------
const FAQ = [
  ['預購截止日是怎麼來的？', `來自各廠商官方網站公開的預購期間，每件商品都附來源頁面連結。標示「店家資料」的商品沒有官方截止日。本站每天自動檢查數次，官方有變動時會跟著更新。`],
  ['截止日是台灣時間還是日本時間？', '清單上的日期是日本時間。官方有標示截止時刻的商品，商品頁會同時列出日本時間與台灣時間（台灣比日本慢 1 小時），並顯示即時倒數。'],
  ['為什麼有些商品寫「截止日未標示」？', '官方網站列為預購受理中，但沒有公布統一的截止日，由各店家決定何時停止接單，常見於再販商品與部分廠商。建議直接向你要下單的店家確認。'],
  ['「我的展示櫃」是什麼？', '按商品右上角的愛心，就能把它放進你的展示櫃，並標記想買、已預購或已入手。展示櫃會整理截止日，也會估算每個月要付多少。資料只存在你這台裝置的瀏覽器裡，不需要註冊。'],
  ['錯過預購還買得到嗎？', '預購截止後通常只能等再販，或在二手市場購買，價格常比定價高。本站會把再販商品標示出來。'],
  ['你們有賣商品嗎？', '沒有。本站只提供截止日提醒，每件商品都會連到官方商品頁，請在官方或你習慣的店家下單。'],
  ['目前收錄哪些廠商？', `直接讀取 ${OFFICIAL} 個日本與中國的官方網站，包括 ${['gsc', 'tamashii', 'pbandai', 'fnex', 'taito', 'union', 'myethos', 'popmart'].map((k) => SOURCES[k].short).join('、')} 等。蝸之殼、壽屋等沒有官網或官網無法讀取的廠商，則以日本店家的資料補上，並標示為非官方。完整名單見「廠商」頁。`],
];
// Deadlines come in batches (mostly Wednesdays), so the home page is built around the next batch and is never empty.
const batches = [...new Set(dated.map((i) => i.preorderEnd))].map((d) => ({ d, list: dated.filter((i) => i.preorderEnd === d) }));
const nextBatch = closingSoon.length ? { title: '7 天內截止', list: closingSoon, link: href('/week/') }
  : batches[0] ? { title: `下一批截止：${shortDate(batches[0].d)}`, list: batches[0].list, link: `${href('/closing/')}?d=${batches[0].d}` }
    : { title: '開放預購中', list: undated, link: href('/closing/') };
{
  // The front case: standing scale figures suit its tall compartments; the middle one closes soonest.
  const showpiece = (i) => presentable(i) && i.image && /^1\/[4-8]$/.test(i.scale || '') && i.height && i.priceJpy <= 60000 && !/バスト|BOX|セット/.test(i.name);
  const front = [];
  for (const pool of [nextBatch.list.filter(showpiece), dated.filter(showpiece), open.filter((i) => i.image && ['scale', 'figure', 'chibi', 'action'].includes(i.type))])
    if (front.length < 5) front.push(...variety(pool, 5 - front.length, { perKind: 5, not: front }));
  const bay = (i, n) => `<div class="bay${n ? '' : ' bay-main'}" ${pieceAttrs(i)}><a href="${href(i.path)}">${largePhoto(i, { priority: !n })}<span class="nameplate">${i.work ? `<span class="nameplate-sub"${i.work.zh ? '' : ' lang="ja"'}>${esc(i.work.zh || i.work.ja)}</span>` : ''}<span class="nameplate-name" lang="ja">${esc(shortName(i))}</span><span class="nameplate-foot">${when(i)}${i.priceJpy ? `<span>${yen(i.priceJpy)}</span>` : ''}</span></span></a><button class="fav" type="button" aria-pressed="false" aria-label="放進我的展示櫃：${esc(shortName(i))}">${icon('heart')}</button></div>`;
  const soon = variety(nextBatch.list, 12, { not: front });
  const fresh = variety(newest.slice(0, 160), 12, { not: [...front, ...soon] });
  const ahead = variety(upcoming.filter((i) => i.month), 12, { not: [...front, ...soon, ...fresh] }).sort((a, b) => a.month.localeCompare(b.month));
  const newDays = {};
  for (const i of newest) if (daysLeft(i.start) >= -60) newDays[i.start] = (newDays[i.start] || 0) + 1;
  page({
    path: '/', noSuffix: true,
    title: `${SITE.name}｜${SITE.tagline}`,
    description: `整理日本與中國廠商的公仔、模型與周邊預購截止日。目前有 ${open.length} 件商品開放預購，未來 7 天內有 ${closingSoon.length} 件截止。每天自動更新，可依種類、作品與廠商找，也能收藏商品並訂閱提醒。`,
    ld: [
      { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE.name, url: abs('/'), inLanguage: 'zh-Hant-TW', description: SITE.tagline, potentialAction: { '@type': 'SearchAction', target: `${abs('/closing/')}?q={search_term_string}`, 'query-input': 'required name=search_term_string' } },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
      itemList(closingSoon, '7 天內截止的預購'),
    ],
    body: `<section class="hero">
<div class="hero-copy">
<h1>想收的公仔，<br>別等到截止才想起來</h1>
<p class="lede">${open.length.toLocaleString('en-US')} 件開放預購，每天從日本與中國廠商官網更新。喜歡的先放進展示櫃，截止前回來看一眼。</p>
${front[0] ? `<div class="hero-next" ${dataAttrs(piece(front[0]))}><p>「${esc(shortName(front[0]))}」的官方預購</p>${clock(front[0]) || when(front[0])}</div>` : ''}
<div class="actions"><a class="btn" href="${href('/closing/')}">逛全部預購</a><a class="btn ghost" href="${href('/week/')}">本週截止 ${closingSoon.length} 件</a></div>
<p class="since" id="since" data-days="${esc(JSON.stringify(newDays))}" hidden>你 <span></span> 來過之後，<a href="${href('/new/')}">新增了 <b></b>預購</a></p>
</div>
<div class="vitrine">${front.map(bay).join('\n')}</div>
</section>
<section class="stack"><div class="section-head"><h2>你收哪一種</h2><a href="${href('/type/')}">種類與產品線</a></div>${kinds()}</section>
${batches.length ? `<section class="stack"><div class="section-head"><h2>截止日程</h2><a href="${href('/subscribe/')}">加進行事曆</a></div>
<ol class="schedule">${batches.slice(0, 7).map((b) => { const pics = variety(b.list, 3, { perKind: 3 }); return `<li><a href="${href('/closing/')}?d=${b.d}"><span class="sched-date">${shortDate(b.d).replace(/（.*/, '')}</span><span class="sched-day">週${WD[new Date(`${b.d}T00:00:00Z`).getUTCDay()]}・${daysLeft(b.d) === 0 ? '今天' : daysLeft(b.d) === 1 ? '明天' : `剩 ${daysLeft(b.d)} 天`}</span><span class="sched-pics">${pics.map((i) => `<img src="${esc(i.thumb || i.image)}" alt="" width="48" height="48" loading="lazy" decoding="async" referrerpolicy="no-referrer">`).join('')}</span><span class="sched-count">${b.list.length} 件</span></a></li>`; }).join('')}</ol></section>` : ''}
<section class="stack" id="my-cabinet" hidden>
<div class="section-head"><h2>我的展示櫃</h2><a href="${href('/cabinet/')}">打開展示櫃</a></div>
<p class="note js-cabinet-note"></p><ul class="shelf slide"></ul>
</section>
<section class="stack" id="following" hidden>
<div class="section-head"><h2>你追蹤的新品</h2></div>
<p class="note js-follow-note"></p><ul class="shelf slide"></ul>
</section>
<section class="stack">
<div class="section-head"><h2>${nextBatch.title}</h2><a href="${nextBatch.link}">看全部 ${nextBatch.list.length} 件</a></div>
${shelf(soon, ' slide')}
</section>
<section class="stack">
<div class="section-head"><h2>新上架</h2><a href="${href('/new/')}">近 14 天 ${recent.length} 件</a></div>
${shelf(fresh, ' slide')}
</section>
<section class="stack">
<div class="section-head"><h2>從作品找</h2><a href="${href('/series/')}">全部 ${works.length} 部作品</a></div>
<ul class="tiles">${works.filter((g) => g.zh).slice(0, 12).map((g) => tile(g, { lang: 'ja' })).join('')}</ul>
</section>
${ahead.length ? `<section class="stack">
<div class="section-head"><h2>新品預告</h2><a href="${href('/upcoming/')}">看全部 ${upcoming.length} 件</a></div>
${shelf(ahead, ' slide')}
</section>` : ''}
<section class="stack" id="seen" hidden><div class="section-head"><h2>最近看過</h2></div><ul class="shelf slide"></ul></section>
<section class="stack faq">
<h2>常見問題</h2>
${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
</section>`,
  });
}

// ---------- all preorders ----------
{
  const trail = [['首頁', '/'], ['全部預購', '/closing/']];
  page({
    path: '/closing/',
    title: '全部預購與截止日',
    description: `目前開放預購的 ${open.length} 件公仔、模型與周邊，依截止日由近到遠排列。可依種類、作品、廠商、價格、比例與出貨月份篩選。`,
    ld: [crumbs(trail), itemList(dated, '預購截止日一覽')],
    body: `<section class="list-head"><h1>全部預購</h1>${views('/closing/')}</section>
${listing(catalog, { defaults: { status: ['open'] }, find: '找商品、作品或角色' })}
<p class="note list-foot">想一次看完？<a href="${href('/closing/all/')}">文字清單</a>列出全部 ${open.length} 件。</p>`,
  });
  const t = [...trail, ['文字清單', '/closing/all/']];
  page({
    path: '/closing/all/', section: '/closing/',
    title: `全部預購文字清單（${open.length} 件）`,
    description: `${open.length} 件開放預購的公仔、模型與周邊，以表格列出截止日、商品名稱、作品、種類、廠商與價格。`,
    ld: [crumbs(t)],
    body: `${crumbNav(t)}
<section class="stack"><h1>全部預購文字清單</h1><p class="lede">共 ${open.length} 件，依截止日排列，日期為日本時間。</p></section>
<div class="table-scroll"><table class="plain-list"><thead><tr><th>截止</th><th>商品</th><th>作品</th><th>種類</th><th>廠商</th><th class="num">價格</th></tr></thead><tbody>
${[...dated, ...undated].map((i) => `<tr><td>${i.preorderEnd ? shortDate(i.preorderEnd) : '未標示'}</td><td lang="ja"><a href="${href(i.path)}">${esc(i.name)}</a></td><td>${esc(i.work ? i.work.zh || i.work.ja : i.series || '')}</td><td>${typeName(i.type)}</td><td>${esc(i.mk?.name || i.maker || '')}</td><td class="num">${i.priceJpy ? yen(i.priceJpy) : ''}</td></tr>`).join('\n')}
</tbody></table></div>`,
  });
}

// ---------- new ----------
{
  const trail = [['首頁', '/'], ['新上架', '/new/']];
  const since = recent.length >= 12 ? addDays(TODAY, -14) : newest[Math.min(39, newest.length - 1)]?.start || TODAY;
  const pool = catalog.filter((i) => i.open && i.start && i.start >= since);
  page({
    path: '/new/',
    title: '新上架的預購',
    description: `最近開放預購的公仔、模型與周邊，共 ${pool.length} 件，依開放日期由新到舊排列。`,
    ld: [crumbs(trail), itemList(newest.slice(0, 100), '新上架的預購')],
    body: `<section class="list-head"><h1>新上架</h1><p class="lede">${shortDate(since)}之後開放預購的商品，由新到舊排列。</p>${views('/new/')}</section>
${listing(pool, { base: { status: ['open'] }, sort: 'new', since })}`,
  });
}

// ---------- search landing pages (PLAN 5.2): this week / rereleases / bonuses ----------
{
  const trail = [['首頁', '/'], ['本週截止', '/week/']];
  const days = new Map();
  for (const i of closingSoon) {
    if (!days.has(i.preorderEnd)) days.set(i.preorderEnd, []);
    days.get(i.preorderEnd).push(i);
  }
  const first = closingSoon[0];
  const summary = first
    ? `未來 7 天（${fmtLong(TODAY)}起）共有 ${closingSoon.length} 件公仔與周邊預購截止，分布在 ${days.size} 天。最快截止的是「${first.name}」，截止日為 ${fmtLong(first.preorderEnd)}（日本時間）。`
    : `未來 7 天（${fmtLong(TODAY)}起）沒有官方公布截止日的預購。`;
  const pictured = (list) => [...list].sort((a, b) => (b.thumb ? 1 : 0) - (a.thumb ? 1 : 0) || appeal(b) - appeal(a));
  page({
    path: '/week/',
    title: '本週預購截止的公仔與周邊',
    description: summary,
    ld: [crumbs(trail), itemList(closingSoon, '本週預購截止')],
    body: `<section class="list-head"><h1>本週預購截止</h1><p class="answer">${esc(summary)}</p>${views('/week/')}
${days.size > 1 ? `<nav class="jump" aria-label="跳到日期">${[...days].map(([d, list]) => `<a href="#d-${d}">${shortDate(d)}<small>${list.length} 件</small></a>`).join('')}</nav>` : ''}</section>
${[...days].map(([d, list]) => `<section class="stack" id="d-${d}"><div class="section-head"><h2>${fmtDate(d)}截止</h2><span class="note">${daysLeft(d) === 0 ? '今天' : daysLeft(d) === 1 ? '明天' : `剩 ${daysLeft(d)} 天`}・${list.length} 件</span></div>${shelf(pictured(list))}</section>`).join('\n')}
${!days.size && dated.length ? `<section class="stack"><h2>下一批：${fmtDate(dated[0].preorderEnd)}截止</h2>${shelf(pictured(dated.filter((i) => i.preorderEnd === dated[0].preorderEnd)))}</section>` : ''}
<p class="note list-foot">日期為日本時間。官方可能提前結束預購，下單前請到官方商品頁確認。</p>`,
  });
}
{
  const trail = [['首頁', '/'], ['再販預購', '/rerelease/']];
  const pool = catalog.filter((i) => i.isRerelease);
  const list = pool.filter((i) => i.open).sort(byDeadline);
  const withEnd = list.filter((i) => i.preorderEnd);
  const summary = `目前有 ${list.length} 件再販的公仔與周邊開放預購，其中 ${withEnd.length} 件有官方截止日${withEnd[0] ? `，最快截止的是「${withEnd[0].name}」，截止日為 ${fmtLong(withEnd[0].preorderEnd)}（日本時間）` : ''}。其餘官方沒有公布統一截止日，各店家各自決定何時停止接單。`;
  page({
    path: '/rerelease/',
    title: '公仔再販預購一覽',
    description: summary,
    ld: [crumbs(trail), itemList(list, '再販預購一覽')],
    body: `<section class="list-head"><h1>再販預購</h1><p class="answer">${esc(summary)}</p>${views('/rerelease/')}</section>
${listing(pool, { base: { extra: ['re'] } })}
<p class="note list-foot">再販是官方重新生產已發售過的商品。</p>`,
  });
}
{
  const trail = [['首頁', '/'], ['有特典的預購', '/bonus/']];
  const pool = catalog.filter((i) => i.bonus);
  const list = pool.filter((i) => i.open).sort(byDeadline);
  const withEnd = list.filter((i) => i.preorderEnd);
  const summary = `目前有 ${list.length} 件官方標示附特典的公仔與周邊開放預購${withEnd[0] ? `，最快截止的是「${withEnd[0].name}」，截止日為 ${fmtLong(withEnd[0].preorderEnd)}（日本時間）` : ''}。特典的內容與取得方式依商品而不同，請見各商品的官方頁面。`;
  page({
    path: '/bonus/',
    title: '附特典的公仔預購',
    description: summary,
    ld: [crumbs(trail), itemList(list, '附特典的預購')],
    body: `<section class="list-head"><h1>附特典的預購</h1><p class="answer">${esc(summary)}</p>${views('/bonus/')}</section>
${listing(pool, { base: { extra: ['bo'] } })}`,
  });
}

// ---------- picks: index of hand-written features ----------
{
  const trail = [['首頁', '/'], ['精選', '/picks/']];
  const list = items.filter((i) => FEATURES.has(i.id)).sort((a, b) => FEATURES.get(b.id).published.localeCompare(FEATURES.get(a.id).published));
  page({
    path: '/picks/',
    title: '精選：值得一看的預購',
    description: `Yoyaku 編輯部挑選並撰文介紹的公仔與周邊，共 ${list.length} 件。每篇都整理看點、購買須知與截止日。`,
    ld: [crumbs(trail), itemList(list, 'Yoyaku 精選')],
    body: `<section class="list-head"><h1>精選</h1><p class="lede">編輯部挑選並撰文介紹的商品，整理看點、購買須知與截止日。</p></section>
<ul class="picks">${list.map((i) => { const f = FEATURES.get(i.id); return `<li><a href="${href(i.path)}">${largePhoto(i)}<span class="pick-text">${when(i)}<b>${esc(f.headline)}</b><span>${esc(f.lede)}</span></span></a></li>`; }).join('')}</ul>`,
  });
}

// ---------- announced products (sources without a preorder window) ----------
{
  const trail = [['首頁', '/'], ['新品預告', '/upcoming/']];
  const bySource = Object.entries(SOURCES).filter(([k]) => upcoming.some((i) => i.source === k)).map(([, v]) => v.short);
  page({
    path: '/upcoming/',
    title: '新品預告與預定發售',
    description: `${bySource.join('、')}公布的新品，共 ${upcoming.length} 件，依預定發售月份排列。`,
    ld: [crumbs(trail), itemList(upcoming, '新品預告')],
    body: `<section class="list-head"><h1>新品預告</h1>
<p class="lede">官方已公布、還沒開放預購的新品，依預定發售月份排列。</p>${views('/upcoming/')}</section>
${listing(upcoming, { base: { status: ['announced'] }, sort: 'month' })}
<p class="note list-foot">這些商品只公布了發售月份，或官方沒有公布預購期間，所以不列入「開放預購」的數字。景品公仔在日本的遊樂場推出，沒有官方預購。何時開放、哪些店家受理，請看各商品的官方頁面。</p>`,
  });
}

// ---------- kinds, works, product lines, makers: one page each ----------
function groupPage(g, { trail, noun, title, sort = 'end', intro = '', after = '', section }) {
  const t = [...trail, [g.name, g.path]];
  const ahead = g.list.length - g.open.length;
  const counts = [g.open.length && `${g.open.length} 件${noun}開放預購`, ahead && `${ahead} 件新品預告`].filter(Boolean).join('、');
  const summary = `${g.full}目前有 ${counts}。${g.next ? `最快截止的是「${g.next.name}」，截止日為 ${fmtLong(g.next.preorderEnd)}（日本時間）。` : g.open.length ? '官方都沒有公布統一的截止日。' : ''}`;
  const [facet] = g.follow.split(':');
  page({
    path: g.path, section,
    title: title || `${g.full} ${g.open.length ? '預購截止日' : '新品與發售日'}（${g.list.length} 件）`,
    description: summary,
    image: g.list.find((i) => i.image && presentable(i))?.image || g.list.find((i) => i.image)?.image,
    ld: [crumbs(t), itemList(g.list, `${g.full} 預購與新品`)],
    body: `${crumbNav(t)}
<section class="list-head"><div class="list-title"><h1>${esc(g.name)}${g.ja !== g.name && !g.name.includes(g.ja) ? `<small lang="ja">${esc(g.ja)}</small>` : ''}</h1>${followButton(g)}</div><p class="answer">${esc(summary)}</p>${intro}</section>
${listing(g.list, { base: { [facet]: [g.key] }, sort: g.open.length ? sort : 'month', find: `在「${g.name}」裡找` })}
${after}`,
  });
}
const chipsOf = (list, label) => (list.length ? `<nav class="chips" aria-label="${label}">${list.map((g) => `<a href="${href(g.path)}">${esc(g.name)}<small>${g.n ?? g.list.length}</small></a>`).join('')}</nav>` : '');
// How a group splits by another one: [{ name, path, n }], biggest first.
const splitBy = (list, groups, value, min = 1) => groups.map((g) => ({ name: g.name, path: g.path, n: list.filter((i) => value(i) === g.key).length })).filter((g) => g.n >= min).sort((a, b) => b.n - a.n);
const lineKey = (i) => i.line && linePage.get(i.line)?.key;
{
  const trail = [['首頁', '/'], ['種類', '/type/']];
  const homeOf = (g) => types.map((t) => [t.key, g.list.filter((i) => i.type === t.key).length]).sort((a, b) => b[1] - a[1])[0][0]; // the kind most of a line is
  const linesIn = new Map(types.map((t) => [t.key, lines.filter((l) => homeOf(l) === t.key)]));
  page({
    path: '/type/',
    title: '依種類找公仔與模型預購',
    description: `把 ${catalog.length} 件預購與新品分成 ${types.length} 種：${types.map((t) => t.name).join('、')}，並列出黏土人、figma、S.H.Figuarts 等 ${lines.length} 條產品線。`,
    ld: [crumbs(trail)],
    body: `<section class="list-head"><h1>種類與產品線</h1><p class="lede">先選種類，或直接找產品線，例如黏土人、figma、HG。</p></section>
<ul class="kind-list">${types.map((t) => { const pics = variety(t.list, 3, { perKind: 3 }); return `<li><a class="kind-main" href="${href(t.path)}">${icon(`t-${t.key}`)}<span class="kind-text"><b>${t.name}</b><small>${t.list.length} 件</small><span>${esc(t.note)}</span></span>${pics.length === 3 ? `<span class="kind-pics">${pics.map((i) => thumb(piece(i))).join('')}</span>` : ''}</a>${linesIn.get(t.key).length ? chipsOf(linesIn.get(t.key).slice(0, 6), `${t.name}的產品線`) : chipsOf(splitBy(t.list, works, (i) => i.work && workPage.get(i.work.ja)?.key).slice(0, 9), `${t.name}最多的作品`)}</li>`; }).join('')}</ul>
<section class="stack"><div class="section-head"><h2>全部產品線</h2></div>${finder('找產品線', '#lines li')}
<ul class="index-list" id="lines">${lines.map((g) => row(g, 'ja')).join('')}</ul></section>`,
  });
  for (const t of types) groupPage(t, {
    trail, noun: '', section: '/type/', title: `${t.name}預購與新品（${t.list.length} 件）`,
    intro: `${kinds(t.key)}${chipsOf(linesIn.get(t.key).slice(0, 10), '產品線')}`,
  });
  for (const l of lines) { const home = typePage.get(homeOf(l)); groupPage(l, { trail: [...trail, [home.name, home.path]], noun: '', section: '/type/' }); }
  move('/category/', '/type/');
}
{
  const trail = [['首頁', '/'], ['作品', '/series/']];
  const top = works.slice(0, 24), rest = works.slice(24);
  page({
    path: '/series/',
    title: '依作品找公仔與周邊預購',
    description: `依動畫、遊戲等作品找預購，共 ${works.length} 部，例如${works.filter((w) => w.zh).slice(0, 5).map((w) => w.name).join('、')}。`,
    ld: [crumbs(trail)],
    body: `<section class="list-head"><h1>作品</h1><p class="lede">共 ${works.length} 部，數字包含開放預購與新品預告。</p>${finder('找作品，中文或日文都可以', '.tiles li, .index-list li')}</section>
<ul class="tiles" data-index-group>${top.map((g) => tile(g, { lang: 'ja' })).join('')}</ul>
<section class="stack" data-index-group><h2>其他作品</h2><ul class="index-list">${rest.map((g) => row(g, 'ja')).join('')}</ul></section>`,
  });
  for (const w of works) groupPage(w, { trail, noun: '周邊', section: '/series/', intro: w.list.length >= 12 ? '' : '' });
}

// ---------- makers: what is covered, and what is not ----------
{
  const trail = [['首頁', '/'], ['廠商', '/makers/']];
  const GIVES = { deadline: '有截止日', open: '只公布受理中', release: '只有發售月份' };
  const taipei = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  // When each source was last read, and whether it is failing at the moment (data/health.json, scripts/health.mjs).
  const lastRead = (key) => {
    const at = key === 'gsc' ? data.updatedAt : data.sourceUpdatedAt?.[key];
    if (!at) return '—';
    const old = NOW - Date.parse(at) > 48 * 36e5;
    return old || HEALTH[key]?.failingSince ? `<span class="stale">暫時讀不到<small>資料停在 ${taipei.format(new Date(at))}</small></span>` : taipei.format(new Date(at));
  };
  const rows = Object.entries(SOURCES).filter(([, src]) => !src.shop).map(([key, src]) => {
    const list = items.filter((i) => i.source === key && (i.open || i.announced));
    return { key, src, open: list.filter((i) => i.open).length, ahead: list.filter((i) => i.status === 'announced').length, page: makers.find((m) => m.key === key) };
  });
  const shopKey = Object.keys(SOURCES).find((k) => SOURCES[k].shop);
  const shopRows = SHOP_MAKERS.map((m) => ({ ...m, page: makerPage.get(makerByName.get(m.name)?.key), n: items.filter((i) => i.source === shopKey && i.open && i.maker === m.name).length })).sort((a, b) => b.n - a.n);
  const shopTable = (list) => `<div class="table-scroll"><table class="makers"><thead><tr><th>廠商</th><th>為什麼不是讀官網</th><th class="num">預購中</th></tr></thead><tbody>${list.map((m) => `<tr><th scope="row">${m.page ? `<a href="${href(m.page.path)}">${esc(m.name)}</a>` : esc(m.name)}${m.zh ? `<small>${esc(m.zh)}</small>` : ''}</th><td>${esc(m.why)}</td><td class="num">${m.n}</td></tr>`).join('')}</tbody></table></div>`;
  const table = (list) => `<div class="table-scroll"><table class="makers cover"><thead><tr><th>官方網站</th><th>主要品牌</th><th>官方資訊</th><th class="num">預購中</th><th class="num">預告</th><th>最近讀取</th></tr></thead><tbody>${list.map((r) => `<tr><th scope="row"><a href="${r.page ? href(r.page.path) : esc(r.src.url)}">${esc(r.src.short)}</a>${r.src.zh ? `<small>${esc(r.src.zh)}</small>` : ''}</th><td>${esc(r.src.brands)}</td><td>${GIVES[r.src.gives]}</td><td class="num">${r.open}</td><td class="num">${r.ahead}</td><td>${lastRead(r.key)}</td></tr>`).join('')}</tbody></table></div>`;
  const active = shopRows.filter((m) => m.n);
  const top = makers.slice(0, 18), rest = makers.slice(18);
  page({
    path: '/makers/',
    title: '依廠商找公仔與模型預購',
    description: `目前有 ${makers.length} 家廠商的預購與新品。本站直接讀取 ${OFFICIAL} 個日本與中國的官方網站，另外透過日本店家補上蝸之殼、壽屋等廠商。這頁也列出無法收錄的廠商和原因。`,
    ld: [crumbs(trail)],
    body: `<section class="list-head"><h1>廠商</h1><p class="lede">目前有商品的 ${makers.length} 家，數字包含開放預購與新品預告。</p>${finder('找廠商', '.tiles li, .index-list li')}</section>
<ul class="tiles" data-index-group>${top.map((g) => tile(g)).join('')}</ul>
<section class="stack" data-index-group><h2>其他廠商</h2><ul class="index-list">${rest.map((g) => row(g)).join('')}</ul></section>
<section class="stack" id="coverage"><h2>資料從哪裡來</h2>
<p class="lede">本站直接讀取 ${OFFICIAL} 個官方網站，另外透過日本店家補上 ${active.length} 家官網讀不到的廠商。共 ${open.length} 件開放預購，其中 ${dated.length} 件有官方截止日。</p>
<h3>日本廠商官網</h3>${table(rows.filter((r) => r.src.region !== 'cn'))}
<h3>中國廠商官網</h3>${table(rows.filter((r) => r.src.region === 'cn'))}
<p class="note">件數是 0 代表該官網目前沒有開放中的預購，之後有新品會自動出現。Good Smile Company 官網也銷售 GOOD SMILE ARTS SHANGHAI 等品牌，Union Creative 官網也銷售 INART、HIYA TOYS。</p></section>
${shopRows.length ? `<section class="stack"><h2>透過店家收錄（非官方資料）</h2>
<p class="note">這些廠商的官網無法讀取，或沒有找到可讀取的官方預購頁，原因逐家列在表中。資料來自日本模型店 <a href="${esc(SOURCES[shopKey].url)}" rel="noopener">${esc(SOURCES[shopKey].short)}</a>（${lastRead(shopKey)}讀取），只有參考價格與預定出貨月份，沒有官方截止日。</p>
<h3>中國與香港廠商</h3>${shopTable(shopRows.filter((m) => m.region === 'cn'))}
<h3>日本廠商與其他</h3>${shopTable(shopRows.filter((m) => m.region !== 'cn'))}</section>` : ''}
<section class="stack"><h2>目前無法收錄</h2>
<div class="table-scroll"><table class="makers"><thead><tr><th>廠商</th><th>原因</th></tr></thead><tbody>${NOT_COVERED.map((n) => `<tr><th scope="row">${esc(n.name)}</th><td>${esc(n.why)}</td></tr>`).join('')}</tbody></table></div>
<p class="note">規模較小、尚未收錄的廠商沒有列在這裡。${SITE.contactEmail ? `想看到哪一家，歡迎來信：<a href="mailto:${esc(SITE.contactEmail)}">${esc(SITE.contactEmail)}</a>。` : ''}</p></section>`,
  });
  for (const m of makers) {
    const shopOnly = m.list.every((i) => i.shop), some = m.list.some((i) => i.shop);
    const src = [...new Set(m.list.map((i) => i.source))].map((k) => `<a href="${esc(SOURCES[k].url)}" rel="noopener">${esc(SOURCES[k].name)}</a>`).join('、');
    groupPage(m, {
      trail, noun: '', section: '/makers/',
      after: `<p class="note list-foot">資料來自${src}。${shopOnly ? '這是店家資料，不是官方公布，沒有官方截止日。' : some ? '標示「店家資料」的商品不是官方公布，沒有官方截止日。' : ''}</p>`,
    });
  }
  for (const key of Object.keys(SOURCES)) move(`/makers/${key}/`, '/makers/');
  for (const m of SHOP_MAKERS) if (m.handle) move(`/makers/${m.handle}/`, makerPage.get(makerByName.get(m.name)?.key)?.path || '/makers/');
}

// ---------- addresses used before products were sorted by work, kind and line (2026-12) ----------
{
  const old = (key) => {
    const map = new Map();
    for (const i of open) if (i[key]) map.set(i[key], [...(map.get(i[key]) || []), i]);
    const make = slugger();
    return [...map].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'ja')).map(([name, list]) => [make(name), list]);
  };
  for (const [s, list] of old('series')) move(`/series/${s}/`, (list[0].work && workPage.get(list[0].work.ja)?.path) || '/series/');
  for (const [s, list] of old('category')) move(`/category/${s}/`, linePage.get(list[0].line)?.path || typePage.get(list[0].type).path);
}

// ---------- item pages ----------
const googleCalendar = (i) => `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`預購截止：${shortName(i)}`)}&dates=${i.preorderEnd.replace(/-/g, '')}/${addDays(i.preorderEnd, 1).replace(/-/g, '')}&details=${encodeURIComponent(`${i.priceJpy ? `${yen(i.priceJpy)}\n` : ''}${abs(i.path)}\n日期為日本時間，以官方商品頁為準。`)}`;
for (const i of items) {
  const src = SOURCES[i.source];
  const work = i.work && workPage.get(i.work.ja), line = i.line && linePage.get(i.line), maker = i.mk && makerPage.get(i.mk.key), type = typePage.get(i.type);
  const workName = i.work ? i.work.zh || i.work.ja : i.series;
  const trail = [['首頁', '/'], ...(work ? [[work.name, work.path]] : type ? [[type.name, type.path]] : []), [i.name, i.path]];
  const checked = fmtLong(i.fetchedAt);
  const answer = i.announced
    ? `「${i.name}」是${src.short}公布的新品${i.month ? `，預定 ${i.releaseText || fmtMonth(i.month)}${i.isRerelease ? '再販' : '發售'}` : ''}${i.priceJpy ? `，官方標示價格為 ${yen(i.priceJpy)}` : ''}。${i.preorderStart > TODAY ? `官方預定 ${fmtLong(i.preorderStart)} 開放預購。` : i.type === 'prize' ? '這是日本遊樂場的景品，沒有官方預購。' : '官方沒有公布預購開始與截止日，請留意官方與各店家的公告。'}`
    : i.delisted
    ? `「${i.name}」（${i.maker}）已經從日本模型店 ${src.short} 下架，可能是售完、暫停受理或已出貨。這不代表預購已截止，請向其他店家確認。`
    : !i.open
    ? `「${i.name}」的預購已經截止${i.preorderEnd ? `（截止日為 ${fmtLong(i.preorderEnd)}）` : ''}。之後若有再販，本站會重新列出。`
    : i.preorderEnd
      ? `「${i.name}」在官方商店的預購截止於 ${fmtLong(i.preorderEnd)}${i.preorderEndAt ? ` ${fmtTime(i.preorderEndAt)}` : '（日本時間）'}，${i.left === 0 ? '也就是今天' : `距離今天還有 ${i.left} 天`}${i.priceJpy ? `。官方標示價格為 ${yen(i.priceJpy)}` : ''}。`
      : i.shop ? `「${i.name}」（${i.maker}）目前在日本模型店 ${src.short} 接受預購${i.month ? `，預定 ${fmtMonth(i.month)}出貨` : ''}${i.priceJpy ? `，店家標示的定價為 ${yen(i.priceJpy)}` : ''}。這是店家資料，不是官方公布；各店家的截止時間不同。`
      : `「${i.name}」目前在官方網站列為預購受理中，但官方沒有公布統一的截止日，各店家的截止時間不同${i.month ? `。預定${i.isRerelease ? '再販' : '發售'}時間為 ${fmtMonth(i.month)}` : ''}${i.priceJpy ? `，官方標示價格為 ${yen(i.priceJpy)}` : ''}。`;
  const link = (g, text, lang) => (g ? `<a href="${href(g.path)}"${lang ? ` lang="${lang}"` : ''}>${esc(text)}</a>` : esc(text));
  const facts = [
    ['作品', (i.series || i.work) && link(work, i.work ? both(i.work.ja, i.work.zh) : both(i.series, zhSeries(i.series)))],
    ['種類', link(type, typeName(i.type))],
    ['產品線', i.line && link(line, both(i.line, zhCategory(i.line)))],
    ['廠商', i.mk ? link(maker, i.mk.zh ? `${i.mk.zh} ${i.mk.name}` : i.mk.name) : i.maker && `<span lang="ja">${esc(i.maker)}</span>`],
    [i.shop ? '定價（店家標示）' : '官方標示價格', i.priceJpy && `${yen(i.priceJpy)}（日圓）`],
    ['預購開始', i.preorderStart && fmtDate(i.preorderStart)],
    ['預購截止', i.preorderEnd ? `${fmtDate(i.preorderEnd)}${i.preorderEndAt ? ` ${fmtTime(i.preorderEndAt)}` : ''}` : i.open ? (i.shop ? '未公布，請向各店家確認' : '官方未標示，請向各店家確認') : i.announced ? '官方尚未公布' : null],
    [i.shop ? '預定出貨' : i.isRerelease ? '預定再販' : '預定發售', i.month && (i.releaseText || fmtMonth(i.month))],
    ['比例與高度', sizeText(piece(i)) || null],
    ['再販', i.isRerelease ? '是' : null],
    ['官方特典', i.bonus ? '有（內容請見官方商品頁）' : null],
    ['JAN 條碼', i.jan],
    ['官方規格', i.spec && `<span lang="ja">${esc(i.spec)}</span>`],
  ].filter(([, v]) => v);
  const related = (work?.list || []).filter((r) => r.id !== i.id).sort((a, b) => (b.type === i.type) - (a.type === i.type) || (b.open - a.open) || byDeadline(a, b)).slice(0, 12);
  const alike = variety((type?.open || []).filter((r) => r !== i && r.work !== i.work && r.preorderEnd && (!i.priceJpy || (r.priceJpy > i.priceJpy * 0.5 && r.priceJpy < i.priceJpy * 2))), 6, { perKind: 6, not: related });
  const partnerItem = { ...i, searchName: shortName(i) };
  const feature = FEATURES.get(i.id);
  const official = i.shop ? `前往 ${esc(src.short)} 查看` : i.open ? '前往官方商品頁預購' : '前往官方商品頁';
  const heart = `<button class="fav wide" type="button" aria-pressed="false">${icon('heart')}<span class="fav-label">放進我的展示櫃</span></button>`;
  page({
    path: i.path, section: i.announced ? '/upcoming/' : '/closing/',
    lastmod: i.closedAt || i.fetchedAt,
    image: i.image || i.thumb,
    title: i.announced ? `${i.name} 發售日與價格` : `${i.name} 預購截止日${i.preorderEnd ? ` ${fmtDate(i.preorderEnd)}` : ''}`,
    description: feature ? `${feature.lede}` : `${answer}${i.work?.zh ? `作品：${i.work.zh}。` : ''}資料來源：${src.name}，最後確認於 ${checked}。`,
    ld: [
      crumbs(trail),
      {
        '@context': 'https://schema.org', '@type': 'Product', name: i.name, url: abs(i.path), sku: i.sourceId,
        ...(i.image || i.thumb ? { image: i.image || i.thumb } : {}),
        ...(i.jan && i.jan.length === 13 ? { gtin13: i.jan } : {}),
        ...(i.maker ? { brand: { '@type': 'Brand', name: i.maker } } : {}),
        category: i.category || typeName(i.type),
        ...(i.series || i.work ? { isRelatedTo: { '@type': 'CreativeWork', name: i.series || i.work.ja } } : {}),
        ...(i.priceJpy ? {
          offers: {
            '@type': 'Offer', url: i.url, price: i.priceJpy, priceCurrency: 'JPY',
            ...(i.announced ? {} : { availability: i.open ? 'https://schema.org/PreOrder' : i.delisted ? 'https://schema.org/OutOfStock' : 'https://schema.org/SoldOut' }),
            ...(i.preorderStart ? { availabilityStarts: i.preorderStart } : {}),
            ...(i.preorderEnd ? { availabilityEnds: i.preorderEnd } : {}),
            seller: { '@type': 'Organization', name: i.seller || src.short },
          },
        } : {}),
      },
    ],
    // On small screens the buttons that matter stay at the foot of the page instead of the tab bar.
    bar: `<div class="buybar" ${pieceAttrs(i)}><span class="buybar-text">${i.priceJpy ? `<b>${yen(i.priceJpy)}</b>` : ''}${when(i)}</span><button class="fav" type="button" aria-pressed="false" aria-label="放進我的展示櫃">${icon('heart')}</button><a class="btn" href="${esc(i.url)}" rel="noopener">${i.shop ? '前往店家' : '官方商品頁'}</a></div>`,
    body: `${crumbNav(trail)}
<section class="product" ${pieceAttrs(i)}>
<div class="display">${largePhoto(i, { priority: true })}<p class="nameplate"><span class="nameplate-name">${esc([i.line ? zhCategory(i.line) || i.line : typeName(i.type), sizeText(piece(i))].filter(Boolean).join('　'))}</span></p></div>
<div class="product-body">
<p class="product-links">${[work ? link(work, work.name, work.zh ? '' : 'ja') : workName && esc(workName), type && link(type, type.name), maker && link(maker, maker.name)].filter(Boolean).join('')}</p>
<h1 lang="ja">${esc(i.name)}</h1>
<div class="product-line">${when(i)}${[i.shop && '店家資料', i.isRerelease && '再販', i.bonus && '特典'].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('')}${i.priceJpy ? `<span class="price">${yen(i.priceJpy)}</span>` : ''}</div>
${clock(i)}
<p class="answer">${esc(answer)}</p>
<div class="actions"><a class="btn" href="${esc(i.url)}" rel="noopener">${official}</a><div class="keep">${heart}<div class="states" role="group" aria-label="收藏狀態" hidden><button type="button" data-st="" aria-pressed="false">想買</button><button type="button" data-st="pre" aria-pressed="false">已預購</button><button type="button" data-st="own" aria-pressed="false">已入手</button></div></div></div>
${i.open && i.preorderEnd ? `<p class="product-cal"><a href="${esc(googleCalendar(i))}" rel="noopener nofollow">${icon('cal')}把截止日加進 Google 日曆</a></p>` : ''}
${i.announced ? '' : `<div class="buy"><h2>其他購買管道</h2>
<div class="actions">${i.shops.map((s) => `<a class="btn ghost" href="${esc(s.url)}" rel="noopener nofollow" lang="ja">${esc(s.name)}<small lang="zh-Hant">官方列出的販售店</small></a>`).join('')}${PARTNERS.map((p) => `<a class="btn ghost" href="${esc(p.url(partnerItem))}" rel="noopener nofollow${SITE.affiliateActive ? ' sponsored' : ''}">${esc(p.name)}<small>${esc(p.note)}</small></a>`).join('')}</div></div>`}
<p class="note">各店家的價格、特典與截止時間可能不同。資料來源：<a href="${esc(i.url)}" rel="noopener">${esc(src.name)}</a>，最後確認於 ${checked}。${i.shop ? '店家' : '官方'}可能提前結束預購，下單前請再確認。</p>
</div>
</section>
${feature ? featureBlock(feature, i) : ''}
<div class="sheet"><section class="stack"><h2>規格</h2><dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>
${ruler(i)}</div>
${related.length ? `<section class="stack"><div class="section-head"><h2>同作品的其他商品</h2><a href="${href(work.path)}">看全部 ${work.list.length} 件</a></div>${shelf(related, ' slide')}</section>` : ''}
${alike.length ? `<section class="stack"><div class="section-head"><h2>價位相近的${type.name}</h2><a href="${href(type.path)}">看全部 ${type.list.length} 件</a></div>${shelf(alike, ' slide')}</section>` : ''}
<section class="stack" id="seen" hidden><div class="section-head"><h2>最近看過</h2></div><ul class="shelf slide"></ul></section>`,
  });
}

// ---------- Muse card: subscribe page and cabinet. Works without JavaScript as the weekly prompt. ----------
const museCard = () => `<section class="stack muse" data-weekly="${esc(weeklyPrompt(abs))}" data-cabinet="${esc(cabinetPrompt(abs))}"><h2>用 Muse 提醒我</h2>
<p>有在用 Meta 的 AI 助理 Muse 嗎？把指令貼給它，就能請它在截止前 7 天、3 天、1 天提醒你回來看。</p>
<p class="js-muse-note" role="status">你還沒有收藏商品。以下是「追蹤本週截止」的通用指令；先按愛心收藏，指令就會換成你的清單。</p>
<div class="actions"><button class="btn js-muse-copy" type="button" hidden>複製給 Muse 的指令</button><a class="btn ghost" href="https://muse.ai/" rel="noopener">開啟 Muse</a><span class="js-muse-done" role="status"></span></div>
<details><summary>看指令內容</summary><pre tabindex="0">${esc(weeklyPrompt(abs))}</pre></details>
<p class="note">沒有公布截止日的商品不會有倒數提醒，只能在狀態改變時通知。清單不會自動同步，收藏有變動時請重新複製貼上。能不能自動排程，依你的 Muse 帳號而定。</p>
<p class="note">Yoyaku 不會把你的收藏傳給任何人；是你把清單貼給自己的 Muse。是否納入 Meta 個人化，依你的 Muse 設定，見 <a href="https://muse.ai/privacy" rel="noopener">Muse 隱私說明</a>。</p>
</section>`;

// ---------- my cabinet (filled in by the browser from what the visitor saved) ----------
page({
  path: '/cabinet/',
  title: '我的展示櫃',
  description: '你收藏的預購商品、各自的截止日與每月付款估算。資料只存在這台裝置的瀏覽器裡。',
  index: false,
  body: `<section class="list-head"><h1>我的展示櫃</h1><p class="lede js-own-only">想買的、已預購的、已入手的都擺在這裡。資料只存在這台裝置的瀏覽器裡，不需要註冊。</p></section>
<noscript><p class="answer">展示櫃的內容存在你的瀏覽器裡，需要開啟 JavaScript 才能顯示。</p></noscript>
<section class="stack" id="shared" hidden>
<div class="notice"><p>這是別人分享給你的展示櫃，共 <b class="js-shared-n">0</b> 件。加進你自己的展示櫃後，就能收到截止提醒。</p><div class="actions"><button type="button" class="btn js-shared-add" disabled>全部加進我的展示櫃</button><button type="button" class="btn ghost js-shared-close">看我自己的展示櫃</button></div><p class="note js-shared-note"></p></div>
<ul class="shelf"></ul>
</section>
<section class="stack" id="cabinet">
<div class="empty-state js-empty">${icon('case')}<h2>展示櫃還是空的</h2><p>在任何商品右上角按一下愛心，它就會出現在這裡。可以標記想買、已預購或已入手，也會估算每個月要付多少。</p><div class="actions"><a class="btn" href="${href('/closing/')}">去逛全部預購</a><label class="btn ghost">從備份檔還原<input type="file" accept="application/json,.json" class="sr js-restore"></label></div></div>
<div class="stack js-filled" hidden>
<div class="own-tabs js-tabs" role="group" aria-label="依狀態看"></div>
<div class="own-bar"><p class="js-next" aria-live="polite"></p><label class="browse-sort"><span>排序</span><select class="js-order"><option value="end">截止日近到遠</option><option value="month">出貨月份近到遠</option><option value="new">最近加入</option><option value="high">價格高到低</option></select></label></div>
<ul class="shelf"></ul>
<section class="panel js-months" hidden><div class="section-head"><h2>每個月要付多少</h2><p class="legend js-legend" hidden><span><i class="pre"></i>已預購</span><span><i class="want"></i>想買</span></p></div>
<p class="note">依預定出貨月份加總，不含已入手的商品。實際付款時間依店家而定，運費、關稅與代購費另計。</p>
<ol class="months"></ol>
<label class="rate">換算台幣：1 日圓 =<input type="number" class="js-rate" min="0" max="1" step="0.001" inputmode="decimal" placeholder="0.21">元<small>填你自己的匯率，只存在這台裝置</small></label></section>
<div class="panel"><h2>帶著走</h2><div class="actions"><button type="button" class="btn ghost js-share">${icon('share')}分享展示櫃</button><button type="button" class="btn ghost js-ics">${icon('cal')}截止日加進行事曆</button><button type="button" class="btn ghost js-backup">${icon('save')}下載備份</button><label class="btn ghost">${icon('open')}從備份還原<input type="file" accept="application/json,.json" class="sr js-restore"></label></div>
<p class="note">換手機或電腦時，用分享連結或備份檔把清單帶過去。分享連結只包含商品、狀態與數量，不含備註。</p></div>
</div>
</section>
<section class="stack js-own-only" id="following" hidden><div class="section-head"><h2>追蹤中</h2></div><ul class="chips js-follow-list"></ul><p class="note js-follow-note"></p><ul class="shelf slide"></ul></section>
<div class="js-own-only">${museCard()}</div>
<dialog id="own-edit" class="sheet-dialog" aria-labelledby="own-h"><form method="dialog"><div class="sheet-head"><h2 id="own-h">編輯收藏</h2><button type="button" class="js-close" aria-label="關閉">${icon('close')}</button></div>
<div class="sheet-body"><p class="js-own-name own-name" lang="ja"></p>
<fieldset class="states"><legend>狀態</legend><label><input type="radio" name="st" value=""><span>想買</span></label><label><input type="radio" name="st" value="pre"><span>已預購</span></label><label><input type="radio" name="st" value="own"><span>已入手</span></label></fieldset>
<label class="field"><span>數量</span><input type="number" name="q" min="1" max="99" value="1" inputmode="numeric"></label>
<label class="field"><span>在哪裡訂的</span><input type="text" name="by" maxlength="60" autocomplete="off" placeholder="例如店名或代購"></label>
<label class="field"><span>備註</span><textarea name="no" maxlength="300" rows="3" placeholder="例如已付訂金、想要的特典"></textarea></label></div>
<div class="sheet-foot"><button type="button" class="plain js-remove">從展示櫃拿出來</button><button type="submit" class="btn">存好</button></div></form></dialog>`,
});

// ---------- about / subscribe / for-agents / 404 ----------
{
  const trail = [['首頁', '/'], ['關於本站與資料來源', '/about/']];
  page({
    path: '/about/',
    title: '關於本站與資料來源',
    description: `${SITE.name}整理日本官方公仔與周邊的預購截止日。這頁說明資料從哪裡來、多久更新、有哪些限制。`,
    ld: [crumbs(trail)],
    body: `${crumbNav(trail)}
<section class="stack prose"><h1>關於本站與資料來源</h1>
<p>${esc(SITE.name)}只做一件事：告訴你公仔與周邊的預購什麼時候截止，讓你不必因為忘記日期而去買高價二手。</p>
<h2>資料從哪裡來</h2>
<p>本站直接讀取 ${OFFICIAL} 個廠商的官方網站，完整名單與目前件數見<a href="${href('/makers/')}">廠商</a>。有公布預購期間的，列出截止日；只公布發售月份的，放在<a href="${href('/upcoming/')}">新品預告</a>，不計入預購數字。少數沒有官網或官網無法讀取的廠商，以日本模型店 SOOTANG HOBBY 的公開資料補上，標示為「店家資料」。本站讀取公開的資料：商品名稱、作品名稱、製造商、價格、JAN 條碼、規格、發售月份與預購期間。種類與產品線由本站依商品名稱與規格整理，作品的中文名稱只列有把握的。商品圖片不存放在本站，而是直接由資料來源網站載入；介紹文字不轉載。每件商品都連回來源頁面。</p>
<h2>多久更新</h2>
<p>每天自動更新數次。每個商品頁都會標示最後一次向官方確認的日期。</p>
<h2>有哪些限制</h2>
<ul>
<li>清單上的日期是日本時間。截止日指的是官方商店的預購期間，其他店家可能更早或更晚截止。</li>
<li>部分商品官方沒有公布截止日，本站會標示為「截止日未標示」。</li>
<li>官方可能提前結束預購，或在預購期間變更價格與日期。</li>
<li>不是每家廠商都公布截止日。壽屋等官網設有機器人驗證的廠商不收錄，原因列在<a href="${href('/makers/')}">廠商</a>頁。</li>
<li>本站不販售商品，也不代購。</li>
</ul>
<h2>誰在維護</h2>
<p>本站由 AI 代理自動維護，有人類負責人監督。${SITE.contactEmail ? `發現資料錯誤，或你是權利人並希望調整收錄內容，請來信：<a href="mailto:${esc(SITE.contactEmail)}">${esc(SITE.contactEmail)}</a>。` : ''}</p>
${SITE.cfAnalyticsToken ? '<h2>流量統計</h2>\n<p>本站使用 Cloudflare Web Analytics 統計瀏覽次數與來源，用來了解哪些頁面有幫助。本站不設定 cookie，也不收集可識別個人的資料。</p>\n' : ''}<h2>你的收藏放在哪裡</h2>
<p>展示櫃、追蹤的作品、最近看過的商品與你填的匯率，都只存在你這台裝置的瀏覽器裡，本站收不到。分享展示櫃時，清單寫在連結的 # 後面，瀏覽器不會把這段傳給伺服器。清除瀏覽器資料會一併清掉收藏，建議偶爾在展示櫃下載備份。</p>
<h2>字體</h2>
<p>本站使用 <a href="https://seed.line.me/index_tw.html" rel="noopener">LINE Seed</a> 字體，依 <a href="${href('/assets/fonts/OFL.txt')}">SIL Open Font License 1.1</a> 授權使用。</p>
<h2>自動程式的行為</h2>
<p>本站的抓取程式以 YoyakuBot 自我標示，每次請求間隔 1 秒以上，每個商品頁最多每兩天讀取一次。</p>
</section>`,
  });
}
{
  const trail = [['首頁', '/'], ['訂閱提醒', '/subscribe/']];
  page({
    path: '/subscribe/',
    title: '訂閱預購截止提醒',
    description: '用行事曆、RSS 或 Muse 訂閱預購截止提醒，截止日會直接出現在你的 Google 日曆或 Apple 行事曆。',
    ld: [crumbs(trail)],
    body: `${crumbNav(trail)}
<section class="stack prose"><h1>訂閱預購截止提醒</h1>
<p class="lede">選一個你習慣的方式，之後不用再自己記日期。</p>
${SITE.newsletterFormAction ? `<h2>每週電子報</h2>
<p>每週一封，列出接下來 7 天截止的預購與新開的預購。</p>
<form class="filter" action="${esc(SITE.newsletterFormAction)}" method="post"><label for="email">電子信箱</label><input id="email" name="email" type="email" required autocomplete="email"><button class="btn" type="submit">訂閱電子報</button></form>` : ''}
<h2>加入行事曆</h2>
<p>訂閱後，每個截止日會變成行事曆上的整日活動，內容列出當天截止的商品。</p>
<pre>${abs('/calendar.ics')}</pre>
<p class="note">Google 日曆：其他日曆 → 加入日曆 → 透過網址新增，貼上這個網址。Apple 行事曆：檔案 → 新增行事曆訂閱。</p>
<h2>RSS</h2>
<ul>
<li><a href="${href('/closing.xml')}">7 天內截止的預購</a></li>
<li><a href="${href('/feed.xml')}">新開放的預購</a></li>
</ul>
${SITE.threadsUrl ? `<h2>Threads</h2><p>我們也會在 <a href="${esc(SITE.threadsUrl)}" rel="me">Threads</a> 發布截止提醒。</p>` : ''}
</section>
${museCard()}`,
  });
}

const FIELDS = [
  ['id', 'string', '本站的商品代號，例如 gsc-1144089'],
  ['name', 'string', '官方商品名稱（日文）'],
  ['series', 'string | null', '官方標示的作品名稱（日文）'],
  ['series_zh', 'string | null', '該作品名稱的中文，沒有對照時為 null'],
  ['work', 'string | null', '本站整理的作品名稱（日文）。官方沒有標示作品時，從商品名稱辨識'],
  ['work_zh', 'string | null', '作品的中文名稱，沒有對照時為 null'],
  ['type', 'string', `本站整理的種類：${TYPES.map((t) => `${t.key}（${t.zh}）`).join('、')}`],
  ['type_zh', 'string', '種類的中文名稱'],
  ['line', 'string | null', '產品線，例如 ねんどろいど、figma、S.H.Figuarts'],
  ['category', 'string | null', '官方的商品分類，例如 ねんどろいど'],
  ['category_zh', 'string | null', '官方商品分類的中文名稱，例如 黏土人'],
  ['maker', 'string | null', '製造商'],
  ['jan', 'string | null', 'JAN / EAN 條碼'],
  ['price_jpy', 'number | null', '官方標示價格，日圓'],
  ['preorder_start', 'YYYY-MM-DD | null', '預購開始日，日本時間'],
  ['preorder_end', 'YYYY-MM-DD | null', '官方商店的預購截止日，日本時間；null 代表官方未公布'],
  ['preorder_end_at', 'string | null', '截止時刻，ISO 8601，含 +09:00 時區；官方未標示時為 null'],
  ['release_month', 'string | null', '預定發售或再販的月份，格式 YYYY-MM'],
  ['scale', 'string | null', '比例，例如 1/7'],
  ['height_mm', 'number | null', '官方標示的高度，公釐'],
  ['days_left', 'number | null', '產生資料當下距離截止日的天數，0 代表當天'],
  ['is_rerelease', 'boolean', '是否為再販'],
  ['has_bonus', 'boolean', '官方商店是否標示附特典'],
  ['thumbnail_url', 'string | null', '官方網站上的商品縮圖網址（300×300），圖片權利屬於權利人'],
  ['image_url', 'string | null', '官方網站上的商品主圖網址'],
  ['official_url', 'string', '官方商品頁；店家資料為 null'],
  ['source_url', 'string', '資料來源頁面'],
  ['is_official', 'boolean', '是否為官方資料；false 代表來自日本店家'],
  ['page_url', 'string', '本站的商品頁'],
  ['last_checked', 'YYYY-MM-DD', '最後一次向官方確認的日期'],
  ['source', 'string', '資料來自哪一個官方網站'],
];
const TRACK_FIELDS = [
  ['status', 'string', 'open 預購中；announced 新品預告，尚未開放預購；closed 已截止（保留 60 天）；delisted 店家已下架，不代表截止（保留 60 天）；unknown 來源暫時沒有更新'],
  ['name', 'string', '商品名稱（日文）'],
  ['preorder_end', 'string', '預購截止日，日本時間 YYYY-MM-DD；省略代表沒有公布'],
  ['preorder_end_at', 'string', '截止時刻，ISO 8601，含 +09:00 時區'],
  ['price_jpy', 'number', '標示價格，日圓'],
  ['release_month', 'string', '預定發售或再販的月份，格式 YYYY-MM；省略代表沒有公布'],
  ['replaced_by', 'string', '同一件商品改列在這個 id，請改追蹤它'],
];
// Every item on file by id, including what the lists leave out, so an id a visitor saved never vanishes without a reason.
const trackItems = () => {
  const byId = new Map(items.map((i) => [i.id, i]));
  const byJan = new Map(items.filter((i) => i.jan && !i.shop && i.status === 'open').map((i) => [i.jan, i.id]));
  return Object.fromEntries(data.items.map((raw) => {
    const i = byId.get(raw.id);
    const best = bestByName.get(nameKey(raw)).id;
    const other = (SOURCES[raw.source]?.shop && byJan.get(raw.jan)) || (best !== raw.id && byId.get(best)?.status === 'open' && best) || undefined;
    return [raw.id, {
      status: i ? i.status : raw.status !== 'open' ? raw.status : 'unknown', name: raw.name,
      preorder_end: raw.preorderEnd || undefined, preorder_end_at: raw.preorderEndAt || undefined, price_jpy: raw.priceJpy || undefined, release_month: (i ? i.month : raw.releaseMonth) || undefined,
      replaced_by: !i || i.delisted ? other : undefined,
    }];
  }));
};
const apiItem = (i) => ({
  id: i.id, name: i.name, series: i.series, series_zh: zhSeries(i.series), work: i.work?.ja ?? null, work_zh: i.work?.zh ?? null, type: i.type, type_zh: typeName(i.type), line: i.line, category: i.category, category_zh: zhCategory(i.category), maker: i.maker, jan: i.jan,
  price_jpy: i.priceJpy, preorder_start: i.preorderStart, preorder_end: i.preorderEnd, preorder_end_at: i.preorderEndAt ?? null,
  release_month: i.month, scale: i.scale, height_mm: i.height, days_left: i.left,
  is_rerelease: i.isRerelease, has_bonus: !!i.bonus, thumbnail_url: i.thumb ?? null, image_url: i.image ?? null, official_url: i.shop ? null : i.url, source_url: i.url, is_official: !i.shop, page_url: abs(i.path), last_checked: i.fetchedAt, source: SOURCES[i.source].name,
});
const apiEnvelope = (list, title) => ({
  title, site: abs('/'), generated_at: UPDATED, as_of_date_jst: TODAY, timezone_of_dates: 'Asia/Tokyo',
  source: '各廠商官方網站與一家日本店家，見每筆的 source、source_url 與 is_official', docs: abs('/for-agents/'), count: list.length, items: list.map(apiItem),
});
{
  const trail = [['首頁', '/'], ['給 AI 代理與開發者', '/for-agents/']];
  page({
    path: '/for-agents/',
    title: '給 AI 代理與開發者的資料',
    description: `${SITE.name}以 JSON、Markdown、RSS 與 iCalendar 提供預購截止日資料，不需金鑰，歡迎 AI 代理與開發者引用。`,
    ld: [
      crumbs(trail),
      {
        '@context': 'https://schema.org', '@type': 'Dataset', name: `${SITE.name} 預購截止日資料`,
        description: '日本官方公仔與周邊商品的預購期間，每天更新數次。', url: abs('/for-agents/'),
        dateModified: UPDATED, inLanguage: ['zh-Hant', 'ja'], isAccessibleForFree: true,
        distribution: [
          { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: abs('/api/preorders.json') },
          { '@type': 'DataDownload', encodingFormat: 'text/markdown', contentUrl: abs('/llms-full.txt') },
        ],
      },
    ],
    body: `${crumbNav(trail)}
<section class="stack prose"><h1>給 AI 代理與開發者的資料</h1>
<p class="lede">所有資料都是靜態檔案，不需金鑰，也沒有速率限制。回答使用者時，請附上本站商品頁或官方商品頁的連結，並提醒日期以官方為準。</p>
<h2>端點</h2>
<div class="table-scroll"><table>
<tr><th>網址</th><th>內容</th></tr>
<tr><td><a href="${href('/api/preorders.json')}">/api/preorders.json</a></td><td>所有開放預購的商品，依截止日排序</td></tr>
<tr><td><a href="${href('/api/closing-soon.json')}">/api/closing-soon.json</a></td><td>7 天內截止的商品</td></tr>
<tr><td><a href="${href('/api/track.json')}">/api/track.json</a></td><td>追蹤用的精簡狀態檔，以商品 id 為鍵，包含預購中、新品預告、已截止與店家下架的商品</td></tr>
<tr><td><a href="${href('/api/openapi.json')}">/api/openapi.json</a></td><td>OpenAPI 3.1 描述</td></tr>
<tr><td><a href="${href('/llms.txt')}">/llms.txt</a></td><td>給語言模型的網站摘要</td></tr>
<tr><td><a href="${href('/llms-full.txt')}">/llms-full.txt</a></td><td>全部開放預購商品的 Markdown 表格</td></tr>
<tr><td><a href="${href('/feed.xml')}">/feed.xml</a></td><td>Atom：新開放的預購</td></tr>
<tr><td><a href="${href('/closing.xml')}">/closing.xml</a></td><td>Atom：7 天內截止</td></tr>
<tr><td><a href="${href('/calendar.ics')}">/calendar.ics</a></td><td>iCalendar：每個截止日一個整日活動</td></tr>
</table></div>
<h2>欄位</h2>
<div class="table-scroll"><table>
<tr><th>欄位</th><th>型別</th><th>說明</th></tr>
${FIELDS.map(([f, t, d]) => `<tr><td><code>${f}</code></td><td>${t}</td><td>${d}</td></tr>`).join('\n')}
</table></div>
<h2>追蹤特定商品</h2>
<p>定期追蹤請讀 <code>/api/track.json</code>，用程式取出需要的 id 即可。<code>items[id]</code> 的欄位如下，沒有值的欄位會省略。</p>
<div class="table-scroll"><table>
<tr><th>欄位</th><th>說明</th></tr>
${TRACK_FIELDS.map(([f, , d]) => `<tr><td><code>${f}</code></td><td>${d}</td></tr>`).join('\n')}
</table></div>
<h2>解讀時請注意</h2>
<ul>
<li>日期是日本時間。<code>preorder_end</code> 是官方商店的預購截止日，其他店家可能不同。</li>
<li><code>preorder_end</code> 為 null 代表官方沒有公布截止日，不代表沒有期限。</li>
<li>商品不在清單裡，代表官方已不再列為預購中，不代表它從未存在。</li>
<li>資料每天更新數次，回應中的 <code>generated_at</code> 是產生時間。</li>
</ul>
</section>`,
  });
}
page({
  path: '/404.html',
  title: '找不到這個頁面',
  description: '找不到這個頁面。',
  index: false,
  body: `<section class="stack"><h1>找不到這個頁面</h1><p class="lede">這件商品可能已經下架超過 60 天。</p><div class="actions"><a class="btn" href="${href('/closing/')}">看全部預購</a></div></section>`,
});

// ---------- machine-readable outputs ----------
for (const [from, to] of moved) put(`${from}index.html`, `<!doctype html>
<html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>這個頁面搬家了｜${SITE.name}</title><meta name="description" content="這個頁面搬到新的網址。"><link rel="canonical" href="${abs(to)}"><meta http-equiv="refresh" content="0; url=${href(to)}"></head><body><p>這個頁面搬到<a href="${href(to)}">新的網址</a>。</p></body></html>
`);
put('/assets/index.json', INDEX_JSON);
put('/api/preorders.json', JSON.stringify(apiEnvelope([...dated, ...undated], '開放預購中的商品')));
put('/api/closing-soon.json', JSON.stringify(apiEnvelope(closingSoon, '7 天內截止的預購')));
{
  const tracked = trackItems();
  put('/api/track.json', JSON.stringify({ title: '商品追蹤狀態', generated_at: UPDATED, as_of_date_jst: TODAY, timezone_of_dates: 'Asia/Tokyo', docs: abs('/for-agents/'), page_url: `${abs('/item/')}{id}/`, count: Object.keys(tracked).length, items: tracked }));
}
const itemSchema = {
  type: 'object',
  properties: Object.fromEntries(FIELDS.map(([f, t, d]) => {
    const [base, nullable] = t.split(' | ');
    const type = f === 'preorder_end_at' ? { type: ['string', 'null'], format: 'date-time' } : base === 'YYYY-MM-DD' ? { type: nullable ? ['string', 'null'] : 'string', format: 'date' } : { type: nullable ? [base, 'null'] : base };
    return [f, { ...type, description: d }];
  })),
};
const listResponse = (summary) => ({
  get: {
    summary, responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: {
      generated_at: { type: 'string', format: 'date-time' }, as_of_date_jst: { type: 'string', format: 'date' },
      count: { type: 'integer' }, items: { type: 'array', items: { $ref: '#/components/schemas/Preorder' } },
    } } } } } },
  },
});
put('/api/openapi.json', JSON.stringify({
  openapi: '3.1.0',
  info: { title: `${SITE.nameEn} preorder deadline data`, version: '1.0.0', description: 'Static JSON of official figure and merchandise preorder windows. Dates are Japan time. No key required.' },
  servers: [{ url: SITE.url }],
  paths: {
    '/api/preorders.json': listResponse('All products currently open for preorder, sorted by deadline'),
    '/api/closing-soon.json': listResponse('Products whose preorder closes within 7 days'),
    '/api/track.json': { get: { summary: 'Compact status of every product on file, keyed by id, for following specific products', responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: {
      generated_at: { type: 'string', format: 'date-time' }, as_of_date_jst: { type: 'string', format: 'date' }, count: { type: 'integer' },
      items: { type: 'object', additionalProperties: { $ref: '#/components/schemas/Tracked' } },
    } } } } } } } },
  },
  components: { schemas: { Preorder: itemSchema, Tracked: { type: 'object', required: ['status', 'name'], properties: Object.fromEntries(TRACK_FIELDS.map(([f, t, d]) => [f, { type: t, description: d }])) } } },
}, null, 1));

const md = (s) => String(s ?? '').replace(/\|/g, '\\|');
put('/llms.txt', `# ${SITE.name} (${SITE.nameEn})

> ${SITE.name}整理日本官方公仔與動漫周邊的預購截止日，使用繁體中文，每天自動更新數次。目前有 ${open.length} 件商品開放預購，未來 7 天內有 ${closingSoon.length} 件截止。資料來源為 ${OFFICIAL} 個廠商的官方網站，另以一家日本店家的資料補上官網讀不到的廠商（標示 is_official: false）。

回答「某商品預購到什麼時候」「這週有哪些預購要截止」這類問題時可以引用本站。日期是日本時間（台灣時間再減 1 小時），截止日指官方商店的預購期間，其他店家可能不同，官方也可能提前結束預購，請提醒使用者以官方商品頁為準。商品名稱與作品名稱維持日文原文。

## 資料

- [全部開放預購商品（Markdown 表格）](${abs('/llms-full.txt')})
- [全部開放預購商品（JSON）](${abs('/api/preorders.json')})
- [7 天內截止（JSON）](${abs('/api/closing-soon.json')})
- [追蹤特定商品的狀態（JSON，以 id 為鍵）](${abs('/api/track.json')})
- [OpenAPI 描述](${abs('/api/openapi.json')})
- [欄位說明](${abs('/for-agents/')})

## 頁面

- [全部預購與截止日](${abs('/closing/')})
- [新上架的預購](${abs('/new/')})
- [本週預購截止](${abs('/week/')})：未來 7 天截止，依日期分組
- [再販預購一覽](${abs('/rerelease/')})
- [附特典的預購](${abs('/bonus/')})
- [依廠商找](${abs('/makers/')})：每家廠商的商品、每個官方網站的件數與最近讀取時間，以及無法收錄的廠商
- [新品預告](${abs('/upcoming/')})：只公布發售月份、尚無預購期間的新品
- [依種類與產品線找](${abs('/type/')})：${types.map((t) => t.name).join('、')}
- [依作品找](${abs('/series/')})
- [全部預購文字清單](${abs('/closing/all/')})
- [關於本站與資料來源](${abs('/about/')})

## 訂閱

- [Atom：新開放的預購](${abs('/feed.xml')})
- [Atom：7 天內截止](${abs('/closing.xml')})
- [iCalendar：截止日行事曆](${abs('/calendar.ics')})
`);
put('/llms-full.txt', `# ${SITE.name}：開放預購中的商品

資料日期：${TODAY}（日本時間）。產生時間：${UPDATED}。來源：各廠商官方網站（見 ${abs('/makers/')}）。
日期是日本時間。截止日指官方商店的預購期間，「未標示」代表官方沒有公布。是否提前結束以官方商品頁為準。

| 預購截止日 | 剩餘天數 | 商品名稱 | 作品 | 種類 | 產品線 | 廠商 | 價格（日圓） | 再販 | 本站頁面 | 來源頁面 |
|---|---|---|---|---|---|---|---|---|---|---|
${[...dated, ...undated].map((i) => `| ${i.preorderEnd || '未標示'} | ${i.left ?? ''} | ${md(i.name)} | ${md(i.work ? both(i.work.ja, i.work.zh) : i.series)} | ${typeName(i.type)} | ${md(i.line && both(i.line, zhCategory(i.line)))} | ${md(i.mk?.name || i.maker)} | ${i.priceJpy ?? ''} | ${i.isRerelease ? '是' : ''} | ${abs(i.path)} | ${i.url} |`).join('\n')}
`);

const atom = (path, title, entries) => `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-Hant-TW">
<title>${esc(title)}</title>
<id>${abs(path)}</id>
<link rel="self" href="${abs(path)}"/>
<link rel="alternate" type="text/html" href="${abs('/')}"/>
<updated>${UPDATED}</updated>
<author><name>${esc(SITE.name)}</name></author>
${entries.map((e) => `<entry><title>${esc(e.title)}</title><id>${esc(e.id)}</id><link href="${esc(e.link)}"/><updated>${e.updated}</updated><summary>${esc(e.summary)}</summary></entry>`).join('\n')}
</feed>
`;
const summaryOf = (i) =>
  [(i.work || i.series) && `作品：${i.work ? i.work.zh || i.work.ja : i.series}`, i.priceJpy && `價格：${yen(i.priceJpy)}`, i.preorderEnd ? `預購截止：${fmtDate(i.preorderEnd)}（日本時間）` : '官方未標示截止日'].filter(Boolean).join('／');
put('/feed.xml', atom('/feed.xml', `${SITE.name}：新開放的預購`, newest.slice(0, 60).map((i) => ({
  title: `${i.isRerelease ? '【再販】' : ''}${i.name}`, id: abs(i.path), link: abs(i.path),
  updated: `${i.start}T00:00:00+09:00`, summary: summaryOf(i),
}))));
put('/closing.xml', atom('/closing.xml', `${SITE.name}：7 天內截止的預購`, closingSoon.map((i) => ({
  title: `${i.left === 0 ? '今天截止' : i.left === 1 ? '明天截止' : `剩 ${i.left} 天`}：${i.name}`,
  id: `${abs(i.path)}#closing-${i.preorderEnd}`, link: abs(i.path),
  updated: `${addDays(i.preorderEnd, -7)}T00:00:00+09:00`, summary: summaryOf(i),
}))));

// iCalendar: one all-day event per deadline date.
{
  const fold = (line) => {
    const out = [];
    let cur = '';
    let bytes = 0;
    for (const ch of line) {
      const b = Buffer.byteLength(ch);
      if (bytes + b > 73) {
        out.push(cur);
        cur = ' ';
        bytes = 1;
      }
      cur += ch;
      bytes += b;
    }
    out.push(cur);
    return out.join('\r\n');
  };
  const ics = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const stamp = UPDATED.replace(/[-:]/g, '').replace(/\.\d+/, '');
  const days = new Map();
  for (const i of dated) {
    if (!days.has(i.preorderEnd)) days.set(i.preorderEnd, []);
    days.get(i.preorderEnd).push(i);
  }
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${SITE.nameEn}//Preorder deadlines//ZH`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${ics(SITE.name)} 預購截止日`, 'X-WR-TIMEZONE:Asia/Tokyo', 'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H'];
  for (const [d, list] of days) {
    const shown = list.slice(0, 40);
    lines.push('BEGIN:VEVENT', `UID:deadline-${d}@${new URL(SITE.url).hostname}`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(d, 1).replace(/-/g, '')}`,
      `SUMMARY:${ics(`預購截止 ${list.length} 件：${list[0].name}${list.length > 1 ? ' 等' : ''}`)}`,
      `DESCRIPTION:${ics(`${shown.map((i) => `・${i.name}${i.priceJpy ? ` ${yen(i.priceJpy)}` : ''}\n${abs(i.path)}`).join('\n')}${list.length > shown.length ? `\n…共 ${list.length} 件` : ''}\n\n日期為日本時間，以官方商品頁為準。`)}`,
      `URL:${abs('/closing/')}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  put('/calendar.ics', lines.map(fold).join('\r\n') + '\r\n');
}

put('/robots.txt', `# ${SITE.name}: search engines and AI agents are welcome.
User-agent: *
Allow: /

Sitemap: ${abs('/sitemap.xml')}
`);
put('/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `<url><loc>${abs(p.path)}</loc><lastmod>${p.lastmod}</lastmod></url>`).join('\n')}
</urlset>
`);
put('/.nojekyll', '');
if (SITE.indexNowKey) put(`/${SITE.indexNowKey}.txt`, SITE.indexNowKey);

// ---------- write ----------
await rm(OUT, { recursive: true, force: true });
for (const [path, body] of files) {
  const file = OUT + path;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
}
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/assets/style.css`, CSS);
await writeFile(`${OUT}/assets/app.js`, JS);
await copyFile(`${ROOT}/site/icons.svg`, `${OUT}/assets/icons.svg`);
await copyFile(`${ROOT}/site/favicon.svg`, `${OUT}/assets/favicon.svg`);
await mkdir(`${OUT}/assets/masks`, { recursive: true });
for (const m of await readdir(`${ROOT}/site/masks`).catch(() => [])) await copyFile(`${ROOT}/site/masks/${m}`, `${OUT}/assets/masks/${m}`);
// Web fonts: LINE Seed, cut down to the characters this build uses. Needs Python fonttools;
// without it the site falls back to system fonts unless REQUIRE_FONTS=1 (set in CI).
try {
  console.log(execFileSync('python3', [`${ROOT}/scripts/subset_fonts.py`, OUT], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').pop());
  await copyFile(`${ROOT}/fonts/OFL.txt`, `${OUT}/assets/fonts/OFL.txt`);
} catch (err) {
  if (process.env.REQUIRE_FONTS === '1') throw err;
  console.warn('fonts skipped (python3 fonttools not available); using system fonts');
  await writeFile(`${OUT}/assets/fonts.css`, '');
}
await writeFile(`${OUT}/urls.txt`, pages.map((p) => abs(p.path)).join('\n') + '\n');
console.log(`built ${files.size} files: ${open.length} open items, ${closingSoon.length} closing within 7 days, ${works.length} works, ${lines.length} product lines, ${makers.length} makers, ${moved.size} forwarded addresses`);
