// The visitor's cabinet page: what they want, have preordered and own, what falls due when, and ways to take the
// list along (calendar file, backup file, share link). Everything stays in this browser; a share link carries the
// list after the # sign, which browsers never send to a server.
import { card, daysLeft, esc, icon, isOpen, jstDate, md, ymLong, yen } from './card.js';
import { cleanFav, favourites, read, saveFavs, setFavs, stateName, STATES, toFav, toPiece, write } from './store.js';

const ID = /^[^\s<>"'~,]+$/;
// "gsc-1~pre~2,alter-9" <-> { 'gsc-1': { st: 'pre', q: 2 }, 'alter-9': {} }
export const packShare = (favs) => Object.entries(favs).map(([id, f]) => [id, f.st || '', f.q > 1 ? f.q : ''].join('~').replace(/~+$/, '')).join(',');
export function readShare(text) {
  const out = {};
  for (const part of String(text).split(',').slice(0, 500)) {
    const [id, st, q] = part.split('~');
    if (ID.test(id || '')) out[id] = { ...(['pre', 'own'].includes(st) ? { st } : {}), ...(Number(q) > 1 ? { q: Math.min(99, Math.floor(Number(q))) } : {}) };
  }
  return out;
}
const icsText = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
const icsLine = (line) => { // lines longer than 75 bytes are folded
  const out = []; let cur = '', bytes = 0;
  for (const ch of line) { const b = new TextEncoder().encode(ch).length; if (bytes + b > 73) { out.push(cur); cur = ' '; bytes = 1; } cur += ch; bytes += b; }
  return [...out, cur].join('\r\n');
};
// One all-day event per deadline, with a reminder at 20:00 the evening before.
export function calendar(favs, site) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const next = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const events = Object.entries(favs).filter(([, f]) => !f.st && f.e && isOpen(f)).flatMap(([id, f]) => ['BEGIN:VEVENT', `UID:${id}@yoyaku.fans`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${f.e.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${next(f.e)}`,
    `SUMMARY:${icsText(`預購截止：${f.n}`)}`, `DESCRIPTION:${icsText(`${f.p ? `${yen(f.p)}\n` : ''}${site}/item/${id}/\n日期為日本時間，以官方商品頁為準。`)}`, `URL:${encodeURI(`${site}/item/${id}/`)}`, 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT4H', `DESCRIPTION:${icsText(`明天預購截止：${f.n}`)}`, 'END:VALARM', 'END:VEVENT']);
  return { n: events.filter((l) => l === 'BEGIN:VEVENT').length, text: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yoyaku//My cabinet//ZH', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].map(icsLine).join('\r\n') + '\r\n' };
}
function save(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export function startCabinet(root, { load, say, dress }) {
  const { base, site } = document.body.dataset;
  const q = (sel) => root.querySelector(sel);
  const cost = (f) => (f.p || 0) * (f.q || 1);
  const sum = (list) => list.reduce((n, [, f]) => n + cost(f), 0);
  let tab = 'all', order = 'end';
  let rate = Number(read('yoyaku:rate', 0)) || 0; // the visitor's own TWD per yen
  const money = (n) => (rate ? `NT$${Math.round(n * rate).toLocaleString('en-US')}` : yen(n));

  // ---- a cabinet someone shared ----
  const shared = location.hash.startsWith('#s=') ? readShare(decodeURIComponent(location.hash.slice(3))) : null;
  if (shared && Object.keys(shared).length) {
    const box = document.getElementById('shared');
    root.hidden = true;
    box.hidden = false;
    document.querySelectorAll('.js-own-only').forEach((el) => { el.hidden = true; });
    box.querySelector('.js-shared-n').textContent = Object.keys(shared).length;
    Promise.all([load(), fetch(`${base}/api/track.json`).then((r) => r.json())]).then(([d, track]) => {
      const known = new Map(d.items.map((i) => [i.id, i]));
      const found = Object.entries(shared).map(([id, extra]) => {
        const t = track.items[id], i = known.get(id) || (t && { id, n: t.name, p: t.price_jpy, e: t.preorder_end || '', a: t.preorder_end_at || '', x: t.status === 'open' ? '' : t.status, m: t.release_month || '' });
        return i && [i, extra];
      }).filter(Boolean);
      const shelf = box.querySelector('.shelf');
      shelf.innerHTML = found.map(([i, extra]) => card(i, { base, below: extra.st ? `<p class="own-st" data-st="${extra.st}">${stateName(extra.st)}${extra.q ? ` × ${extra.q}` : ''}</p>` : '' })).join('');
      dress(shelf);
      const lost = Object.keys(shared).length - found.length;
      box.querySelector('.js-shared-note').textContent = lost ? `有 ${lost} 件已經查不到了。` : '';
      const add = box.querySelector('.js-shared-add');
      add.disabled = !found.length;
      add.addEventListener('click', () => {
        const favs = favourites();
        for (const [i, extra] of found) favs[i.id] = { ad: jstDate(), ...extra, ...favs[i.id], ...toFav(i) };
        saveFavs();
        location.hash = '';
        location.reload();
      });
    }, () => { box.querySelector('.js-shared-note').textContent = '清單暫時讀不到，請重新整理。'; });
    box.querySelector('.js-shared-close').addEventListener('click', () => { history.replaceState(null, '', location.pathname); location.reload(); });
    return;
  }

  // ---- totals, tabs and the shelf ----
  function draw() {
    const all = Object.entries(favourites());
    const of = (st) => all.filter(([, f]) => (f.st || '') === st);
    q('.js-empty').hidden = all.length > 0;
    q('.js-filled').hidden = !all.length;
    if (!all.length) return;
    if (tab !== 'all' && !of(tab).length) tab = 'all';
    q('.js-tabs').innerHTML = [['all', '全部', all], ...STATES.map(([st, t]) => [st, t, of(st)])].map(([k, t, list]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}"><span>${t}</span><b>${list.length}</b><small>${list.length ? money(sum(list)) : '—'}</small></button>`).join('');
    const soon = of('').filter(([, f]) => { const d = daysLeft(f.e, f.a); return isOpen(f) && d !== null && d <= 7; });
    const next = of('').filter(([, f]) => f.e && isOpen(f)).sort((a, b) => (a[1].e < b[1].e ? -1 : 1))[0];
    q('.js-next').innerHTML = soon.length ? `<b class="hot">${soon.length} 件</b>想買的在 7 天內截止，最近的是 ${md(soon.sort((a, b) => (a[1].e < b[1].e ? -1 : 1))[0][1].e)}` : next ? `想買的下一個截止日是 <b>${md(next[1].e)}</b>` : '想買的商品目前都沒有截止日';
    const key = { end: ([, f]) => (f.st ? `z${f.m || '9999'}` : (isOpen(f) && f.e) || '9999'), month: ([, f]) => f.m || '9999', new: ([, f]) => f.ad || '', high: ([, f]) => f.p || 0 }[order];
    const down = order === 'new' || order === 'high' ? -1 : 1;
    const list = all.filter(([, f]) => tab === 'all' || (f.st || '') === tab).sort((a, b) => (key(a) < key(b) ? -down : key(a) > key(b) ? down : 0));
    q('.shelf').innerHTML = list.map(([id, f]) => card(toPiece(id, f), {
      base, saved: true, st: f.st,
      below: `<div class="own"><button type="button" class="own-st" data-edit="${esc(id)}" data-st="${f.st || ''}">${stateName(f.st)}${f.q > 1 ? ` × ${f.q}` : ''}${icon('edit')}</button>${f.by || f.no ? `<p>${esc([f.by, f.no].filter(Boolean).join('・'))}</p>` : ''}</div>`,
    })).join('');
    drawMonths(all);
    dress(q('.shelf'));
  }

  // ---- what falls due in which month: one bar per month, preordered (solid) and wanted (pale) ----
  function drawMonths(all) {
    const due = all.filter(([, f]) => f.st !== 'own' && f.p && (f.st === 'pre' || isOpen(f) || f.x === 'announced'));
    const months = [...new Set(due.map(([, f]) => (f.m && f.m >= jstDate().slice(0, 7) ? f.m : '')))].sort((a, b) => ((a || '9') < (b || '9') ? -1 : 1));
    const rows = months.map((m) => { const list = due.filter(([, f]) => (f.m && f.m >= jstDate().slice(0, 7) ? f.m : '') === m); return { m, n: list.length, pre: sum(list.filter(([, f]) => f.st === 'pre')), want: sum(list.filter(([, f]) => f.st !== 'pre')) }; });
    const top = Math.max(1, ...rows.map((r) => r.pre + r.want));
    q('.js-months').hidden = !rows.length;
    q('.js-legend').hidden = !(rows.some((r) => r.pre) && rows.some((r) => r.want));
    q('.months').innerHTML = rows.map((r) => {
      const name = r.m ? ymLong(r.m) : '月份未公布', total = r.pre + r.want;
      const seg = (v, cls) => (v ? `<i class="${cls}" style="flex-grow:${v}"></i>` : '');
      return `<li tabindex="0"><span class="month">${name}</span><span class="track"><span class="bar" style="width:${((total / top) * 100).toFixed(2)}%">${seg(r.pre, 'pre')}${seg(r.want, 'want')}</span></span><span class="sum">${money(total)}</span><span class="tip">${r.pre ? `<span><i class="pre"></i>已預購 <b>${money(r.pre)}</b></span>` : ''}${r.want ? `<span><i class="want"></i>想買 <b>${money(r.want)}</b></span>` : ''}<span>${r.n} 件</span></span></li>`;
    }).join('');
  }
  root.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; draw(); return; }
    const e = ev.target.closest('[data-edit]');
    if (e) edit(e.dataset.edit);
  });
  q('.js-order').addEventListener('change', (ev) => { order = ev.target.value; draw(); });
  const rateBox = q('.js-rate');
  rateBox.value = rate || '';
  rateBox.addEventListener('input', () => { const v = Number(rateBox.value); rate = v > 0 && v < 1 ? v : 0; write('yoyaku:rate', rate); draw(); });

  // ---- one product: state, how many, where, note ----
  const dialog = document.getElementById('own-edit');
  const form = dialog.querySelector('form');
  let editing = null;
  function edit(id) {
    const f = favourites()[id];
    editing = id;
    dialog.querySelector('.js-own-name').textContent = f.n;
    form.elements.st.value = f.st || '';
    form.elements.q.value = f.q || 1;
    form.elements.by.value = f.by || '';
    form.elements.no.value = f.no || '';
    dialog.showModal();
  }
  form.addEventListener('submit', () => {
    const e = form.elements, f = favourites()[editing];
    Object.assign(f, { st: e.st.value, q: Math.min(99, Math.max(1, Math.floor(Number(e.q.value) || 1))), by: e.by.value.trim(), no: e.no.value.trim() });
    saveFavs();
  });
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog || ev.target.closest('.js-close')) dialog.close();
    if (ev.target.closest('.js-remove')) { const was = favourites()[editing], id = editing; delete favourites()[id]; saveFavs(); dialog.close(); say('已從展示櫃拿出來', [['復原', () => { favourites()[id] = was; saveFavs(); }]]); }
  });

  // ---- take the list along ----
  const stamp = () => jstDate().replace(/-/g, '');
  q('.js-share').addEventListener('click', () => {
    const url = `${site}/cabinet/#s=${encodeURIComponent(packShare(favourites())).replace(/%2C/g, ',').replace(/%7E/g, '~')}`;
    const copy = () => (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => say('已複製分享連結。打開連結的人看得到商品、狀態與數量，看不到備註。'), () => prompt('複製這個連結：', url));
    if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ title: '我的 Yoyaku 展示櫃', url }).catch((err) => { if (err.name !== 'AbortError') copy(); });
    else copy();
  });
  q('.js-ics').addEventListener('click', () => {
    const c = calendar(favourites(), site);
    if (!c.n) return say('想買的商品目前都沒有截止日，沒有東西可以加進行事曆。');
    save(`yoyaku-${stamp()}.ics`, 'text/calendar', c.text);
    say(`已下載 ${c.n} 個截止日，打開檔案就能加進行事曆。`);
  });
  q('.js-backup').addEventListener('click', () => { save(`yoyaku-${stamp()}.json`, 'application/json', JSON.stringify({ yoyaku: 1, saved: jstDate(), favs: favourites(), follow: read('yoyaku:follow', {}) }, null, 1)); say('已下載備份檔。換裝置或清除瀏覽器資料後，可以用它還原。'); });
  document.querySelectorAll('.js-restore').forEach((input) => input.addEventListener('change', async () => {
    try {
      const d = JSON.parse(await input.files[0].text());
      const good = Object.entries(d.favs).filter(([id, f]) => ID.test(id) && f && typeof f.n === 'string').map(([id, f]) => [id, cleanFav(id, f)]);
      if (d.yoyaku !== 1 || !good.length) throw new Error('empty');
      const before = favourites(), n = Object.keys(before).length;
      setFavs({ ...before, ...Object.fromEntries(good) });
      const watch = Object.entries(d.follow || {}).filter(([k, f]) => /^(work|maker|line|type):/.test(k) && typeof f?.n === 'string' && /^\/[^/\\]/.test(f.u)).map(([k, f]) => [k, { n: f.n, u: f.u, d: String(f.d).slice(0, 10) }]);
      write('yoyaku:follow', { ...Object.fromEntries(watch), ...read('yoyaku:follow', {}) });
      say(`已還原 ${good.length} 件${n ? '，和原本的收藏合併' : ''}。`, [['復原', () => setFavs(before)]]);
    } catch { say('這個檔案不是 Yoyaku 的備份檔，沒有變更任何資料。'); }
    input.value = '';
  }));
  document.addEventListener('yoyaku:favs', draw);
  draw();
  // Fill in what older saved copies lack (kind, size, release month).
  load().then((d) => {
    const favs = favourites(); let changed = false;
    for (const i of d.items) if (favs[i.id] && (!favs[i.id].ty || !favs[i.id].tn)) { favs[i.id] = { ...favs[i.id], ...toFav(i) }; changed = true; }
    if (changed) saveFavs();
  }, () => {});
}
