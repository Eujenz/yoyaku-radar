// Yoyaku front-end. Every page is complete without it, except the cabinet, which exists only in this browser.
import { card, daysLeft, esc, icon, isOpen, jstDate, md, setSprite, timing } from './card.js';
import { fold, unpack } from './data.js';
import { startBrowse } from './browse.js';
import { startSearch } from './search.js';
import { startCabinet } from './cabinet.js';
import { drop, favourites, follows, pieceOf, put, read, remember, saveFavs, setFavs, setFollow, stateName, toFav, toPiece, write } from './store.js';

const doc = document.body.dataset;
setSprite(doc.icons);
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
let loading = null;
const load = () => (loading ||= fetch(doc.index).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(unpack).catch((err) => { loading = null; throw err; }));

// ---- photos: square ones fill the niche; others stand on a blurred copy of themselves; missing ones become a silhouette ----
function fitPhoto(img) {
  const niche = img.parentNode;
  if (!img.naturalWidth || !niche?.classList?.contains('case-img')) return;
  const shape = img.naturalWidth / img.naturalHeight;
  if (niche.closest('.display')) niche.style.aspectRatio = Math.min(1.35, Math.max(0.8, shape));
  else if ((shape < 0.86 || shape > 1.17) && !niche.closest('.bay, .tile, .picks')) {
    niche.classList.add('boxed');
    niche.style.setProperty('--photo', `url("${img.currentSrc.replace(/["\\]/g, '\\$&')}")`);
  }
}
document.addEventListener('load', (ev) => { if (ev.target.tagName === 'IMG') fitPhoto(ev.target); }, true);
document.addEventListener('error', (ev) => {
  const img = ev.target;
  if (img.tagName !== 'IMG' || !img.parentNode?.classList.contains('case-img')) return;
  const host = img.closest('[data-id]');
  if (host) host.dataset.t = img.getAttribute('src');
  img.parentNode.classList.add('empty');
  img.outerHTML = icon(`t-${img.dataset.ty || 'figure'}`);
}, true);
$$('.case-img img').forEach((img) => { if (img.complete && img.naturalWidth) fitPhoto(img); });

