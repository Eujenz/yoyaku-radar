// MegaHouse (megahobby.jp) new-product calendar scraper.
// Reads the public "新作カレンダー" listing (name, release month, list price, link) and, once a week, each item page
// for the size, the product kind in its breadcrumbs and the full-size photo's address.
// No descriptions and no images are stored. The site gives no preorder window, so items are 'announced'.
import { fileURLToPath } from 'node:url';
import { makeFetcher, decode, text, today, thisMonth, parseReleaseMonth, parsePrice, loadData, saveSource, noteRun, announcedItem } from './lib.mjs';

const BASE = 'https://www.megahobby.jp';
const REFRESH_DAYS = 7;

export function parseListing(html, now = today()) {
  const out = [];
  for (const block of html.split('<div class="products').slice(1)) {
    const id = (block.match(/href="\/products\/item\/(\d+)\/?"/) || [])[1];
    const name = (block.match(/<dd class="p_name">([\s\S]*?)<\/dd>/) || [])[1];
    if (!id || !name) continue;
    const release = parseReleaseMonth((block.match(/発売日[：:]\s*<span>([^<]*)<\/span>/) || [])[1]);
    const price = parsePrice((block.match(/希望小売価格[：:]\s*<span>([^<]*)<\/span>/) || [])[1]);
    const thumb = (block.match(/<dt><img src="(\/images\/item\/[^"]+)"/) || [])[1];
    const cleanName = text(name);
    out.push(
      announcedItem({
        id: `mh-${id}`,
        source: 'mh',
        sourceId: id,
        name: cleanName,
        maker: 'メガハウス',
        seller: 'メガハウス',
        priceJpy: price,
        releaseMonth: release.month,
        releaseText: release.text,
        thumb: thumb ? BASE + decode(thumb) : null,
        image: thumb ? BASE + decode(thumb) : null,
        isRerelease: /再販/.test(cleanName),
        url: `${BASE}/products/item/${id}/`,
        firstSeen: now,
        fetchedAt: now,
      }),
    );
  }
  return out;
}

export function parseDetail(html) {
  const crumbs = [...((html.match(/<div id="breadcrumb"[\s\S]*?<\/div>/) || [])[0] || '').matchAll(/<li><a href="\/products\/[^"]*">([^<]+)<\/a>/g)].map((m) => text(m[1]));
  const img = (html.match(/<div class="item_main">\s*<img src="(\/images\/item\/[^"]+)"/) || [])[1];
  const size = text(html.replace(/<script[\s\S]*?<\/script>/g, '')).normalize('NFKC').match(/全高\s*:?\s*約?\s*([\d.]+)\s*(mm|cm)/);
  return { category: crumbs[0] || null, spec: size ? `全高：約${size[1]}${size[2]}` : null, image: img ? BASE + decode(img) : null };
}

async function main() {
  const get = makeFetcher();
  const html = await get(`${BASE}/products/order_calender/`);
  if (!html) throw new Error('order_calender returned 404');
  const fresh = parseListing(html);
  if (fresh.length === 0) throw new Error('No products parsed; the page layout may have changed.');
  const prev = new Map((await loadData()).map((i) => [i.id, i]));
  // The calendar moves on after a few weeks, but announced items stay on the site until their month is over (saveSource).
  const listed = new Set(fresh.map((i) => i.id));
  const carried = [...prev.values()].filter((i) => i.source === 'mh' && !listed.has(i.id) && i.releaseMonth >= thisMonth());
  for (const i of [...fresh, ...carried]) {
    const old = prev.get(i.id);
    if (old?.firstSeen) i.firstSeen = old.firstSeen;
    let page = null;
    if (old?.pageReadAt && (Date.parse(today()) - Date.parse(old.pageReadAt)) / 864e5 < REFRESH_DAYS) {
      page = { category: old.category, spec: old.spec, image: old.image, pageReadAt: old.pageReadAt };
    } else {
      try {
        const html = await get(i.url);
        if (html) page = { ...parseDetail(html), pageReadAt: today() };
      } catch (err) {
        console.warn(err.message); // the listing alone is enough; try the page again next time
      }
    }
    if (page) Object.assign(i, page, { image: page.image || i.image, thumb: page.image || i.thumb });
  }
  const noPrice = fresh.filter((i) => !i.priceJpy).length;
  if (fresh.length >= 10 && noPrice > fresh.length * 0.5) throw new Error(`${noPrice}/${fresh.length} items have no price; layout may have changed.`);
  await saveSource('mh', [...fresh, ...carried]);
  await noteRun('mh');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(async (err) => {
    console.error(`SCRAPE FAILED (megahouse): ${err.message}`);
    await noteRun('mh', err);
    process.exit(1);
  });
}
