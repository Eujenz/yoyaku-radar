// Health check run before every deploy. Exits non-zero (and so blocks the deploy) when the
// data or the built site looks wrong. Usage: node scripts/check.mjs [data|site]
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE, SOURCES } from '../site/config.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const mode = process.argv[2] || 'all';
const errors = [];
const warn = [];

if (mode === 'data' || mode === 'all') {
  const { items, updatedAt, sourceUpdatedAt = {} } = JSON.parse(await readFile(`${ROOT}/data/items.json`, 'utf8'));
  // These thresholds guard the main source (Good Smile) and can block a deploy. The other makers publish
  // different things (many have no closing date), so scraper/makers.mjs validates them and here they only warn.
  const open = items.filter((i) => i.source === 'gsc' && i.status === 'open' && i.stage !== 'announced');
  if (open.length < 20) errors.push(`only ${open.length} open items`);
  const ageH = (Date.now() - Date.parse(updatedAt)) / 36e5;
  if (ageH > 36) errors.push(`data is ${ageH.toFixed(0)} hours old`);
  const ids = new Set();
  for (const i of items) {
    if (ids.has(i.id)) errors.push(`duplicate id ${i.id}`);
    ids.add(i.id);
    if (!i.name || !i.url || !i.fetchedAt) errors.push(`${i.id}: missing name, url or fetchedAt`);
    for (const k of ['preorderStart', 'preorderEnd'])
      if (i[k] && Number.isNaN(Date.parse(i[k]))) errors.push(`${i.id}: bad ${k} ${i[k]}`);
    if (i.preorderStart && i.preorderEnd && i.preorderEnd < i.preorderStart) warn.push(`${i.id}: ends before it starts`);
  }
  const rate = (k) => open.filter((i) => i[k]).length / Math.max(open.length, 1);
  if (rate('preorderEnd') < 0.35) errors.push(`only ${(rate('preorderEnd') * 100).toFixed(0)}% of open items have a deadline`);
  if (rate('priceJpy') < 0.6) errors.push(`only ${(rate('priceJpy') * 100).toFixed(0)}% of open items have a price`);
  if (rate('series') < 0.5) warn.push(`only ${(rate('series') * 100).toFixed(0)}% of open items have a series`);
  for (const i of items) if (!SOURCES[i.source]) errors.push(`${i.id}: source ${i.source} is missing in site/config.mjs`);
  for (const src of Object.keys(SOURCES).filter((k) => k !== 'gsc')) {
    const list = items.filter((i) => i.source === src && i.status === 'open');
    const share = (k) => list.filter((i) => i[k]).length / Math.max(list.length, 1);
    if (list.length >= 5 && share('priceJpy') < 0.6 && !['kaiyodo', 'banpresto', 'fnex'].includes(src)) warn.push(`${src}: only ${(share('priceJpy') * 100).toFixed(0)}% of items have a price`);
    if (list.length >= 5 && share('releaseMonth') < 0.6 && !['sootang', 'prime1', 'myethos', 'ssf', 'fnex', 'popmart'].includes(src)) warn.push(`${src}: only ${(share('releaseMonth') * 100).toFixed(0)}% of items have a release month`);
    const age = (Date.now() - Date.parse(sourceUpdatedAt[src])) / 36e5;
    if (!(age <= 72)) warn.push(`${src}: source data is ${Number.isFinite(age) ? age.toFixed(0) + ' hours old' : 'missing an update time'}`);
    console.log(`data: ${src} ${list.length} items, ${list.filter((i) => i.stage === 'announced').length} announced, ${list.filter((i) => i.preorderEnd).length} with a deadline`);
  }
  console.log(`data: ${items.length} items; Good Smile: ${open.length} open, deadline ${(rate('preorderEnd') * 100).toFixed(0)}%, price ${(rate('priceJpy') * 100).toFixed(0)}%, series ${(rate('series') * 100).toFixed(0)}%`);
}

