// What this browser remembers for the visitor. It never leaves the device.
//   yoyaku:favs    the cabinet: { id: { n name, t photo, p yen, e deadline, a closing time, u path, s work, x status,
//                  m release month, ty type, tn kind and size, re, sh, ad day added,
//                  st '' wanted / 'pre' preordered / 'own' arrived, q quantity, by shop, no note } }
//   yoyaku:follow  works, makers and lines to watch: { 'work:slug': { n name, u path, d last looked } }
//   yoyaku:seen    recently viewed products, newest first
import { jstDate, pathOf, sizeText } from './card.js';

export function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v === null || v === undefined || typeof v !== typeof fallback || Array.isArray(v) !== Array.isArray(fallback) ? fallback : v;
  } catch { return fallback; }
}
export function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export const STATES = [['', '想買'], ['pre', '已預購'], ['own', '已入手']];
export const stateName = (st) => (STATES.find(([k]) => k === (st || '')) || STATES[0])[1];

// Every stored entry goes through here, so copies saved by an older version or read from a backup file are safe to show.
export function cleanFav(id, f) {
  const text = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
  const like = (v, re) => (typeof v === 'string' && re.test(v) ? v : '');
  const out = {
    n: text(f.n), t: like(f.t, /^https?:\/\/[^\s"'<>]+$/), p: Math.max(0, Math.round(Number(f.p)) || 0), e: like(f.e, /^\d{4}-\d{2}-\d{2}$/), a: like(f.a, /^\d{4}-\d{2}-\d{2}T[\d:]+\+09:00$/),
    u: pathOf(id), s: text(f.s), x: like(f.x, /^[a-z]+$/), m: like(f.m, /^\d{4}-\d{2}$/), ty: like(f.ty, /^[a-z]+$/), tn: text(f.tn), ad: like(f.ad, /^\d{4}-\d{2}-\d{2}$/), st: like(f.st, /^(?:pre|own)$/),
  };
  if (f.re) out.re = 1;
  if (f.sh) out.sh = 1;
  if (Number(f.q) > 1) out.q = Math.min(99, Math.floor(Number(f.q)));
  if (text(f.by)) out.by = text(f.by, 60);
  if (text(f.no)) out.no = text(f.no, 300);
  return out;
}
const readFavs = () => Object.fromEntries(Object.entries(read('yoyaku:favs', {})).filter(([, f]) => f && typeof f === 'object').map(([id, f]) => [id, cleanFav(id, f)]));

let favs = readFavs();
export const favourites = () => favs;
const tell = () => document.dispatchEvent(new CustomEvent('yoyaku:favs'));
export function saveFavs() { write('yoyaku:favs', favs); tell(); }
export function setFavs(next) { favs = next; saveFavs(); }
window.addEventListener('storage', (ev) => { if (ev.key === 'yoyaku:favs') { favs = readFavs(); tell(); } }); // another tab

// The page's short form of a product, and the stored copy of it.
export const toFav = (i) => ({
  n: i.n, t: i.t || '', p: i.p || 0, e: i.e || '', a: i.a || '', u: pathOf(i.id), s: i.w || '', x: i.x || '', m: i.m || '', ty: i.ty || '',
  tn: i.kind ?? [i.tn, sizeText(i)].filter(Boolean).join(' '), ...(i.re ? { re: 1 } : {}), ...(i.sh ? { sh: 1 } : {}),
});
export const toPiece = (id, f) => ({ id, n: f.n, t: f.t, p: f.p, e: f.e, a: f.a, x: f.x, m: f.m, ty: f.ty, tn: f.tn, w: f.s, re: f.re, sh: f.sh });
export function pieceOf(host) {
  if (host.dataset.piece) return JSON.parse(host.dataset.piece);
  const d = host.dataset, text = (q) => host.querySelector(q)?.textContent || '';
  const tags = text('.case-tags');
  return {
    id: d.id, n: text('.case-name'), t: host.querySelector('.case-img img')?.getAttribute('src') || d.t || '', p: Number(d.p) || 0, e: d.e || '', a: d.a || '', x: d.x || '',
    m: d.m || '', ty: d.ty || '', w: text('.case-work'), kind: text('.case-meta .kind'), re: tags.includes('再販'), sh: tags.includes('店家資料'),
  };
}
export function put(piece, extra = {}) {
  favs[piece.id] = { ad: jstDate(), ...favs[piece.id], ...toFav(piece), ...extra };
  saveFavs();
}
export function drop(id) { const was = favs[id]; delete favs[id]; saveFavs(); return was; }

export const follows = () => read('yoyaku:follow', {});
export function setFollow(key, value) {
  const all = follows();
  if (value) all[key] = value; else delete all[key];
  write('yoyaku:follow', all);
}
export function remember(piece) {
  const seen = read('yoyaku:seen', []).filter((i) => i && i.id !== piece.id);
  write('yoyaku:seen', [piece, ...seen].slice(0, 24));
}
