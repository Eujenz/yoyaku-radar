// Official maker sites beyond Good Smile, MegaHouse and ALTER. One function per source.
//
//   node scraper/makers.mjs            run every source
//   node scraper/makers.mjs fnex myethos   run only these
//   DETAIL_CAP=400 node scraper/makers.mjs tamashii   first fill of series names (default 60 item pages per run)
//
// Each source is independent: when one fails, its previous items stay and the others still update.
// Rules (CLAUDE.md): official sites only (one shop is the exception, see sootang), robots.txt respected, no bot checks bypassed, one request at a time,
// facts only (name, price, dates, size), photos linked and never stored.
//
// Own sites not read, on purpose (most are listed through the sootang source): Kotobukiya and Medicos' shop (bot protection), Medicom Toy (its shop answers 403 to GitHub Actions), ANIPLEX+ (robots.txt disallows its
// preorder pages), APEX-TOYS (product data only behind a path robots.txt disallows), Premium Bandai item pages
// (bot check; only its public lists are read).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SHOP_MAKERS } from '../site/config.mjs';
import { ROOT, makeFetcher, decode, text, today, thisMonth, parseReleaseMonth, parsePrice, loadData, savePreorders, noteRun } from './lib.mjs';

const REFRESH_DAYS = 3; // item pages with a known window are re-read this often
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const uniq = (list) => [...new Set(list)];
const num = (s) => Number(String(s).replace(/[^\d.]/g, '')) || null;
const field = (html, label) => {
  const m = html.match(new RegExp(`<t[hd][^>]*>\\s*${label}\\s*</t[hd]>\\s*<t[hd][^>]*>([\\s\\S]*?)</t[hd]>`));
  return m ? text(m[1]) : null;
};

// "2026年11月6日(金)11:00 ～ 2027年2月15日(月)23:59" -> { preorderStart, preorderEnd, preorderEndAt }
export function parseWindow(s) {
  const t = String(s || '').normalize('NFKC');
  const all = [...t.matchAll(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})日?\s*(?:\([^)]*\))?\s*(?:(\d{1,2}):(\d{2}))?/g)];
  const cut = t.search(/[~〜～―-]\s*(?=\d{4}|$)|まで/);
  if (!all.length) return { preorderStart: null, preorderEnd: null, preorderEndAt: null };
  const asDate = (m) => iso(m[1], m[2], m[3]);
  const end = all.length > 1 ? all[1] : /まで|^\s*[~〜～]/.test(t) || (cut >= 0 && cut < all[0].index) ? all[0] : null;
  return {
    preorderStart: all.length > 1 || !end ? asDate(all[0]) : null,
    preorderEnd: end ? asDate(end) : null,
    preorderEndAt: end && end[4] ? `${asDate(end)}T${end[4].padStart(2, '0')}:${end[5]}:00+09:00` : null,
  };
}
// "全高：約190mm" / "頭頂高：約130mm" out of a size field; other measurements are not heights of the piece.
const tallness = (s) => {
  const m = String(s || '').normalize('NFKC').match(/(全高|頭頂高|高さ)\s*[:]?\s*約?\s*([\d.]+)\s*(mm|cm|㎜|㎝)/);
  return m ? `${m[1]}：約${m[2]}${m[3].normalize('NFKC')}` : null;
};
// The series is only taken from an explicit field or a 『…』/「…」 the maker put in front of the name.
const quoted = (name) => (name.match(/『([^』]{2,40})』/) || [])[1] || null;
// Shops that localise by country answer in dollars unless told otherwise; a wrong currency must never be published.
const JPY = 'country=JP&currency=JPY';
const yen = (s) => {
  if (!/^\d+(\.00?)?$/.test(String(s))) throw new Error(`price ${s} is not in yen`);
  const n = Number(s);
  if (n > 0 && n < 300) throw new Error(`price ${s} is not in yen`);
  return n || null;
};

// Makers write the same work differently (ワンピース / ONE PIECE, 『…』, a trailing シリーズ). Use one spelling,
// preferring the one Good Smile or data/aliases.json already uses, so each work has a single page.
const SAME = { 'ゾイド -ZOIDS-': 'ZOIDS', 'Honor of Kings': '王者栄耀', ワンピース: 'ONE PIECE', ドラゴンボールシリーズ: 'ドラゴンボール', 機動戦士ガンダムシリーズ: '機動戦士ガンダム' };
const seriesKey = (s) => s.normalize('NFKC').toLowerCase().replace(/^(tvアニメ|アニメ|漫画|劇場版)(?=[『「])/, '').replace(/[『』「」\s・:!?~〜\-‐–—―★☆]/g, '').replace(/シリーズ$/, '');
function seriesNamer(known) {
  const map = new Map();
  for (const n of known) if (!map.has(seriesKey(n))) map.set(seriesKey(n), n);
  return (raw) => {
    if (!raw) return null;
    const s = decode(raw).trim();
    const plain = s.replace(/^(TVアニメ|アニメ|漫画)(?=[『「])/, '').replace(/^[『「]([^』」]+)[』」](?:\s*シリーズ)?$/, '$1').replace(/\s+シリーズ$/, '');
    if (/^(お久しぶり|魔法少女)$|オリジナル$|オリジナルイラスト$/.test(plain)) return plain;
    const one = SAME[s] || SAME[plain] || plain;
    if (!map.has(seriesKey(one))) map.set(seriesKey(one), one);
    return map.get(seriesKey(one));
  };
}

// Not for this site: adult-themed products, and Tomica die-cast cars.
const UNFIT = /18禁|R-?18|成人向|アダルト|巨乳|人妻|スク水|トミカ/i;