if (mode === 'site' || mode === 'all') {
  const dist = `${ROOT}/dist`;
  const walk = async (dir) =>
    (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])))).flat();
  const all = await walk(dist);
  const exists = async (p) => stat(p).then((s) => s.isFile(), () => false);
  let links = 0;
  for (const file of all.filter((f) => f.endsWith('.html'))) {
    const html = await readFile(file, 'utf8');
    if (!/<title>[^<]+<\/title>/.test(html) || !/<meta name="description" content="[^"]+/.test(html)) errors.push(`${file}: missing title or description`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try {
        JSON.parse(m[1]);
      } catch {
        errors.push(`${file}: invalid JSON-LD`);
      }
    }
    for (const m of html.matchAll(/href="([^"]+)"/g)) {
      const h = m[1].replace(/&amp;/g, '&');
      const local = h.startsWith(SITE.url) ? h.slice(SITE.url.length) : h.startsWith('/') && !h.startsWith('//') ? h.slice(SITE.base.length) : null;
      if (local === null) continue;
      links++;
      let p = decodeURI(local.split(/[?#]/)[0]) || '/';
      if (p.endsWith('/')) p += 'index.html';
      if (!(await exists(dist + p))) errors.push(`${file.slice(dist.length)}: broken link ${h}`);
    }
  }
  for (const f of ['api/preorders.json', 'api/closing-soon.json', 'api/openapi.json']) JSON.parse(await readFile(`${dist}/${f}`, 'utf8'));
  {
    // A saved id that is missing here would leave a visitor's reminder without an answer.
    const { items: tracked } = JSON.parse(await readFile(`${dist}/api/track.json`, 'utf8'));
    const { items } = JSON.parse(await readFile(`${ROOT}/data/items.json`, 'utf8'));
    for (const i of items) if (!['open', 'announced', 'closed', 'delisted', 'unknown'].includes(tracked[i.id]?.status)) errors.push(`track.json: ${i.id} has no valid status`);
    for (const [id, t] of Object.entries(tracked)) if (t.replaced_by && !tracked[t.replaced_by]) errors.push(`track.json: ${id} points to a missing item`);
    for (const p of JSON.parse(await readFile(`${dist}/api/preorders.json`, 'utf8')).items) if (tracked[p.id]?.status !== 'open') errors.push(`track.json: ${p.id} is open but tracked as ${tracked[p.id]?.status}`);
  }
  {
    // The browser builds its lists from index.json; it must hold exactly what the site shows as open or announced.
    const index = JSON.parse(await readFile(`${dist}/assets/index.json`, 'utf8'));
    const { items: tracked } = JSON.parse(await readFile(`${dist}/api/track.json`, 'utf8'));
    const live = Object.values(tracked).filter((t) => ['open', 'announced'].includes(t.status)).length;
    if (index.items.length !== live) errors.push(`index.json has ${index.items.length} items, track.json has ${live} open or announced`);
    const sprite = new Set([...(await readFile(`${dist}/assets/icons.svg`, 'utf8')).matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
    for (const [t] of index.types) if (!sprite.has(`t-${t}`)) errors.push(`icons.svg: no silhouette for ${t}`);
    const code = await readFile(`${dist}/assets/app.js`, 'utf8') + await readFile(`${dist}/index.html`, 'utf8') + await readFile(`${dist}/cabinet/index.html`, 'utf8');
    for (const m of code.matchAll(/icon\('([a-z]+)'\)|icons\.svg[^#"]*#([\w-]+)/g)) if (!sprite.has(m[1] || m[2])) errors.push(`icons.svg: no icon ${m[1] || m[2]}`);
  }
  if (process.env.REQUIRE_FONTS === '1' && !/@font-face/.test(await readFile(`${dist}/assets/fonts.css`, 'utf8'))) errors.push('web fonts missing');
  for (const f of ['llms.txt', 'llms-full.txt', 'robots.txt', 'sitemap.xml', 'feed.xml', 'closing.xml', 'calendar.ics'])
    if (!(await exists(`${dist}/${f}`))) errors.push(`missing ${f}`);
  console.log(`site: ${all.length} files, ${links} internal links checked`);
}

for (const w of warn.slice(0, 20)) console.warn(`warning: ${w}`);
if (errors.length) {
  for (const e of errors.slice(0, 40)) console.error(`ERROR: ${e}`);
  console.error(`${errors.length} error(s)`);
  process.exit(1);
}
console.log('checks passed');