// ---- deadlines stay right between two builds of the site ----
$$('[data-when]').forEach((el) => {
  const { e, a } = el.closest('[data-e]').dataset;
  const { cls, text, date } = timing({ e, a });
  el.className = `when ${cls}`;
  el.innerHTML = `${text}${date ? `<small>${date}</small>` : ''}`;
});
let clocks = $$('.clock[data-at]');
function tick() {
  clocks = clocks.filter((el) => {
    const s = Math.floor((Date.parse(el.dataset.at) - Date.now()) / 1000);
    if (s <= 0) { el.outerHTML = '<p class="clock-over">預購已截止</p>'; return false; }
    const parts = [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
    $$('b', el).forEach((b, n) => { b.textContent = n ? String(parts[n]).padStart(2, '0') : parts[n]; });
    return true;
  });
}
if (clocks.length) { tick(); setInterval(tick, 1000); }

// ---- a line at the foot of the screen that says what just happened, with a way back ----
const toast = document.createElement('div');
toast.className = 'toast';
toast.setAttribute('role', 'status');
document.body.append(toast);
let toastTimer;
function say(text, actions = []) {
  clearTimeout(toastTimer);
  toast.innerHTML = `<span>${esc(text)}</span>${actions.map(([t], n) => `<button type="button" data-n="${n}">${esc(t)}</button>`).join('')}`;
  toast.onclick = (ev) => { const b = ev.target.closest('button'); if (b) { toast.classList.remove('on'); actions[b.dataset.n][1](); } };
  toast.classList.add('on');
  toastTimer = setTimeout(() => toast.classList.remove('on'), 7000);
}

// ---- the cabinet button on every card and product page ----
function paint(root = document) {
  const favs = favourites();
  $$('.fav', root).forEach((b) => {
    const f = favs[b.closest('[data-id]').dataset.id];
    b.setAttribute('aria-pressed', String(!!f));
    b.dataset.st = f?.st || '';
    const label = $('.fav-label', b);
    if (label) label.textContent = f ? '已在我的展示櫃' : '放進我的展示櫃';
  });
  $$('.keep').forEach((box) => {
    const f = favs[box.closest('[data-id]').dataset.id];
    $('.states', box).hidden = !f;
    $$('.states button', box).forEach((b) => b.setAttribute('aria-pressed', String(!!f && (f.st || '') === b.dataset.st)));
  });
  const n = Object.keys(favs).length;
  $$('.js-fav-count').forEach((el) => { el.textContent = n; el.hidden = !n; });
}
function toggle(host) {
  const { id } = host.dataset, was = favourites()[id];
  if (was) {
    drop(id);
    say('已從展示櫃拿出來', [['復原', () => { favourites()[id] = was; saveFavs(); }]]);
  } else {
    const piece = pieceOf(host);
    put(piece);
    say('已放進展示櫃：想買', [
      ...(piece.x === 'announced' ? [] : [['我已經預購了', () => { put(piece, { st: 'pre' }); say('已標成「已預購」', [['看展示櫃', () => { location.href = `${doc.base}/cabinet/`; }]]); }]]),
      ['復原', () => drop(id)],
    ]);
  }
}
document.addEventListener('click', (ev) => {
  const fav = ev.target.closest('.fav');
  if (fav) { ev.preventDefault(); toggle(fav.closest('[data-id]')); return; }
  const st = ev.target.closest('.keep .states button');
  if (st) { put(pieceOf(st.closest('[data-id]')), { st: st.dataset.st }); say(`已標成「${stateName(st.dataset.st)}」`); }
});
document.addEventListener('yoyaku:favs', () => paint());

// ---- since the last visit: stored as { cur: today, prev: the visit before }, so the marks last the whole day ----
const today = jstDate();
let visit = read('yoyaku:lastVisit', {});
if (!visit.cur) visit = { cur: today, prev: null };
else if (visit.cur < today) visit = { cur: today, prev: visit.cur };
write('yoyaku:lastVisit', visit);
const markNew = () => { if (visit.prev) $$('.case[data-s]').forEach((li) => { if (li.dataset.s > visit.prev) li.classList.add('is-new'); }); };
const since = $('#since');
if (since && visit.prev) {
  const n = Object.entries(JSON.parse(since.dataset.days)).reduce((sum, [d, k]) => sum + (d > visit.prev ? k : 0), 0);
  if (n) { since.hidden = false; $('b', since).textContent = `${n} 件`; $('span', since).textContent = md(visit.prev); }
}

// ---- works, makers and lines the visitor follows ----
$$('.follow').forEach((b) => {
  const { follow: key, name } = b.dataset;
  const show = () => { const on = !!follows()[key]; b.setAttribute('aria-pressed', String(on)); $('span', b).textContent = on ? '追蹤中' : `追蹤「${name}」的新品`; };
  if (follows()[key]) setFollow(key, { n: name, u: location.pathname, d: today }); // looked at today
  show();
  b.hidden = false;
  b.addEventListener('click', () => {
    const on = !!follows()[key];
    setFollow(key, on ? null : { n: name, u: location.pathname, d: today });
    show();
    say(on ? `不再追蹤「${name}」` : `有新品時，首頁和展示櫃會告訴你`);
  });
});
const FOLLOW_KEY = { work: 'wk', maker: 'mk', line: 'ln', type: 'ty' };
const news = $('#following');
if (news && Object.keys(follows()).length) load().then((d) => {
  const all = Object.entries(follows());
  const fresh = d.items.filter((i) => i.s && all.some(([key, f]) => { const [kind, ...slug] = key.split(':'); return i[FOLLOW_KEY[kind]] === slug.join(':') && i.s > f.d; }))
    .sort((a, b) => (a.s < b.s ? 1 : -1));
  news.hidden = false;
  const tags = $('.js-follow-list', news);
  if (tags) tags.innerHTML = all.map(([key, f]) => {
    const [kind, ...slug] = key.split(':');
    const n = d.items.filter((i) => i[FOLLOW_KEY[kind]] === slug.join(':')).length, k = fresh.filter((i) => i[FOLLOW_KEY[kind]] === slug.join(':')).length;
    return `<li><a href="${esc(f.u)}">${esc(f.n)}<small>${k ? `<b>${k} 件新品</b>` : `${n} 件`}</small></a></li>`;
  }).join('');
  $('.js-follow-note', news).textContent = fresh.length ? `上次看過之後，追蹤的作品與廠商新增了 ${fresh.length} 件。` : '目前沒有新品，有的話會列在這裡。';
  $('.shelf', news).innerHTML = fresh.slice(0, 12).map((i) => card(i, { base: doc.base })).join('');
  dress(news);
}, () => {});

// ---- recently viewed ----
const product = $('.product[data-piece]');
const strip = $('#seen');
if (strip) {
  const list = read('yoyaku:seen', []).filter((i) => i && i.id && i.id !== product?.dataset.id).slice(0, 6);
  if (list.length >= (product ? 1 : 3)) { $('.shelf', strip).innerHTML = list.map((i) => card(i, { base: doc.base })).join(''); strip.hidden = false; }
}
if (product) {
  const piece = pieceOf(product);
  remember(piece);
  if (favourites()[piece.id]) put(piece); // refresh the stored copy
}

// ---- new cards on the page: hearts and marks ----
function dress(root) { paint(root); markNew(); }
document.addEventListener('yoyaku:cards', (ev) => dress(ev.target));
paint(); markNew();

// ---- the visitor's own cabinet on the home page ----
const mine = $('#my-cabinet');
if (mine) {
  const draw = () => {
    const all = Object.entries(favourites()).filter(([, f]) => f.st !== 'own');
    const soon = all.filter(([, f]) => { const d = daysLeft(f.e, f.a); return !f.st && isOpen(f) && d !== null && d <= 7; });
    mine.hidden = !all.length;
    $('.js-cabinet-note', mine).textContent = soon.length ? `想買的有 ${soon.length} 件在 7 天內截止。` : `收藏了 ${Object.keys(favourites()).length} 件，想買的 7 天內沒有要截止。`;
    $('.shelf', mine).innerHTML = all.sort((a, b) => (a[1].st || '' ? 1 : 0) - (b[1].st || '' ? 1 : 0) || ((a[1].e || '9') < (b[1].e || '9') ? -1 : 1)).slice(0, 6).map(([id, f]) => card(toPiece(id, f), { base: doc.base, saved: true, st: f.st })).join('');
  };
  draw();
  paint(mine);
}

// ---- the text a visitor can give to their own Muse: it carries their list, and says when a copied list is out of date ----
const muse = $('.muse');
if (muse) {
  const draw = () => {
    const favs = favourites();
    const ids = Object.keys(favs).filter((id) => /^[^\s<>"']+$/.test(id) && favs[id].st !== 'own').sort((a, b) => ((favs[a].e || '9') < (favs[b].e || '9') ? -1 : 1));
    muse.dataset.ids = [...ids].sort().join(' ');
    const note = $('.js-muse-note', muse), pre = $('pre', muse);
    if (!ids.length) {
      note.textContent = '你還沒有收藏商品。以下是「追蹤本週截止」的通用指令；先按愛心收藏，指令就會換成你的清單。';
      pre.textContent = muse.dataset.weekly;
      return;
    }
    const dated = ids.filter((id) => isOpen(favs[id]) && favs[id].e).length;
    const copied = read('yoyaku:muse', '');
    note.textContent = `你收藏的 ${ids.length} 件中，${dated} 件有截止日，可以倒數提醒${dated < ids.length ? `；其餘 ${ids.length - dated} 件只能在狀態改變時通知` : ''}。${copied && copied !== muse.dataset.ids ? '展示櫃和上次複製時不同，請重新複製貼給 Muse，它會取代舊清單。' : ''}`;
    pre.textContent = muse.dataset.cabinet.replace('{{IDS}}', () => ids.join('\n'));
  };
  draw();
  document.addEventListener('yoyaku:favs', draw);
  const copy = $('.js-muse-copy', muse), done = $('.js-muse-done', muse);
  copy.hidden = false;
  copy.addEventListener('click', () => {
    (navigator.clipboard ? navigator.clipboard.writeText($('pre', muse).textContent) : Promise.reject()).then(() => {
      if (muse.dataset.ids) write('yoyaku:muse', muse.dataset.ids);
      draw();
      done.textContent = '已複製，到 Muse 貼上送出。';
    }).catch(() => {
      $('details', muse).open = true;
      getSelection().selectAllChildren($('pre', muse));
      done.textContent = '瀏覽器不允許自動複製，已幫你選取指令，請手動複製。';
    });
  });
}

// ---- stored copies are refreshed from the site's data, so dates, prices and states never go stale ----
if (($('#cabinet') || muse || mine) && Object.keys(favourites()).length) {
  fetch(`${doc.base}/api/track.json`).then((r) => r.json()).then((d) => {
    const favs = favourites();
    for (let id of Object.keys(favs)) {
      let i = d.items[id], f = favs[id];
      if (i?.replaced_by && d.items[i.replaced_by]) { // the same product is now listed under another id
        delete favs[id];
        id = i.replaced_by; i = d.items[id];
        f = favs[id] = favs[id] || { ...f, u: `/item/${id}/` };
      }
      f.x = i ? (i.status === 'open' ? '' : i.status) : 'unknown';
      f.e = (i ? i.preorder_end : f.e !== '1970-01-01' && f.e) || '';
      f.a = (i ? i.preorder_end_at : f.a) || '';
      if (i) { f.p = i.price_jpy || 0; f.m = i.release_month || ''; }
    }
    saveFavs();
  }).catch(() => {});
}

// ---- spatial photo: pointer position or device tilt becomes --x/--y in [-1, 1]; CSS moves each layer ----
$$('[data-spatial]').forEach((fig) => {
  const scene = $('.sp-scene', fig), limit = (v) => Math.max(-1, Math.min(1, v)).toFixed(3);
  const set = (x, y) => { fig.classList.add('sp-live'); scene.style.setProperty('--x', limit(x)); scene.style.setProperty('--y', limit(y)); };
  fig.addEventListener('pointermove', (ev) => { const r = fig.getBoundingClientRect(); set(((ev.clientX - r.left) / r.width) * 2 - 1, ((ev.clientY - r.top) / r.height) * 2 - 1); });
  fig.addEventListener('pointerleave', () => fig.classList.remove('sp-live'));
  const tilt = (ev) => { if (ev.gamma !== null) set(ev.gamma / 25, (ev.beta - 45) / 25); };
  const ask = $('.sp-gyro', fig);
  if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
    ask.hidden = false; // iOS asks for permission, and only after a tap
    ask.addEventListener('click', () => DeviceOrientationEvent.requestPermission().then((s) => { if (s === 'granted') { window.addEventListener('deviceorientation', tilt); ask.hidden = true; } }));
  } else if (window.DeviceOrientationEvent) window.addEventListener('deviceorientation', tilt);
});

// ---- finding a name in a long index (works, makers) ----
$$('.index-find').forEach((box) => {
  const list = $$(box.dataset.in);
  const none = $('.index-none');
  box.closest('[hidden]')?.removeAttribute('hidden');
  box.addEventListener('input', () => {
    const q = fold(box.value);
    let n = 0;
    list.forEach((li) => { li.hidden = !!q && !li.dataset.k.includes(q); if (!li.hidden) n++; });
    $$('[data-index-group]').forEach((g) => { g.hidden = !$$('[data-k]', g).some((li) => !li.hidden); });
    if (none) none.hidden = n > 0;
  });
});

const search = $('.site-search');
if (search) startSearch(search, load);
const list = $('.browse');
if (list) startBrowse(list, { load, favs: favourites });
const cabinet = $('#cabinet');
if (cabinet) startCabinet(cabinet, { load, say, dress, setFavs, toFav });
