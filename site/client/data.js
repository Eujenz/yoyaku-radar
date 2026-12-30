// The product index (/assets/index.json): every product that is open or announced, in rows instead of objects to
// keep the file small. The build packs it, the browser unpacks it for filtering, search and the cabinet.
// Works, lines and makers are listed once ([slug, name, Chinese name, extra search words]) and referred to by position.
const NONE = -1;

export function pack(list, dicts) {
  const at = Object.fromEntries(['works', 'lines', 'makers'].map((k) => [k, new Map(dicts[k].map((d, n) => [d[0], n]))]));
  const ref = (k, slug) => (slug === undefined || slug === null ? NONE : at[k].get(slug));
  return {
    ...dicts,
    items: list.map((i) => [
      i.id, i.n, i.t, i.p, i.e, i.a ? i.a.slice(11, 19) : '', i.s, i.o, i.m, i.x, i.ty,
      ref('lines', i.ln), ref('works', i.wk), ref('makers', i.mk), i.sc || '', i.h || 0, (i.re ? 1 : 0) + (i.bo ? 2 : 0) + (i.sh ? 4 : 0),
    ]),
  };
}

// For searching: one form for full-width, half-width, upper, lower, hiragana and katakana, without spaces or marks.
export const fold = (s) =>
  String(s || '').normalize('NFKC').toLowerCase()
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s・･:!?~〜‐–—―'"“”‘’「」『』【】()[\]<>〈〉《》,、。\-_&＆+]+/g, '');

export function unpack(raw) {
  const { works, lines, makers } = raw;
  const types = Object.fromEntries(raw.types.map(([key, name]) => [key, name]));
  const words = (d) => (d ? `${d[1]} ${d[2] || ''} ${d[3] || ''}` : '');
  const items = raw.items.map(([id, n, t, p, e, at, s, o, m, x, ty, ln, wk, mk, sc, h, flags]) => {
    const line = lines[ln], work = works[wk], maker = makers[mk];
    return {
      id, n, t, p, e, a: at ? `${e}T${at}+09:00` : '', s, o, m, x, ty,
      tn: (line && line[2]) || (line && line[1]) || types[ty],
      ln: line && line[0], wk: work && work[0], mk: maker && maker[0],
      w: work ? work[2] || work[1] : '', wj: !!work && !work[2],
      sc, h, re: flags & 1, bo: flags & 2, sh: flags & 4,
      k: fold(`${n} ${words(work)} ${words(line)} ${words(maker)} ${types[ty]} ${sc} ${flags & 1 ? '再販' : ''}`),
    };
  });
  return { works, lines, makers, types, items };
}
export const tokens = (q) => String(q || '').split(/[\s　]+/).map(fold).filter(Boolean);
export const hits = (text, words) => words.every((w) => text.includes(w));
