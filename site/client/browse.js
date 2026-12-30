// Filtering and sorting of product lists. The top half has no DOM in it: the build uses it to write the filter
// panel into the page, the browser uses it to answer clicks. The address bar always holds the current filters,
// so a filtered list can be bookmarked, shared and returned to with the back button.
import { cards, countGroups, daysLeft, esc, groupKey, icon, isOpen, jstDate, SORTS, ymLong } from './card.js';
import { fold, hits, tokens } from './data.js';

export const PAGE_SIZE = 60;
const PRICES = [[1, 5000, '¥5,000 以下'], [5000, 10000, '¥5,000 到 10,000'], [10000, 20000, '¥10,000 到 20,000'], [20000, 40000, '¥20,000 到 40,000'], [40000, Infinity, '¥40,000 以上']];
const DUE = [['3', '3 天內截止'], ['7', '7 天內截止'], ['30', '30 天內截止'], ['any', '官方有截止日']];
const STATUS = [['open', '預購中'], ['announced', '新品預告']];
const EXTRA = [['re', '再販'], ['bo', '附特典'], ['off', '只看官方資料'], ['fav', '我收藏的']];

// name, title, value of a product (for the ones that take several values), and how a value is written
const FACETS = [
  { f: 'type', title: '種類', of: (i) => i.ty },
  { f: 'work', title: '作品', of: (i) => i.wk, find: '找作品' },
  { f: 'maker', title: '廠商', of: (i) => i.mk, find: '找廠商' },
  { f: 'line', title: '產品線', of: (i) => i.ln, find: '找產品線' },
  { f: 'status', title: '狀態', of: (i) => i.x || 'open' },
  { f: 'due', title: '截止日', one: true },
  { f: 'price', title: '價格', of: (i) => (i.p ? String(PRICES.findIndex(([a, b]) => i.p >= a && i.p < b)) : null) },
  { f: 'month', title: '出貨月份', of: (i) => i.m || null },
  { f: 'scale', title: '比例', of: (i) => i.sc || null },
  { f: 'extra', title: '其他條件', all: true },
];
const TOP = 7; // values shown before "show all"

export const emptyState = () => ({ q: '', d: '', sort: '', ...Object.fromEntries(FACETS.map(({ f }) => [f, []])) });
export function readState(search) {
  const params = new URLSearchParams(search);
  const state = emptyState();
  state.q = (params.get('q') || '').trim();
  state.d = /^\d{4}-\d{2}-\d{2}$/.test(params.get('d') || '') ? params.get('d') : '';
  state.sort = SORTS[params.get('sort')] ? params.get('sort') : '';
  for (const { f } of FACETS) state[f] = (params.get(f) || '').split(',').filter(Boolean);
  return state;
}
export function writeState(state) {
  const params = new URLSearchParams();
  for (const k of ['q', 'd', 'sort']) if (state[k]) params.set(k, state[k]);
  for (const { f } of FACETS) if (state[f].length) params.set(f, state[f].join(','));
  const s = params.toString().replace(/%2C/g, ',').replace(/%2F/g, '/');
  return s ? `?${s}` : '';
}

const dueTest = (v, i, now) => {
  const d = i.x ? null : daysLeft(i.e, i.a, now);
  return d !== null && d >= 0 && (v === 'any' || d <= Number(v));
};
const extraTest = (v, i, favs) => (v === 'fav' ? !!favs[i.id] : v === 'off' ? !i.sh : !!i[v]);
function passes(i, state, words, { favs, now }, skip) {
  if (!i.x && !isOpen(i, now)) return false; // closed since the site was built
  if (state.d && i.e !== state.d) return false;
  if (words.length && !hits(i.k, words)) return false;
  for (const { f, of, all } of FACETS) {
    const want = state[f];
    if (!want.length || f === skip) continue;
    if (f === 'due') { if (!dueTest(want[0], i, now)) return false; }
    else if (all) { if (!want.every((v) => extraTest(v, i, favs))) return false; }
    else if (!want.includes(of(i))) return false;
  }
  return true;
}
export function select(items, state, ctx = {}) {
  const c = { favs: {}, ...ctx };
  const words = tokens(state.q);
  return items.filter((i) => passes(i, state, words, c)).sort(SORTS[state.sort || c.sort || 'end'][1]);
}