const SOURCES = {
  // BANDAI SPIRITS collectibles (S.H.Figuarts, METAL BUILD, ROBOT魂, Figuarts ZERO…): one call per release month.
  async tamashii({ get, prev }) {
    const out = new Map();
    const start = new Date(`${thisMonth()}-01T00:00:00Z`);
    for (let k = 0; k < 14; k++) {
      const d = new Date(start);
      d.setUTCMonth(d.getUTCMonth() + k);
      const body = JSON.parse(await get(`https://tamashiiweb.com/api/site-item/shcedule.php?month=${d.toISOString().slice(0, 7)}&area=japan`));
      for (const it of Object.values(body.data || {}).flat()) {
        if (!it.isVisibleInJapanArea || !it.tamashiiWebId || /event/.test(it.category || '')) continue;
        if (it.releaseDay && it.releaseDay < today()) continue; // already on sale
        const img = it.thumbnailImg ? `https://tamashiiweb.com${it.thumbnailImg}` : null;
        out.set(it.tamashiiWebId, {
          sourceId: it.tamashiiWebId, name: `${it.mainBrandName ? `${it.mainBrandName} ` : ''}${decode(it.title)}`,
          maker: 'BANDAI SPIRITS', category: it.mainBrandName || null, priceJpy: it.price || null,
          preorderStart: it.reserveStartDate?.slice(0, 10) || null, preorderEnd: it.reserveEndDate?.slice(0, 10) || null,
          releaseMonth: it.releaseMonth || it.releaseDay?.slice(0, 7) || null, image: img, thumb: img, url: `https://tamashiiweb.com/item/${it.tamashiiWebId}/`,
          isRerelease: !!it.masterSystemResaleLabel || /再販/.test(it.title),
          open: !!it.reserveStartDate, // no reservation date yet = announced only
        });
      }
    }
    const list = [...out.values()].filter((i) => (!i.releaseMonth || i.releaseMonth >= thisMonth()) && (!i.preorderEnd || i.preorderEnd >= today()));
    for (const i of list) Object.assign(i, await prev.once(`tamashii-${i.sourceId}`, async () => {
      const html = (await get(i.url)) || '';
      const row = (label) => text((html.match(new RegExp(`<dt>\\s*${label}\\s*</dt>\\s*<dd>([\\s\\S]*?)</dd>`)) || [])[1] || '');
      return { series: row('登場作品'), spec: tallness(row('商品サイズ')) };
    }, 2));
    return list;
  },

  // Premium Bandai: made-to-order Gunpla and other kits. Public lists only; items flagged 予約.
  async pbandai({ get }) {
    const out = new Map();
    const lists = ['a0001/pg', 'a0001/mg', 'a0001/rg', 'a0001/re', 'a0001/hg', 'a0001/other', 'a0016', 'a0017', 'a0018', 'a0022', 'a0023', 'a0024', 'a0027', 'a0029', 'a0030'];
    const parse = (html, list) => {
      let n = 0;
      for (const b of html.split('<div class="article_area">').slice(1)) {
        const id = (b.match(/\/item\/item-(\d+)\//) || [])[1];
        const name = (b.match(/class="article_title"><a[^>]*>([\s\S]*?)<\/a>/) || [])[1];
        if (!id || !name) continue;
        n++;
        // 予約 alone means orders are accepted; 在庫無し or 予約終了 next to it means they no longer are.
        if (out.has(id) || !/ITEM_RESERVE\.gif/.test(b) || /ITEM_OUT_OF_STOCK|ITEM_RESERVE_END/.test(b)) continue;
        const ship = b.match(/RESERVE_(\d{4})(\d{2})\.gif/);
        const clean = text(name);
        const img = (b.match(/<img src="(https:\/\/bandai-a\.akamaihd\.net\/bc\/img\/model\/[^"]+)"/) || [])[1];
        out.set(id, {
          sourceId: id, name: clean, maker: 'BANDAI SPIRITS', category: 'プラスチックモデル', series: list.startsWith('a0001') ? 'ガンダムシリーズ' : null, priceJpy: parsePrice((b.match(/class="price">([^<]*)/) || [])[1]),
          releaseMonth: ship ? `${ship[1]}-${ship[2]}` : null, image: img ? img.replace('/model/m/', '/model/b/') : null, thumb: img ? img.replace('/model/m/', '/model/b/') : null,
          url: `https://p-bandai.jp/item/item-${id}/`, isRerelease: /再販|\d+次/.test(clean), open: true,
        });
      }
      return n;
    };
    for (const l of lists) for (let page = 0; page < 5; page++) {
      const html = await get(`https://p-bandai.jp/hobby/${l}/list-da20-n${page}/`, { encoding: 'shift_jis' });
      if (!html || parse(html, l) < 20) break;
    }
    // The deadline list gives an exact time only for the products that close within the day.
    const dead = (await get('https://p-bandai.jp/deadline_itemlist/', { encoding: 'shift_jis' })) || '';
    for (const m of dead.matchAll(/item-(\d+)\/"><img[\s\S]{0,900}?TimerEnd" value="(\d{4})\/(\d\d)\/(\d\d) (\d\d:\d\d:\d\d)"/g))
      if (out.has(m[1]) && !m[0].slice(8).includes('ITEM BOX')) Object.assign(out.get(m[1]), { preorderEnd: iso(m[2], m[3], m[4]), preorderEndAt: `${iso(m[2], m[3], m[4])}T${m[5]}+09:00` });
    return [...out.values()];
  },

  // Banpresto prize figures: the arcade line-up, by month. Sold through arcades and shops, no official preorder.
  // Its server refuses most photos to outside pages, so none are linked.
  async banpresto({ get, prev }) {
    const out = new Map();
    const start = new Date(`${thisMonth()}-01T00:00:00Z`);
    for (let k = 1; k <= 8; k++) {
      const d = new Date(start);
      d.setUTCMonth(d.getUTCMonth() + k);
      const ym = d.toISOString().slice(0, 7);
      for (let page = 1; page <= 6; page++) {
        const html = (await get(`https://bsp-prize.jp/schedule/?d=${ym}${page > 1 ? `&page=${page}` : ''}`)) || '';
        for (const b of html.split('<div class="products_item">').slice(1)) {
          const id = (b.match(/\/item\/(\d+)\//) || [])[1];
          const name = text((b.match(/class="products_name">([\s\S]*?)<\/p>/) || [])[1] || '');
          const rel = parseReleaseMonth((b.match(/class="products_date">([\s\S]*?)<\/p>/) || [])[1]);
          // Figures only; the Premium Bandai exclusives belong to that shop.
          if (!id || !name || rel.month !== ym || /ぬいぐるみ|タオル|クッション|ポーチ|マスコット|キーホルダー|ブランケット|バッグ|プレミアムバンダイ/.test(name)) continue;
          out.set(id, { sourceId: id, name, maker: 'バンプレスト', category: 'プライズ', releaseMonth: rel.month, releaseText: rel.text, url: `https://bsp-prize.jp/item/${id}/`, announced: true });
        }
        if (!html.includes(`page=${page + 1}`)) break;
      }
    }
    for (const i of out.values()) Object.assign(i, await prev.once(`banpresto-${i.sourceId}`, async () => ({ series: text((((await get(i.url)) || '').match(/<a href="\/title\/[^"]+"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '') })));
    return [...out.values()];
  },

  // BANDAI SPIRITS Hobby (Gunpla and other kits sold in shops): month calendar. Its photo links expire within
  // the hour, so these items are listed without a photo.
  async bandaihobby({ get, prev }) {
    const out = new Map();
    const start = new Date(`${thisMonth()}-01T00:00:00Z`);
    for (let k = 0; k <= 5; k++) {
      const d = new Date(start);
      d.setUTCMonth(d.getUTCMonth() + k);
      const ym = d.toISOString().slice(0, 7);
      const html = (await get(`https://bandai-hobby.net/schedule/index.php?saledate=${ym.replace('-', '')}`)) || '';
      if (!html.includes(`saledate=${ym.replace('-', '')}`)) break; // the calendar does not reach this month yet
      for (const b of html.split(/<a href="(?=https:\/\/bandai-hobby\.net\/item\/)/).slice(1)) {
        const id = (b.match(/\/item\/([\w-]+)\//) || [])[1];
        const name = text((b.match(/class="p-card__tit">([\s\S]*?)<\/div>/) || [])[1] || '');
        const day = b.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
        if (!id || !name || !day || iso(day[1], day[2], day[3]) <= today() || /水転写式デカール|専用デカール/.test(name)) continue;
        out.set(id, { sourceId: id, name, maker: 'BANDAI SPIRITS', category: 'プラスチックモデル', priceJpy: parsePrice((b.match(/p-card__price">([^<]*)/) || [])[1]), releaseMonth: iso(day[1], day[2], day[3]).slice(0, 7), releaseText: `${day[1]}年${Number(day[2])}月${Number(day[3])}日`, url: `https://bandai-hobby.net/item/${id}/`, isRerelease: /再販/.test(b.slice(0, 3000)), announced: true });
      }
    }
    // The last link of the breadcrumbs is the work, except for the maker's own lines (30 MINUTES …).
    for (const i of out.values()) Object.assign(i, await prev.once(`bandaihobby-${i.sourceId}`, async () => {
      const crumbs = [...((await get(i.url)) || '').matchAll(/p-breadcrumb__txt" href="[^"]*">([^<]+)<\/a>/g)].map((m) => text(m[1]));
      const works = crumbs.filter((c) => !/^(ガンプラ|キャラクタープラモデル|30 MINUTES.*|ガンダムアッセンブル|.*シリーズ|その他.*)$/.test(c));
      return { series: works.at(-1) || (crumbs.includes('ガンプラ') ? 'ガンダムシリーズ' : null) };
    }));
    return [...out.values()];
  },

  // FuRyu (F:NEX, TENITOL, 4.5ちゃん): Shopify catalogue + the window on each item page.
  async fnex({ get, prev }) {
    const out = [];
    for (let page = 1; page <= 4; page++) {
      const { products } = JSON.parse(await get(`https://furyu-hm.com/products.json?limit=250&page=${page}&${JPY}`));
      for (const p of products) {
        if (p.tags.includes('TestData') || /TEST|計測用/.test(p.title) || !/フィギュア|ぬいぐるみ/.test(p.product_type)) continue;
        if (!p.tags.some((t) => ['受注中', '受注前', '締切間近'].includes(t)) || p.tags.includes('受注終了')) continue;
        const url = `https://furyu-hm.com/products/${p.handle}`;
        const page_ = await prev.reuse(`fnex-${p.id}`, async () => {
          const t = text((await get(url)) || '');
          return {
            ...parseWindow([...t.matchAll(/【予約受付期間】\s*([^【]{0,60})/g)].map((m) => m[1]).sort((a, b) => (b.match(/年/g) || []).length - (a.match(/年/g) || []).length)[0]),
            releaseMonth: parseReleaseMonth((t.match(/【お届け時期】\s*([^【]{0,30})/) || [])[1]).month,
            spec: (t.match(/全高[^【】。]{2,40}?(?:mm|cm)/) || [])[0] || null,
          };
        });
        const known = ['fhm-point', '受注中', '受注前', '受注終了', '締切間近', '発売予定', 'FIX', '限定特典', 'VTuber', 'no-order-comment'];
        const tag = p.tags.find((t) => !known.includes(t) && !/^WF|WF20|Group|ANIME|^test/i.test(t));
        const img = p.images[0]?.src;
        out.push({
          sourceId: String(p.id), name: p.title.trim(), maker: 'フリュー', category: p.vendor === 'F:NEX' ? p.product_type : p.vendor, series: tag || null,
          priceJpy: yen(p.variants[0].price), image: img || null, thumb: img ? `${img}${img.includes('?') ? '&' : '?'}width=400` : null, url, bonus: p.tags.includes('限定特典'), ...page_, open: !p.tags.includes('受注前'),
        });
      }
      if (products.length < 250) break;
    }
    return out;
  },

  // TAITO (Spiritale and others): newest-items list, then the window on each item page.
  async taito({ get, prev }) {
    const ids = new Map();
    for (let page = 1; page <= 3; page++) {
      const html = (await get(`https://taito-goods.jp/shop/e/etop03${page > 1 ? `_p${page}` : ''}/`)) || '';
      for (const b of html.split('<dl class="block-cart-i--goods').slice(1)) {
        const id = (b.match(/\/shop\/g\/g(\d+)\//) || [])[1];
        const icons = b.slice(0, b.indexOf('block-cart-i--price-infos') + 1 || 3000);
        if (id && /reserve\.png|011_mto\.png/.test(icons) && /フィギュア|figure/i.test(b.slice(0, 2500))) ids.set(id, b);
      }
    }
    const out = [];
    let ended = 0;
    for (const [id, b] of ids) {
      if (ended >= 12) break; // newest first: the rest are older still
      const url = `https://taito-goods.jp/shop/g/g${id}/`;
      const name = text((b.match(/js-enhanced-ecommerce-goods-name">([\s\S]*?)<\/a>/) || [])[1] || '');
      const img = (b.match(/<figure[^>]*>\s*<img[^>]+src="(\/img\/[^"]+)"/) || [])[1];
      const page = await prev.reuse(`taito-${id}`, async () => {
        const t = text((await get(url)) || '');
        return {
          ...parseWindow((t.match(/予約受付期間\s*(.{0,80}?)(?:お届け時期|サイズ|$)/) || [])[1]),
          releaseMonth: parseReleaseMonth((t.match(/お届け時期\s*(.{0,20})/) || [])[1]).month,
          spec: (t.match(/全高[:：]?\s*約?[\d.]+\s*(?:mm|cm)/) || [])[0] || null,
        };
      });
      if (!page.preorderEnd || page.preorderEnd < today()) { ended++; continue; }
      ended = 0;
      out.push({ sourceId: id, name, maker: 'タイトー', category: /スケール/.test(name) ? 'スケールフィギュア' : /ぬいぐるみ/.test(name) ? 'ぬいぐるみ' : 'フィギュア', series: (b.match(/作品から探す[^>]*data-category4="([^"(]+)/) || [])[1] || null, priceJpy: num((b.match(/ecommerce-goods-price">([^<]*)/) || [])[1]), image: img ? `https://taito-goods.jp${img}` : null, thumb: img ? `https://taito-goods.jp${img}` : null, url, ...page, open: true });
    }
    return out;
  },

  // SEGA (S-FIRE): the site's own public product list.
  async sfire({ get }) {
    const { allItemDataBeanList: all } = JSON.parse(await get('https://api.s-fire.net/api/item/list/all/ja'));
    const out = [];
    for (const it of all) {
      if (['END_SHIPPING', 'PREPARING_SHIPPING', 'ADDRESS_CHANGING'].includes(it.itemStatus) || !it.janCode) continue;
      const d = JSON.parse(await get(`https://api.s-fire.net/api/item/info/${it.janCode}/ja`));
      if (!d.itemName || !d.salesEndUnixTime) continue;
      const jst = (ms) => new Date(ms + 9 * 3600e3).toISOString();
      const img = `https://s-fire.net/img/${it.imgDir}/${it.imgFnamePrefix}thumb.jpg`;
      out.push({ sourceId: it.janCode, name: d.itemName.replace(/\s+/g, ' '), maker: 'セガ', category: 'S-FIRE', series: it.charIpDataBean?.charIpName || null, jan: it.janCode, priceJpy: d.price || null,
        preorderStart: jst(d.salesStartUnixTime).slice(0, 10), preorderEnd: jst(d.salesEndUnixTime).slice(0, 10), preorderEndAt: `${jst(d.salesEndUnixTime).slice(0, 19)}+09:00`,
        releaseMonth: parseReleaseMonth(d.specDeliveryTime).month, spec: d.specSize || null, image: img, thumb: img, url: `https://s-fire.net/products/${it.janCode}`, open: true });
    }
    return Object.assign(out, { mayBeEmpty: all.length > 0 });
  },

  // eStream / CyberZ: SHIBUYA SCRAMBLE FIGURE. The list itself carries status and closing time.
  async ssf({ get }) {
    const html = (await get('https://ec.shibuya-scramble-figure.com/shop/product_categories/ssf')) || '';
    const cards = html.split('<li class="lineup__item"').slice(1);
    const out = [];
    for (const b of cards) {
      if (/^\s*data-status="販売終了"/.test(b)) continue;
      const id = (b.match(/\/shop\/products\/([\w-]+)/) || [])[1];
      const img = (b.match(/<img src="([^"]+)"/) || [])[1];
      const name = text((b.match(/lineup__item__name">([\s\S]*?)<\/p>/) || [])[1] || '');
      if (!id || !name) continue;
      const works = text((b.match(/lineup__works">([\s\S]*?)<\/span>/) || [])[1] || '').replace(/[『』]/g, '');
      out.push({ sourceId: id, name, maker: 'eStream', category: 'SHIBUYA SCRAMBLE FIGURE', series: works || null, priceJpy: num((b.match(/lineup__price">[^\d]*([\d,]+)/) || [])[1]), ...parseWindow(text((b.match(/<dd>([\s\S]*?)<\/dd>/) || [])[1] || '')), image: img || null, thumb: img || null, url: `https://ec.shibuya-scramble-figure.com/shop/products/${id}`, open: true });
    }
    return Object.assign(out, { mayBeEmpty: cards.length > 0 });
  },

  // Union Creative (also sells INART): the 予約商品 list, then each item page.
  async union({ get, prev }) {
    const ids = [];
    for (let page = 1; page <= 4; page++) {
      const html = (await get(`https://union-creative.jp/goods/?item_status=reserve&page=${page}`)) || '';
      const found = uniq([...html.matchAll(/goods\/detail\/\?id=(\d+)","name"/g)].map((m) => m[1])).filter((id) => !ids.includes(id));
      if (!found.length) break;
      ids.push(...found);
    }
    const out = [];
    for (const id of ids) {
      const url = `https://union-creative.jp/goods/detail/?id=${id}`;
      const item = await prev.reuse(`union-${id}`, async () => {
        const html = (await get(url)) || '';
        const t = text(html.replace(/<script[\s\S]*?<\/script>/g, ''));
        const ld = html.slice(html.indexOf('"@type":"Product"'));
        const name = decode((ld.match(/"name":"((?:[^"\\]|\\.)+)"/) || [])[1] || '').replace(/\\\//g, '/');
        if (!/予約商品/.test(t) || !name) return null;
        const img = (html.match(/og:image" content="([^"]+)"/) || [])[1];
        return { name, priceJpy: num((ld.match(/"price":"(\d+)"/) || [])[1]), maker: decode((ld.match(/"brand":\{"@type":"Brand","name":"([^"]+)"/) || [])[1] || 'ユニオンクリエイティブ'),
          ...parseWindow((t.match(/予約受付期間\s*(.{0,60}?)(?:発売予定|円|$)/) || [])[1]?.replace(/(\d{4}年\d{1,2}月\d{1,2}日)\s+\d{4}年\d{1,2}月$/, '$1')),
          releaseMonth: parseReleaseMonth((t.match(/(\d{4}年\d{1,2}月)発売予定/) || [])[1]).month, spec: (t.match(/全高[:：]?\s*約?\s*[\d.]+\s*(?:mm|cm|㎜)/) || [])[0]?.replace('㎜', 'mm') || null, image: img || null, thumb: img || null };
      });
      if (!item || /専用カラー|専用デカール/.test(item.name)) continue;
      out.push({ sourceId: id, category: /プラ|PLASTIC/.test(item.name) ? 'プラスチックモデル' : /アクション/.test(item.name) ? 'アクションフィギュア' : 'スケールフィギュア', series: quoted(item.name), url, ...item, open: true });
    }
    return out;
  },

  // Prime 1 Studio: statues marked 予約受付中. No closing dates are published. Item pages give the month and the size.
  async prime1({ get, prev }) {
    const out = new Map();
    for (let page = 1; page <= 8; page++) {
      const html = (await get(`https://www.prime1studio.co.jp/all-products?p=${page}&product_list_limit=36`)) || '';
      let n = 0;
      for (const b of html.split(/<li class="item product\s/).slice(1)) {
        const m = b.match(/product-item-link" href="(https:\/\/www\.prime1studio\.co\.jp\/([^"]+)\.html)"/);
        const img = b.match(/<img src="(https:\/\/www\.prime1studio\.co\.jp\/media\/catalog\/product\/[^"]+)" alt="([^"]*)"/);
        if (!m || !img || out.has(m[2])) continue;
        n++;
        if (!/予約受付中/.test(b)) continue;
        const lines = [...b.matchAll(/margin-bottom:5px;">([^<]+)<\/p>/g)].map((x) => text(x[1]));
        out.set(m[2], { sourceId: m[2], name: decode(img[2]).trim(), maker: 'プライム1スタジオ', category: 'スタチュー', series: lines.length > 1 ? lines[0] : null, priceJpy: num((b.match(/class='price'>([^<]*)/) || [])[1]), image: img[1], thumb: img[1], url: m[1], open: true });
      }
      if (!n) break;
    }
    for (const i of out.values()) {
      const page = await prev.reuse(`prime1-${i.sourceId}`, async () => {
        const html = (await get(i.url)) || '';
        const due = [...((html.match(/発売予定：([^<]{4,40})/) || [])[1] || '').matchAll(/\d{4}年\s*\d{1,2}月/g)].at(-1);
        const size = field(html, 'サイズ') || '';
        const scale = (size.match(/1\/\d{1,2}(?=\s*(?:Scale|スケール))/i) || [])[0];
        return { priceJpy: num((html.match(/class='price'>\s*[￥¥]([\d,]+)/) || [])[1]), releaseMonth: parseReleaseMonth(due?.[0]).month, spec: [scale && `${scale}スケール`, tallness(size)].filter(Boolean).join(' ') || null };
      });
      Object.assign(i, { priceJpy: i.priceJpy || page.priceJpy || null, releaseMonth: page.releaseMonth >= thisMonth() ? page.releaseMonth : null, spec: page.spec || null });
    }
    return [...out.values()];
  },

  // quesQ: the product feed carries the full spec table.
  async quesq({ get }) {
    const out = [];
    for (let page = 1; page <= 4; page++) {
      const xml = await get(`https://www.quesq.net/products/feed/${page > 1 ? `?paged=${page}` : ''}`);
      if (!xml) break;
      let upcoming = 0;
      for (const b of xml.split('<item>').slice(1)) {
        const url = (b.match(/<link>([^<]+)/) || [])[1]?.trim();
        const rel = parseReleaseMonth(field(b, '発売時期') || (b.match(/CDATA\[(\d{4}年\d{1,2}月)/) || [])[1]);
        if (!url || !rel.month || rel.month < thisMonth()) continue;
        upcoming++;
        const price = field(b, '標準小売価格') || '';
        const imgs = [...b.matchAll(/<img[^>]+src="(https:\/\/www\.quesq\.net\/[^"]+\.(?:jpg|png|webp))"/g)].map((m) => m[1]);
        const scale = field(b, 'スケール');
        out.push({ sourceId: (b.match(/[?&](?:#038;)?p=(\d+)/) || [])[1] || url, name: field(b, '商品名') || text((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''), maker: 'キューズQ', category: 'スケールフィギュア', series: field(b, '作品名'),
          spec: scale, priceJpy: parsePrice((price.match(/税込\s*([\d,]+円)/) || [])[1] || price), releaseMonth: rel.month, image: imgs[0] || null, thumb: imgs.find((u) => /-600x600/.test(u)) || imgs[0] || null, url, announced: true });
      }
      if (!upcoming) break;
    }
    return out;
  },

  // Sentinel (RIOBOT, FIGHTING ARMOR…): items marked 受注中・未発売.
  async sentinel({ get, prev }) {
    // Since the December 2026 redesign the list no longer says what is on preorder. Store-limited
    // editions state their order period on the item page; for the rest only the release month is known.
    const base = 'https://www.sen-ti-nel.co.jp';
    const kinds = { action_figure: 'アクションフィギュア', scale_figure: 'スケールフィギュア', 'plastic-model-kit': 'プラスチックモデル' };
    const jstNow = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 16);
    const p2 = (n) => String(n || 0).padStart(2, '0');
    const out = [];
    let cards = 0;
    for (let page = 1; page <= 4; page++) {
      const html = await get(`${base}/items/search${page > 1 ? `?page=${page}` : ''}`);
      if (!html) break;
      for (const b of html.split('<div class="item-list-col3">').slice(1)) {
        const path = (b.match(/href="(\/items\/[^"?#]+)"/) || [])[1];
        const spans = [...b.matchAll(/<span>([\s\S]*?)<\/span>/g)].map((m) => text(m[1]).replace(/\s+/g, ' ').trim());
        if (!path || !spans[0]) continue;
        cards++;
        // The page hides cards whose publication time has not come; so do we.
        const pub = (b.match(/class="sn-open"[^>]*>\s*(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/) || []);
        if (pub[1] && `${pub[1]}-${p2(pub[2])}-${p2(pub[3])}T${p2(pub[4])}:${p2(pub[5])}` > jstNow) continue;
        const rel = parseReleaseMonth(spans.slice(1).find((s) => /\d{4}年\d{1,2}月/.test(s)));
        if (!rel.month || rel.month < thisMonth()) continue;
        const id = path.split('/').pop().replace(/[^\w-]/g, '');
        const img = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1];
        const pic = img ? new URL(img, base).href : null;
        const limited = /限定/.test(spans[0]);
        const facts = await prev.reuse(`sentinel-${id}`, async () => {
          const t = text((await get(base + path)) || '');
          const price = t.match(/価格：\s*([\d,]{3,})/);
          const tall = t.match(/全高[^\d]{0,8}([\d.]+)\s*(mm|cm)/);
          const end = limited && t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s*(?:[（(][^）)]*[）)])?\s*(\d{1,2}):(\d{2})\s*まで/);
          return {
            priceJpy: price ? num(price[1]) : null,
            spec: tall ? `全高：約${tall[1]}${tall[2]}` : null,
            ...(end ? { preorderEnd: `${end[1]}-${p2(end[2])}-${p2(end[3])}`, preorderEndAt: `${end[1]}-${p2(end[2])}-${p2(end[3])}T${p2(end[4])}:${end[5]}:00+09:00` } : {}),
          };
        });
        out.push({ sourceId: id, name: spans[0], maker: '千値練', category: kinds[path.split('/')[2]] || null, series: spans[1] && !/\d{4}年/.test(spans[1]) ? spans[1] : null, releaseMonth: rel.month, image: pic, thumb: pic, url: base + path, isRerelease: /再販|再版|再生産/.test(spans[0]), ...facts, open: true, announced: !facts.preorderEnd });
      }
    }
    return Object.assign(out, { mayBeEmpty: cards > 0 });
  },

  // Kaiyodo (Revoltech, ARTPLA): products with a future release month. Price and size are on the item pages.
  async kaiyodo({ get, prev }) {
    const out = [];
    for (let page = 1; page <= 4; page++) {
      const html = await get(`https://kaiyodo.co.jp/items/${page > 1 ? `page/${page}/` : ''}`);
      if (!html) break;
      for (const b of html.split(/<li class="heightLine" id="post-/).slice(1)) {
        const rel = parseReleaseMonth((b.match(/class="onsale">([^<]*)/) || [])[1]);
        const url = (b.match(/permalink" href="([^"]+)"/) || [])[1];
        const name = text((b.match(/entry_title">([\s\S]*?)<\/span>/) || [])[1] || '');
        if (!rel.month || rel.month < thisMonth() || !url || !name) continue;
        const srcs = [...b.matchAll(/(https:\/\/kaiyodo\.co\.jp\/[^\s"]+\.(?:jpg|png|webp))\s+(\d+)w/g)].sort((x, y) => x[2] - y[2]);
        const src = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1];
        const id = b.match(/^\d+/)[0];
        const page_ = await prev.reuse(`kaiyodo-${id}`, async () => {
          const t = text((await get(url)) || '');
          return { priceJpy: num((t.match(/税込(?:価格)?[：:]?\s*[¥￥]?\s*([\d,]{3,})\s*円/) || [])[1]), spec: tallness((t.match(/■サイズ\s*([^■]{0,60})/) || [])[1]) };
        });
        out.push({ sourceId: id, name, maker: '海洋堂', priceJpy: page_.priceJpy || null, spec: page_.spec || null, category: /リボルテック/.test(name) ? 'リボルテック' : /ARTPLA/.test(name) ? 'プラスチックモデル' : 'フィギュア', series: quoted(name), releaseMonth: rel.month, image: srcs.at(-1)?.[1] || src || null, thumb: (srcs.find((x) => x[2] >= 300) || srcs[0])?.[1] || src || null, url, isRerelease: /再販/.test(name), announced: true });
      }
    }
    return out;
  },

  // Aoshima (kits, ACKS, V.F.G.): products from this month on.
  async aoshima({ get }) {
    const out = new Map();
    const [y, m] = thisMonth().split('-');
    const query = `s=&when1-year=${y}&when1-day=${m}&when1-daynum=01&when2-year=&when2-day=&when2-daynum=`;
    for (let page = 1; page <= 8; page++) {
      const html = await get(`https://www.aoshima-bk.co.jp/product/${page > 1 ? `page/${page}/` : ''}?${query}`);
      if (!html) break;
      for (const b of html.split('<li>').slice(1)) {
        const id = (b.match(/\/product\/(\d{13})\//) || [])[1];
        const name = text((b.match(/<p><a [^>]*>([\s\S]*?)<\/a><\/p>/) || [])[1] || '');
        const rel = parseReleaseMonth((b.match(/class="release">([\s\S]*?)<\/p>/) || [])[1]);
        const img = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1];
        if (!id || !name || !rel.month || rel.month < thisMonth() || !/予定/.test(b) || /デカール|塗料|ディスプレイケース/.test(name)) continue;
        out.set(id, { sourceId: id, jan: id, name, maker: 'アオシマ', category: 'プラスチックモデル', priceJpy: parsePrice((b.match(/class="price">([^<]*)/) || [])[1]), releaseMonth: rel.month, image: img ? img.replace(/-178x148(?=\.)/, '') : null, thumb: img ? img.replace(/-178x148(?=\.)/, '') : null, url: `https://www.aoshima-bk.co.jp/product/${id}/`, announced: true });
      }
      if (!html.includes(`/page/${page + 1}/`)) break;
    }
    return [...out.values()];
  },

  // Myethos (Shanghai): official Japanese store; its product RSS lists what is on sale, item pages carry the window.
  async myethos({ get, prev }) {
    const rss = (await get('https://myethos.jp/rss/product?format=rss2')) || '';
    const out = [];
    for (const b of rss.split('<item>').slice(1)) {
      const id = (b.match(/<id>(\d+)<\/id>/) || [])[1];
      const name = decode((b.match(/<title>([^<]+)/) || [])[1] || '').trim();
      const img = (b.match(/<url>([^<]+)/) || [])[1];
      if (!id || !name) continue;
      const url = `https://myethos.jp/products/${id}`;
      const page = await prev.reuse(`myethos-${id}`, async () => {
        const h = (await get(url)) || '';
        const at = (k) => (h.match(new RegExp(`${k}:"(\\d{4}-\\d{2}-\\d{2}) (\\d{2}:\\d{2}:\\d{2})"`)) || []);
        const s = at('saleStartAt'), e = at('saleEndAt');
        const body = h.replace(/\\u003C/g, '<').replace(/\\u003E/g, '>').replace(/\\u002F/g, '/').replace(/\\[rn]/g, ' ');
        const t = text(body.slice(Math.max(0, body.indexOf('saleStartAt'))).slice(0, 60000));
        return { priceJpy: num((h.match(/base:\{id:\d+,price:(\d+)/) || [])[1]), preorderStart: s[1] || null, preorderEnd: e[1] || null, preorderEndAt: e[1] ? `${e[1]}T${e[2]}+09:00` : null,
          spec: (() => { const m = t.match(/(?:全高|高さ)[^\d。]{0,12}([\d.]+)\s*(mm|cm)/); return m ? `全高：約${m[1]}${m[2]}` : null; })() };
      });
      if (!page.preorderEnd || page.preorderEnd < today()) continue;
      out.push({ sourceId: id, jan: id.length === 13 ? id : null, name, maker: 'Myethos', series: quoted(name), category: /ブラインドボックス/.test(name) ? 'トレーディング・カプセルトイ' : 'スケールフィギュア', image: img || null, thumb: img || null, url, ...page, open: true });
    }
    return out;
  },

  // POP MART Japan store: the front page and its collections mark products 予約商品 (preorder) and 近日公開 (coming soon).
  async popmart({ get, prev }) {
    const html = (await get('https://www.popmart.com/jp')) || '';
    const out = new Map();
    const cards = html.split('<a class="group block').slice(1);
    // The collections the front page links to, first page only (robots.txt disallows ?page=).
    const more = uniq([...html.matchAll(/href="(\/jp\/collections\/[^"?]+)"/g)].map((m) => m[1]));
    for (const c of more) cards.push(...((await get(`https://www.popmart.com${c}`)) || '').split('<a class="group block').slice(1));
    for (const c of cards) {
      const b = c.slice(0, c.indexOf('</a>') + 1 || 8000);
      const path = (b.match(/href="(\/jp\/products\/[^"]*\/([0-9a-f-]{36}))"/) || []);
      const parts = decode(b.slice(b.indexOf('>') + 1).replace(/<[^>]+>/g, '|')).split('|').map((x) => x.trim()).filter(Boolean);
      const preorder = parts.includes('予約商品');
      if (!path[1] || out.has(path[2]) || !(preorder || parts.includes('近日公開')) || parts.includes('在庫切れ')) continue;
      const name = parts.filter((x) => !/^(予約商品|近日公開|新着|人気|(LOCAL|GLOBAL) EXPRESS|[¥￥][\d,]*|[\d,]+)$/.test(x))[0]?.replace(/\s+/g, ' ');
      if (!name) continue;
      const url = `https://www.popmart.com${path[1]}`;
      const page = await prev.reuse(`popmart-${path[2]}`, async () => {
        const h = (await get(url)) || '';
        const ship = text(h).match(/配送時間：?\s*(\d{4})\/(\d{2})\/(\d{2})/);
        const img = decode((h.match(/og:image" content="([^"]+)"/) || b.match(/<img[^>]+src="(https:[^"]+)"/) || [])[1] || '');
        return { releaseMonth: ship ? `${ship[1]}-${ship[2]}` : null, image: img || null, thumb: img || null };
      });
      out.set(path[2], { sourceId: path[2], name, maker: 'POP MART', category: /ぬいぐるみ/.test(name) ? 'ぬいぐるみ' : 'フィギュア', priceJpy: num((parts.find((x) => /^[¥￥][\d,]+/.test(x)) || '')), url, ...page, open: preorder });
    }
    return Object.assign([...out.values()], { mayBeEmpty: cards.length > 0 });
  },

  // Tokyo Figure: official store of the brand; it also takes orders for partner makers. Item pages state the window.
  async tokyofigure({ get, prev }) {
    const out = [];
    let cards = 0;
    for (let page = 1; page <= 30; page++) {
      const html = (await get(`https://tokyofigure.jp/products/list?pageno=${page}`)) || '';
      const list = html.split('<div class="productlist_l">').slice(1);
      cards += list.length;
      let ahead = 0;
      for (const b of list) {
        const id = (b.match(/products\/detail\/(\d+)/) || [])[1];
        const name = text((b.match(/class="productti">([\s\S]*?)<\/span>/) || [])[1] || '');
        const rel = parseReleaseMonth((b.match(/class="release_date">([\s\S]*?)<\/div>/) || [])[1]);
        const img = (b.match(/<img src="(https:[^"]+)"/) || [])[1] || null;
        if (!id || !name || !rel.month || rel.month < thisMonth()) continue;
        ahead++; // newest release month first
        if (UNFIT.test(name)) continue;
        const url = `https://tokyofigure.jp/products/detail/${id}`;
        const page_ = await prev.reuse(`tokyofigure-${id}`, async () => {
          const h = (await get(url)) || '';
          const t = text(h);
          const at = (k) => t.match(new RegExp(`${k}\\s*(\\d{4})/(\\d{2})/(\\d{2})\\s+(\\d{2}:\\d{2})`));
          const s = at('予約開始'), e = at('予約終了');
// The value is the first text after the label, in its own element.
          const field_ = (k) => (!h.includes(`${k}：`) ? null : decode((h.slice(h.indexOf(`${k}：`) + k.length + 1).match(/^(?:\s|<[^>]+>)*([^<]{1,60})/) || [])[1] || '').trim() || null);
          const tall = t.match(/全高[：:\s]*約?\s*([\d.]+)\s*(cm|mm)/);
          return {
            adult: /18歳未満|成人向け/.test(t) || undefined,
            maker: (field_('メーカー') || '東京フィギュア').normalize('NFKC').replace(/^(株式会社|有限会社)/, '').replace('プライム1スタジオ', 'Prime 1 Studio').replace('APEX TOYS', 'APEX'), series: field_('原作'),
            jan: (t.match(/JANコード\s*(\d{13})/) || [])[1] || null, preorderStart: s ? iso(s[1], s[2], s[3]) : null, preorderEnd: e ? iso(e[1], e[2], e[3]) : null,
            preorderEndAt: e ? `${iso(e[1], e[2], e[3])}T${e[4]}:00+09:00` : null, spec: tall ? `全高：約${tall[1]}${tall[2]}` : null,
          };
        });
        if (page_.adult || /ダイキ工業/.test(page_.maker) || !page_.preorderEnd || page_.preorderEnd < today()) continue;
        out.push({ sourceId: id, name, category: null, priceJpy: parsePrice((b.match(/id="price02_default"[^>]*>([^<]*)/) || [])[1]), releaseMonth: rel.month, image: img, thumb: img, url, ...page_, seller: '東京フィギュア', open: true });
      }
      if (!list.length || !ahead) break;
    }
    return Object.assign(out, { mayBeEmpty: cards > 0 });
  },

  // Bushiroad Creative: release dates only. The list has no dates, so the newest item pages are read.
  async bushiroad({ get, prev }) {
    const out = new Map();
    for (let page = 1; page <= 2; page++) {
      const html = (await get(`https://bushiroad-creative.com/products/${page > 1 ? `?pagenum=${page}` : ''}`)) || '';
      const list = html.split('p-block-c-b__cell').slice(1);
      for (const b of list) {
        const id = (b.match(/\/items\/(\d+)\//) || [])[1];
        const name = text((b.match(/product-title">([\s\S]*?)<\/p>/) || [])[1] || '');
        const img = (b.match(/<img src="([^"]+)"/) || [])[1] || null;
        if (!id || !name || out.has(id)) continue;
        const url = `https://bushiroad-creative.com/items/${id}/`;
        const facts = await prev.reuse(`bushiroad-${id}`, async () => {
          const t = text((await get(url)) || '');
          return { jan: (t.match(/JANコード\s*(\d{13})/) || [])[1] || null, priceJpy: parsePrice((t.match(/価格（税込）\s*([\d,]+円)/) || [])[1]), releaseMonth: parseReleaseMonth((t.match(/発売日\s*(\d{4}年\d{1,2}月)/) || [])[1]).month || null };
        });
        if (!facts.releaseMonth || facts.releaseMonth < thisMonth()) continue;
        out.set(id, { sourceId: id, name, maker: 'ブシロードクリエイティブ', series: quoted(name), category: text((b.match(/product-icon[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '') || null, image: img, thumb: img, url, ...facts, announced: true });
      }
      if (!list.length) break;
    }
    return [...out.values()];
  },

  // Volks: official Hobby Tengoku online store, preorder category. Item pages state when orders are accepted.
  async volks({ get, prev }) {
    const out = new Map();
    let cards = 0;
    for (let page = 1; page <= 4; page++) {
      const html = (await get(`https://hobby.ec.volks.co.jp/category/H_PREORDER/?SEARCH_MAX_ROW_LIST=30&item_list_mode=2&sort_order=1&request=page&next_page=${page}`)) || '';
      const list = html.replace(/<!--[\s\S]*?-->/g, '').split('<div class="img_box">').slice(1);
      cards += list.length;
      for (const b of list) {
        const id = (b.match(/\/category\/H_PREORDER\/(\d+)\.html/) || [])[1];
        const name = decode((b.match(/<img[^>]+alt="([^"]+)"/) || [])[1] || '').trim();
        if (!id || !name || out.has(id) || /^978/.test(id) || /【内金】/.test(name) || /販売終了|品切|予約受付終了/.test(b.split('</li>')[0]) || UNFIT.test(name)) continue;
        const url = `https://hobby.ec.volks.co.jp/item/${id}.html`;
        const facts = await prev.reuse(`volks-${id}`, async () => {
          const t = text((await get(url)) || '');
          const w = parseWindow((t.match(/販売日時：([\d/: -]{16,60})/) || [])[1]);
          const tall = t.match(/全高[：:\s]*約?\s*([\d.]+)\s*(cm|mm)/);
          return { ...w, releaseMonth: parseReleaseMonth((t.match(/お渡し時期\s*(\d{4}年\d{1,2}月)/) || [])[1]).month || null, spec: tall ? `全高：約${tall[1]}${tall[2]}` : null };
        });
        if (!facts.preorderEnd || facts.preorderEnd < today()) continue;
        const img = `https://hobby.ec.volks.co.jp/client_info/VOLKS/itemimage/${id}/${id}_thum.jpg`;
        out.set(id, { sourceId: id, jan: /^4[59]\d{11}$/.test(id) ? id : null, name, maker: 'ボークス', series: quoted(name), category: null, priceJpy: parsePrice((b.match(/class="price">([^<]*)/) || [])[1]), image: img, thumb: img, url, ...facts, open: true });
      }
      if (list.length < 30) break;
    }
    return Object.assign([...out.values()], { mayBeEmpty: cards > 0 });
  },

  // Tamiya: the new-item list gives a release date for scale models and Mini 4WD. RC cars, tools and books are left out.
  async tamiya({ get }) {
    const html = (await get('https://www.tamiya.com/japan/newitems/list.html', { encoding: 'shift_jis' })) || '';
    const out = new Map();
    for (const m of html.matchAll(/<li>\s*<a href="(https:\/\/www\.tamiya\.com\/japan\/products\/(\w+)\/[^"]*)"([\s\S]*?)<\/li>/g)) {
      const [, url, id, b] = m;
      const kind = (b.match(/class="category_(\d+)"/) || [])[1];
      const rel = b.match(/発売日：(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?/);
      const name = text((b.match(/<\/span>([\s\S]*?)<span>\s*発売日/) || b.match(/ITEM \w+\s*<\/span>([\s\S]*?)<span/) || [])[1] || '').replace(/^.*ITEM \w+\s*/, '');
      if (!['10', '30'].includes(kind) || !rel || !name || /ローラー|ベアリング|カッター|シャフト|モーター|ホイール(?!ダイヤ)/.test(name)) continue;
      const month = `${rel[1]}-${rel[2].padStart(2, '0')}`;
      if (month < thisMonth() || (rel[3] && iso(rel[1], rel[2], rel[3]) < today())) continue;
      const src = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1]?.trim();
      const img = src ? src.replace(/^\/\//, 'https://') : null;
      out.set(id, { sourceId: id, name, maker: 'タミヤ', category: kind === '30' ? 'ミニ四駆' : 'プラスチックモデル', priceJpy: num((b.match(/<p>\s*([\d,]+)円/) || [])[1]), releaseMonth: month, image: img, thumb: img, url, announced: true });
    }
    return Object.assign([...out.values()], { mayBeEmpty: html.includes('/japan/products/') });
  },

  // Hasegawa: one page per release month. The site has no valid HTTPS, so its photos cannot be shown on ours.
  async hasegawa({ get, prev }) {
    const out = new Map();
    let cards = 0;
    const start = new Date(`${thisMonth()}-01T00:00:00Z`);
    for (let k = 0; k < 6; k++) {
      const d = new Date(start);
      d.setUTCMonth(d.getUTCMonth() + k);
      const month = d.toISOString().slice(0, 7);
      const html = await get(`http://www.hasegawa-model.co.jp/month/${month.replace('-', '')}/`);
      if (!html) break;
      const list = html.replace(/<!--[\s\S]*?-->/g, '').split('<li>').slice(1);
      for (const b of list) {
        const url = (b.match(/href="(http:\/\/www\.hasegawa-model\.co\.jp\/product\/([^"/]+)\/)"/) || []);
        const name = text((b.match(/class="a_item_title">([\s\S]*?)<\/div>/) || [])[1] || '');
        const day = b.match(/(?:発送|発売)：(\d{4})年(\d{1,2})月(\d{1,2})日/);
        if (!url[1] || !name) continue;
        cards++;
        if (out.has(url[2]) || (day && iso(day[1], day[2], day[3]) < today()) || /デカール|塗料|工具|接着剤|ニッパー/.test(name)) continue;
        // Reruns of old aircraft and ships would bury everything else: keep new kits, and reruns of character kits.
        const again = /a_item_topic_re">\s*再販/.test(b);
        if (again && !/マクロス|バルキリー|バトロイド|クァドラン|リガード|ヌージャデル|たまご|フィギュア|エースコンバット|ACE COMBAT|バーチャロイド|ファイアボール|メルジーネ|エリア88|モスピーダ|ウィーゴ|[「『]/.test(name)) continue;
        const facts = await prev.reuse(`hasegawa-${url[2]}`, async () => {
          const t = text(((await get(url[1])) || '').replace(/<!--[\s\S]*?-->/g, ''));
          const full = name.endsWith('…') && t.startsWith(name.slice(0, -1)) ? t.split(/\s*[|｜]\s*|\s+株式会社/)[0] : name;
          return { name: full, jan: (t.match(/(4967834\d{6})/) || [])[1] || null, priceJpy: num((t.match(/税込価格[：…\s]*([\d,]+)円/) || [])[1]) };
        });
        const scale = (text((b.match(/class="a_item_scale">([\s\S]*?)<\/div>/) || [])[1] || '').match(/1:(\d{1,3})/) || [])[1];
        out.set(url[2], { sourceId: url[2], name, maker: 'ハセガワ', category: 'プラスチックモデル', series: quoted(name), spec: scale ? `1/${scale}スケール` : null, releaseMonth: month, isRerelease: again, image: null, thumb: null, url: url[1], ...facts, announced: true });
      }
    }
    return Object.assign([...out.values()], { mayBeEmpty: cards > 0 });
  },

  // CAPCOM official store (e-capcom): its preorder list. Game software, clothing and similar are left out.
  async capcom({ get, prev }) {
    const out = new Map();
    let cards = 0;
    for (let page = 1; page <= 8; page++) {
      const html = (await get(`https://www.e-capcom.com/shop/e/eRESERVE${page > 1 ? `_p${page}` : ''}/`, { encoding: 'shift_jis' })) || '';
      const list = html.split('tile_item_">').slice(1);
      cards += list.length;
      for (const b of list) {
        const id = (b.match(/\/shop\/g\/g(\w+)\//) || [])[1];
        const name = decode((b.match(/class="goods_name_"[^>]*title="([^"]+)"/) || [])[1] || '').replace(/\s+/g, ' ').trim();
        if (!id || !name || out.has(id) || !/reservation\.png/.test(b) || !/フィギュア|ぬい|ソフビ|スタチュー|モデル|モンでふぉ|プラキット|プラモデル|マスコット|アクリルスタンド|アクスタ/.test(name) || /Switch|PS5|Tシャツ|パーカー|ポーチ|ポンチョ/.test(name)) continue;
        const url = `https://www.e-capcom.com/shop/g/g${id}/`;
        const facts = await prev.reuse(`capcom-${id}`, async () => {
          const h = (await get(url, { encoding: 'shift_jis' })) || '';
          const t = text(h);
          const ship = t.match(/お届け開始日：\s*(\d{4})[年/](\d{1,2})/);
          const tall = t.match(/全高[：:\s]*約?\s*([\d.]+)\s*(cm|mm)/);
          return { releaseMonth: ship ? `${ship[1]}-${ship[2].padStart(2, '0')}` : null, spec: tall ? `全高：約${tall[1]}${tall[2]}` : null };
        });
        if (facts.releaseMonth && facts.releaseMonth < thisMonth()) continue;
        const img = (b.match(/data-original="([^"]+)"/) || [])[1] || null;
        const series = (name.match(/モンスターハンター|ストリートファイター|バイオハザード|ロックマン|デビル メイ クライ|プラグマタ|鬼武者|逆転裁判|大神/) || [])[0] || quoted(name);
        out.set(id, { sourceId: id, name, maker: 'カプコン', series, category: null, priceJpy: num((b.match(/([\d,]+)円\(税込\)/) || [])[1]), image: img, thumb: img, url, ...facts, open: true });
      }
      if (!list.length || !html.includes(`eRESERVE_p${page + 1}/`)) break;
    }
    return Object.assign([...out.values()], { mayBeEmpty: cards > 0 });
  },

  // WAVE: lists grouped under "2027年 7月発売" headings; the item page gives price, size and work.
  async wave({ get, prev }) {
    const out = new Map();
    for (const [cat, zh] of [['figure', null], ['plasticmodel', 'プラスチックモデル'], ['garagekit', 'ガレージキット']]) {
      const html = (await get(`https://www.hobby-wave.com/products-cat/${cat}/`)) || '';
      for (const sec of html.split(/<h3 class="product-index-ttl2[^"]*">/).slice(1)) {
        const rel = sec.match(/^\s*(\d{4})年\s*(\d{1,2})月発売/);
        if (!rel) continue;
        const month = `${rel[1]}-${rel[2].padStart(2, '0')}`;
        if (month < thisMonth()) continue;
        for (const b of sec.split('<li>').slice(1)) {
          const m = b.match(/href="(https:\/\/www\.hobby-wave\.com\/products\/([^"/]+)\/)"/);
          const name = text((b.match(/class="items-index-txt">([\s\S]*?)<\/span>/) || [])[1] || '');
          if (!m || !name || out.has(m[2]) || UNFIT.test(name)) continue;
          const img = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1] || null;
          const facts = await prev.reuse(`wave-${m[2]}`, async () => {
            const t = ((await get(m[1])) || '').replace(/<[^>]+>/g, '\n');
            const tall = t.match(/全高[：:\s]*約?\s*([\d.]+)\s*(cm|mm)/);
            return { priceJpy: num((t.match(/価格：[￥¥]\s*([\d,]+)/) || [])[1]), series: decode((t.match(/■登場作品：\s*([^\n■]+)/) || [])[1] || '').trim() || null, spec: tall ? `全高：約${tall[1]}${tall[2]}` : null };
          });
          out.set(m[2], { sourceId: m[2], name, maker: 'WAVE', category: zh, releaseMonth: month, image: img, thumb: img, url: m[1], ...facts, announced: true });
        }
      }
    }
    return [...out.values()];
  },

  // PLUM: one product list with release month and prices (with and without tax, in either order).
  async plum({ get }) {
    const html = (await get('https://www.pmoa.co.jp/product/index.html')) || '';
    const out = new Map();
    for (const b of html.split('<article>').slice(1)) {
      const link = b.match(/<a href="(\d+)\.html"[^>]*>([\s\S]*?)<\/a>/);
      const rel = b.match(/発売：\s*(\d{4})年(\d{1,2})月(再生産)?/);
      if (!link || !rel) continue;
      const month = `${rel[1]}-${rel[2].padStart(2, '0')}`;
      const label = text(link[2]);
      const name = (label.match(/「([\s\S]+)」/) || [])[1] || label;
      // Railway kits and their scenery are outside this site's subject.
      if (month < thisMonth() || UNFIT.test(name) || /^1\/(80|150)|電車|線路/.test(label)) continue;
      const prices = [...b.matchAll(/([\d,]{3,})円/g)].map((x) => num(x[1]));
      const scale = (label.match(/^1\/\d{1,3}/) || [])[0];
      const img = (b.match(/<img src="([^"]+)"/) || [])[1];
      const pic = img ? new URL(img, 'https://www.pmoa.co.jp/product/').href : null;
      out.set(`${link[1]}-${month}`, { sourceId: `${link[1]}`, name, maker: 'プラム', category: /プラスチック/.test(b) ? 'プラスチックモデル' : null, priceJpy: prices.length ? Math.max(...prices) : null, spec: scale ? `${scale}スケール` : null, releaseMonth: month, isRerelease: !!rel[3], image: pic, thumb: pic, url: `https://www.pmoa.co.jp/product/${link[1]}.html`, announced: true });
    }
    const ids = new Set();
    const list = [...out.values()].map((i) => (ids.has(i.sourceId) ? { ...i, sourceId: `${i.sourceId}-${i.releaseMonth}-${i.priceJpy}` } : (ids.add(i.sourceId), i)));
    return Object.assign(list, { mayBeEmpty: html.includes('<article>') });
  },

  // SOOTANG HOBBY is a shop, not a maker. The owner allowed it (2026-12-24) only for makers whose own site cannot be
  // read or does not exist (site/config.mjs SHOP_MAKERS). Its robots.txt forbids sort_by; the default order is newest first.
  async sootang({ get }) {
    const out = new Map();
    let cards = 0;
    for (const m of SHOP_MAKERS) {
      const base = m.handle ? `https://www.sootang.jp/collections/maker_${m.handle}?` : `https://www.sootang.jp/collections/vendors?q=${encodeURIComponent(m.vendor)}&`;
      for (let page = 1; page <= 12; page++) {
        const html = (await get(`${base}filter.v.availability=1&page=${page}`)) || '';
        const list = html.split('data-product-handle="').slice(1);
        cards += list.length;
        let taking = 0;
        for (const raw of list) {
          const b = raw.replace(/<script[\s\S]*?<\/script>/g, '');
          if (!/<li class="label-\d+">\s*予約受付中/.test(b)) continue;
          const handle = (raw.match(/^([^"]+)"/) || [])[1];
          const name = text((b.match(/grid-product__title[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '');
          const ship = b.match(/(\d{2})年(\d{1,2})月発送予定/);
          if (!handle || !name) continue;
          taking++;
          const month = ship ? `20${ship[1]}-${ship[2].padStart(2, '0')}` : null;
          if (out.has(handle) || (month && month < thisMonth()) || UNFIT.test(name)) continue;
          const prices = [...b.matchAll(/[¥￥]\s*([\d,]+)/g)].map((x) => num(x[1]));
          const src = (b.match(/<img[^>]+src="(\/\/www\.sootang\.jp\/cdn\/[^"]+)"/) || [])[1];
          const img = src ? `https:${decode(src).replace(/&width=\d+/, '')}` : null;
          const work = text((b.match(/href="\/search\?q=[^"]*"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '');
          out.set(handle, { sourceId: handle, jan: /^\d{13}$/.test(handle) ? handle : null, name, maker: m.name, series: work || quoted(name), category: null, priceJpy: prices[0] || null, releaseMonth: month,
            image: img ? `${img}&width=1080` : null, thumb: img ? `${img}&width=360` : null, url: `https://www.sootang.jp/products/${handle}`, seller: 'SOOTANG HOBBY', open: true });
        }
        if (!taking || list.length < 28) break;
      }
    }
    if (!cards) throw new Error('no product cards; the page layout may have changed');
    return [...out.values()];
  },
};

// ---------- runner ----------
async function main() {
  const wanted = process.argv.slice(2).filter((a) => SOURCES[a]);
  const all = await loadData();
  const updated = JSON.parse(await readFile(`${ROOT}/data/items.json`, 'utf8')).sourceUpdatedAt || {};
  const now = today();
  const aliases = JSON.parse(await readFile(`${ROOT}/data/aliases.json`, 'utf8')).series;
  const work = seriesNamer([...all.filter((i) => i.source === 'gsc' && i.series).map((i) => i.series), ...Object.keys(aliases)]);
  let failed = 0;
  for (const key of wanted.length ? wanted : Object.keys(SOURCES)) {
    // Many pages to read for data that changes slowly: once a day is enough.
    if (['sootang', 'tokyofigure', 'hasegawa'].includes(key) && !wanted.length && Date.now() - Date.parse(updated[key] || 0) < 20 * 36e5) continue;
    const old = new Map(all.filter((i) => i.source === key).map((i) => [i.id, i]));
    const reuseFields = ['name', 'maker', 'priceJpy', 'preorderStart', 'preorderEnd', 'preorderEndAt', 'releaseMonth', 'spec', 'series', 'jan', 'image', 'thumb'];
    const read = new Map(); // id -> day its item page was last read
    const prev = {
      // Item pages are re-read every few days; in between, last time's facts are kept.
      async reuse(id, load) {
        const o = old.get(id);
        if (o?.pageReadAt && (Date.parse(now) - Date.parse(o.pageReadAt)) / 864e5 < REFRESH_DAYS) {
          read.set(id, o.pageReadAt);
          return Object.fromEntries(reuseFields.filter((k) => o[k] != null).map((k) => [k, o[k]]));
        }
        read.set(id, now);
        return load();
      },
      // Facts that never change (series, size) are read once, a limited number of pages per run. A source that
      // learns to read more raises `version`, and its pages are read again; until then the old facts stay.
      async once(id, load, version = 1) {
        const o = old.get(id);
        if (Number(o?.detailRead || 0) < version && budget-- > 0) {
          detail.set(id, version);
          return load();
        }
        if (o?.detailRead) detail.set(id, o.detailRead);
        return { series: o?.series || null, spec: o?.spec || null };
      },
    };
    const detail = new Map();
    let budget = Number(process.env.DETAIL_CAP || 60);
    try {
      const list = await SOURCES[key]({ get: makeFetcher(), prev });
      if (!list.length && !list.mayBeEmpty) throw new Error('nothing parsed; the page layout may have changed');
      // Without a closing date, a product due out this month is no longer a preorder worth listing.
      const late = (f) => f.open && !f.preorderEnd && ['tamashii', 'sentinel'].includes(key) && f.releaseMonth && f.releaseMonth <= thisMonth();
      const items = list.filter((f) => (!f.preorderEnd || f.preorderEnd >= now) && !late(f)).map(({ open, announced, ...f }) => {
        const id = `${key}-${f.sourceId}`;
        const waiting = announced || !open || (f.preorderStart && f.preorderStart > now);
        return { ...f, series: work(f.series), spec: f.spec || null, id, source: key, seller: f.seller || f.maker, pageReadAt: read.get(id), detailRead: detail.get(id), firstSeen: old.get(id)?.firstSeen || now, fetchedAt: now, ...(waiting ? { stage: 'announced' } : {}) };
      });
      const was = [...old.values()].filter((i) => i.status === 'open').length;
      if (was >= 20 && items.length < was * 0.4) throw new Error(`list shrank from ${was} to ${items.length}; refusing to update`);
      await savePreorders(key, items, { goneAs: key === 'sootang' ? 'delisted' : 'closed' });
      await noteRun(key);
    } catch (err) {
      failed++;
      console.error(`SCRAPE FAILED (${key}): ${err.message}`);
      await noteRun(key, err);
    }
  }
  if (failed) process.exit(1);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
