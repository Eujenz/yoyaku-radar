// Suggestions under the header search: works, product lines, makers and kinds first, then products.
// Enter without choosing one goes to the full list, as it does without scripts.
import { esc, icon, isOpen, pathOf, timing, yen } from './card.js';
import { fold, hits, tokens } from './data.js';

export function startSearch(form, load) {
  const base = document.body.dataset.base;
  const input = form.querySelector('input');
  const box = form.querySelector('.suggest');
  let places = null, items = null, at = -1;

  const prepare = () => load().then((d) => {
    if (places) return;
    const tally = (key) => { const m = new Map(); for (const i of d.items) if (i[key]) m.set(i[key], (m.get(i[key]) || 0) + 1); return m; };
    const list = (rows, key, root, label) => { const n = tally(key); return rows.filter((r) => n.get(r[0])).map((r) => ({ label, name: r[2] || r[1], path: `${root}${r[0]}/`, n: n.get(r[0]), k: fold(`${r[1]} ${r[2] || ''} ${r[3] || ''}`), start: [fold(r[1]), fold(r[2])] })); };
    items = d.items;
    places = [
      ...list(Object.entries(d.types), 'ty', '/type/', '種類'), ...list(d.works, 'wk', '/series/', '作品'),
      ...list(d.lines, 'ln', '/category/', '產品線'), ...list(d.makers, 'mk', '/makers/', '廠商'),
    ];
  });
  const close = () => { box.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  function draw() {
    if (!places) return;
    const words = tokens(input.value), whole = fold(input.value);
    const found = words.length
      ? places.filter((p) => hits(p.k, words)).sort((a, b) => b.start.some((s) => s && s.startsWith(whole)) - a.start.some((s) => s && s.startsWith(whole)) || b.n - a.n).slice(0, 6)
      : places.filter((p) => p.label === '作品').sort((a, b) => b.n - a.n).slice(0, 8);
    const goods = words.length ? items.filter((i) => hits(i.k, words) && (i.x || isOpen(i))) : [];
    const top = goods.sort((a, b) => (a.x ? 1 : 0) - (b.x ? 1 : 0) || (fold(b.n).includes(whole) ? 1 : 0) - (fold(a.n).includes(whole) ? 1 : 0) || ((a.e || '9') < (b.e || '9') ? -1 : 1)).slice(0, 5);
    let n = 0;
    const option = (path, html, query = '') => `<li role="option" id="s-${n++}" aria-selected="false"><a href="${esc(encodeURI(base + path) + query)}" tabindex="-1">${html}</a></li>`;
    box.innerHTML = [
      found.length ? `<li role="presentation" class="suggest-head">${words.length ? '分類' : '熱門作品'}</li>${found.map((p) => option(p.path, `<span class="suggest-name">${esc(p.name)}</span><small>${words.length ? `${p.label}・` : ''}${p.n} 件</small>`)).join('')}` : '',
      top.length ? `<li role="presentation" class="suggest-head">商品</li>${top.map((i) => option(pathOf(i.id), `<span class="suggest-img">${i.t ? `<img src="${esc(i.t)}" alt="" width="44" height="44" referrerpolicy="no-referrer">` : icon(`t-${i.ty}`)}</span><span class="suggest-name" lang="ja">${esc(i.n)}</span><small>${timing(i).text}${i.p ? `・${yen(i.p)}` : ''}</small>`)).join('')}` : '',
      words.length ? (goods.length ? option('/closing/', `<span class="suggest-name">看全部 ${goods.length} 件符合的商品</span>`, `?q=${encodeURIComponent(input.value.trim())}`) : '<li role="presentation" class="suggest-head">沒有符合的商品，用日文名稱試試</li>') : '',
    ].join('');
    at = -1;
    box.hidden = !box.children.length;
    input.setAttribute('aria-expanded', String(!box.hidden));
    input.removeAttribute('aria-activedescendant');
  }
  const open = () => prepare().then(draw, () => {});
  input.addEventListener('focus', open);
  input.addEventListener('input', open);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { if (!box.hidden) ev.preventDefault(); close(); return; }
    const options = [...box.querySelectorAll('[role="option"]')];
    if (box.hidden || !options.length) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      at = (at + (ev.key === 'ArrowDown' ? 1 : -1) + options.length + 1) % (options.length + 1);
      if (at === options.length) at = -1;
      options.forEach((o, n) => o.setAttribute('aria-selected', String(n === at)));
      if (at >= 0) { input.setAttribute('aria-activedescendant', options[at].id); options[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    } else if (ev.key === 'Enter' && at >= 0) { ev.preventDefault(); options[at].querySelector('a').click(); }
  });
  form.addEventListener('focusout', (ev) => { if (!form.contains(ev.relatedTarget)) setTimeout(close, 120); });
  box.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep the box open until the click lands
}