// [value, label, count] of one facet, counted with every other filter applied.
function values(facet, items, state, words, c, names) {
  const { f, of } = facet;
  const pool = items.filter((i) => passes(i, state, words, c, f));
  if (f === 'due') return DUE.map(([v, t]) => [v, t, pool.filter((i) => dueTest(v, i, c.now)).length]);
  if (f === 'extra') return EXTRA.map(([v, t]) => [v, t, pool.filter((i) => extraTest(v, i, c.favs)).length]);
  const n = new Map();
  for (const i of pool) { const v = of(i); if (v !== null && v !== undefined) n.set(v, (n.get(v) || 0) + 1); }
  for (const v of state[f]) if (!n.has(v)) n.set(v, 0);
  const label = (v) => (f === 'price' ? PRICES[v]?.[2] : f === 'month' ? ymLong(v) : f === 'status' ? STATUS.find(([k]) => k === v)?.[1] : f === 'scale' ? v : names[f].get(v)) || v;
  const rows = [...n].map(([v, k]) => [v, label(v), k]);
  if (f === 'price' || f === 'month') return rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (f === 'status') return rows.sort((a) => (a[0] === 'open' ? -1 : 1));
  return rows.sort((a, b) => b[2] - a[2] || (a[1] < b[1] ? -1 : 1));
}
export const namesOf = (data) => ({
  type: new Map(Object.entries(data.types)),
  ...Object.fromEntries([['work', 'works'], ['maker', 'makers'], ['line', 'lines']].map(([f, k]) => [f, new Map(data[k].map((d) => [d[0], d[2] || d[1]]))])),
});

// ui: { open: facets unfolded by the visitor, all: facets showing every value, find: { facet: text } }
export function panel(items, state, { names, hide = [], ui = {}, ...ctx }) {
  const c = { favs: {}, ...ctx };
  const words = tokens(state.q);
  return FACETS.map((facet) => {
    const { f, title, one, find } = facet;
    if (hide.includes(f)) return '';
    const rows = values(facet, items, state, words, c, names).filter(([v, , n]) => n || state[f].includes(v));
    if (rows.length < 2 && !state[f].length && f !== 'extra') return '';
    if (!rows.length) return '';
    const typed = find && ui.find?.[f] ? fold(ui.find[f]) : '';
    const picked = rows.filter(([v]) => state[f].includes(v));
    const rest = rows.filter(([v]) => !state[f].includes(v));
    const wide = ui.all?.includes(f) || f === 'type';
    const list = typed ? rows.filter(([, t]) => fold(t).includes(typed)).slice(0, 40) : wide ? rows : [...picked, ...rest.slice(0, Math.max(TOP - picked.length, 3))];
    const shown = f === 'month' || f === 'price' ? (wide ? rows : rows.filter((r, n) => n < TOP || state[f].includes(r[0]))) : list;
    const unfolded = ui.open ? ui.open.includes(f) : ['type', 'work', 'maker'].includes(f) || state[f].length > 0;
    return `<details class="facet" data-f="${f}"${unfolded ? ' open' : ''}><summary>${title}${state[f].length ? `<b>${state[f].length}</b>` : ''}</summary>${find && rows.length > TOP ? `<input type="search" class="facet-find" data-find="${f}" placeholder="${find}" aria-label="${find}" value="${esc(ui.find?.[f] || '')}" autocomplete="off">` : ''}<ul>${shown.map(([v, t, n]) => `<li><label${n ? '' : ' class="none"'}><input type="${one ? 'radio' : 'checkbox'}" name="${f}" value="${esc(v)}"${state[f].includes(v) ? ' checked' : ''}><span>${esc(t)}</span><small>${n}</small></label></li>`).join('') || '<li class="note">找不到，換個寫法試試</li>'}</ul>${!typed && rows.length > shown.length ? `<button type="button" class="facet-all" data-all="${f}">看全部 ${rows.length} 個</button>` : ''}</details>`;
  }).join('');
}

// The filters in force, as chips that can be taken off one by one.
export function chips(state, names, hide = []) {
  const out = [];
  if (state.q) out.push(['q', '', `「${state.q}」`]);
  if (state.d) out.push(['d', '', `${Number(state.d.slice(5, 7))}/${Number(state.d.slice(8))} 截止`]);
  for (const { f } of FACETS) for (const v of state[f]) {
    if (hide.includes(f)) continue;
    const t = f === 'due' ? DUE.find(([k]) => k === v)?.[1] : f === 'extra' ? EXTRA.find(([k]) => k === v)?.[1] : f === 'price' ? PRICES[v]?.[2] : f === 'month' ? ymLong(v) : f === 'status' ? STATUS.find(([k]) => k === v)?.[1] : f === 'scale' ? v : names[f].get(v);
    out.push([f, v, t || v]);
  }
  return out;
}

// ---- in the browser: one list per page ----
export function startBrowse(root, { load, favs }) {
  const base = JSON.parse(root.dataset.base || '{}'); // what this page is about, e.g. {"type":["scale"]}
  const hide = [...Object.keys(base), ...(root.dataset.hide || '').split(' ').filter(Boolean)];
  const home = root.dataset.sort || 'end'; // the page's own order
  const main = root.querySelector('.browse-main');
  const shelf = root.querySelector('.shelf');
  const form = root.querySelector('.facets form');
  const facets = form.querySelector('.facet-list');
  const box = form.querySelector('.facet-q input'); // search inside this list
  const aside = root.querySelector('.facets');
  const sheet = document.getElementById('filter-sheet');
  const sort = root.querySelector('.browse-sort select');
  const count = root.querySelector('.browse-count');
  const active = root.querySelector('.browse-active');
  const more = root.querySelector('.browse-more');
  const ui = { open: null, all: [], find: {} };
  let data = null, names = null, items = null, state = readState(location.search), list = null, shown = Number(root.dataset.shown) || 0;
  const defaults = JSON.parse(root.dataset.default || '{}'); // applied while the visitor has not chosen otherwise, e.g. {"status":["open"]}
  const ctx = () => ({ favs: favs(), sort: home });
  // "All preorders" shows open ones only, until the visitor searches or picks a status.
  const effective = () => {
    const s = { ...state };
    for (const f in defaults) if (!s[f].length && !s.q) s[f] = defaults[f];
    return s;
  };
  const filtered = () => state.q || state.d || FACETS.some(({ f }) => state[f].length);

  const drawPanel = () => {
    // Redrawing must not take the keyboard away from the box or tick mark the visitor is on.
    const el = document.activeElement;
    const mark = !facets.contains(el) ? '' : el.dataset.find ? `[data-find="${el.dataset.find}"]` : el.name ? `[name="${el.name}"][value="${CSS.escape(el.value)}"]` : '';
    const at = el.dataset?.find ? el.selectionStart : null;
    facets.innerHTML = panel(items, effective(), { ...ctx(), names, hide, ui });
    const again = mark && facets.querySelector(mark);
    if (again) { again.focus({ preventScroll: true }); if (at !== null) again.setSelectionRange(at, at); }
    if (box !== el) box.value = state.q;
  };
  function draw({ keep = false } = {}) {
    const s = effective();
    const order = s.sort || home;
    list = select(items, s, ctx());
    shown = Math.min(list.length, keep && shown ? shown : PAGE_SIZE);
    const groups = countGroups(list, order);
    shelf.innerHTML = cards(list.slice(0, shown), { sort: order, counts: groups, base: document.body.dataset.base });
    if (!list.length) shelf.innerHTML = `<li class="shelf-none"><h2>沒有符合的商品</h2><p>${state.q ? '換個關鍵字，或用日文名稱試試。' : '少選幾個條件看看。'}</p><button type="button" class="btn js-clear">清除條件</button></li>`;
    count.innerHTML = `<b>${list.length.toLocaleString('en-US')}</b> 件`;
    const chosen = chips(state, names, []);
    active.innerHTML = chosen.map(([f, v, t]) => `<button type="button" data-off="${f}" data-v="${esc(v)}" aria-label="取消條件 ${esc(t)}">${esc(t)}${icon('close')}</button>`).join('') + (chosen.length > 1 ? '<button type="button" class="js-clear plain">全部清除</button>' : '');
    active.hidden = !chosen.length;
    const n = chosen.filter(([f]) => f !== 'q').length;
    root.querySelectorAll('.js-filter-n').forEach((el) => { el.textContent = n; el.hidden = !n; });
    sheet.querySelector('.js-apply').textContent = `看 ${list.length.toLocaleString('en-US')} 件`;
    if (sort) sort.value = order;
    drawMore();
    root.dispatchEvent(new CustomEvent('yoyaku:cards', { bubbles: true }));
  }
  function drawMore() {
    more.hidden = shown >= list.length;
    more.querySelector('button').textContent = `再看 ${Math.min(PAGE_SIZE, list.length - shown)} 件`;
    more.querySelector('p').textContent = `已顯示 ${shown.toLocaleString('en-US')} 件，共 ${list.length.toLocaleString('en-US')} 件`;
  }
  const ready = () => (data ? Promise.resolve() : load().then((d) => {
    data = d; names = namesOf(d);
    items = d.items.filter((i) => passes(i, { ...emptyState(), ...base }, [], { favs: {} }) && (!root.dataset.since || i.s >= root.dataset.since));
  }));
  const save = () => history.replaceState({ ...history.state, shown }, '', location.pathname + writeState(state) + location.hash);
  const change = (redrawPanel = true) => { save(); draw(); if (redrawPanel) drawPanel(); save(); };
  const act = (fn) => ready().then(fn, () => { count.textContent = '清單暫時讀不到，請重新整理。'; });

  form.addEventListener('change', (ev) => {
    const { name: f, value, type, checked } = ev.target;
    if (!f || ev.target === box) return;
    act(() => {
      const now = effective()[f];
      if (type === 'radio') state[f] = [value];
      else state[f] = checked ? [...new Set([...now, value])] : now.filter((v) => v !== value);
      if (f === 'status' && !state[f].length && defaults[f]) state[f] = STATUS.map(([k]) => k).filter((k) => k !== value);
      change();
    });
  });
  let typing;
  form.addEventListener('input', (ev) => {
    const f = ev.target.dataset.find;
    if (f) act(() => { ui.find[f] = ev.target.value; drawPanel(); });
    if (ev.target === box) { clearTimeout(typing); typing = setTimeout(() => act(() => { state.q = box.value.trim(); change(); }), 160); }
  });
  form.addEventListener('submit', (ev) => ev.preventDefault());
  form.addEventListener('click', (ev) => {
    const all = ev.target.closest('[data-all]');
    if (all) act(() => { ui.all.push(all.dataset.all); drawPanel(); });
    const radio = ev.target.closest('input[type="radio"]'); // clicking a chosen deadline again takes it off
    if (radio && state[radio.name].includes(radio.value)) act(() => { state[radio.name] = []; change(); });
  });
  form.addEventListener('toggle', () => { ui.open = [...form.querySelectorAll('details[open]')].map((d) => d.dataset.f); }, true);
  const clear = () => act(() => { state = { ...emptyState(), sort: state.sort }; ui.find = {}; change(); box.value = ''; });
  document.addEventListener('click', (ev) => { if (ev.target.closest('.js-clear')) clear(); });
  active.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-off]');
    if (!b) return;
    act(() => {
      const f = b.dataset.off;
      if (f === 'q' || f === 'd') state[f] = ''; else state[f] = state[f].filter((v) => v !== b.dataset.v);
      change();
    });
  });
  if (sort) sort.addEventListener('change', () => act(() => { state.sort = sort.value === home ? '' : sort.value; change(false); }));
  more.querySelector('button').addEventListener('click', () => act(() => {
    if (!list) { list = select(items, effective(), ctx()); }
    const order = effective().sort || home;
    const groups = countGroups(list, order);
    const before = list[shown - 1];
    const next = list.slice(shown, shown + PAGE_SIZE);
    const first = shelf.children.length;
    shelf.insertAdjacentHTML('beforeend', cards(next, { sort: order, counts: groups, last: before && groups ? groupKey(before, order) : null, base: document.body.dataset.base }));
    shown += next.length;
    drawMore(); save();
    root.dispatchEvent(new CustomEvent('yoyaku:cards', { bubbles: true }));
    shelf.children[first]?.querySelector('a')?.focus({ preventScroll: true });
  }));

  // On small screens the same filter form opens as a sheet.
  let was = '';
  root.querySelectorAll('.js-open-filters').forEach((b) => b.addEventListener('click', () => act(() => {
    sheet.querySelector('.sheet-body').append(form);
    if (!list) draw({ keep: true });
    was = writeState(state);
    sheet.showModal();
  })));
  sheet.addEventListener('close', () => { aside.append(form); if (writeState(state) !== was) main.scrollIntoView({ block: 'start' }); });
  sheet.addEventListener('click', (ev) => { if (ev.target === sheet || ev.target.closest('.js-close')) sheet.close(); });
  document.addEventListener('yoyaku:favs', () => { if (data && state.extra.includes('fav')) { draw({ keep: true }); drawPanel(); } });

  // The page arrives with its first screen of products. Redraw only when the address asks for something else,
  // when the visitor comes back to a longer list, or when the page was built on an earlier day.
  shown = shelf.querySelectorAll('.case').length;
  const back = history.state || {};
  if (filtered() || state.sort || back.shown > shown || root.dataset.day !== jstDate()) {
    if (filtered() || state.sort) root.classList.add('loading');
    act(() => {
      shown = Math.max(back.shown || 0, PAGE_SIZE);
      draw({ keep: true }); drawPanel();
      if (back.y) scrollTo(0, back.y);
    }).then(() => root.classList.remove('loading'));
  } else {
    // Get the index ready while the visitor looks around, so the first click answers at once.
    const warm = () => ready().catch(() => {});
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 4000 }); else setTimeout(warm, 1500);
  }
  window.addEventListener('pagehide', () => history.replaceState({ ...history.state, shown, y: scrollY }, ''));
  window.addEventListener('popstate', () => { state = readState(location.search); act(() => { draw(); drawPanel(); }); });
}
