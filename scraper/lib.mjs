// Shared helpers for the "announcement" sources (MegaHouse, ALTER).
// These sites publish new-product announcements with a release month and price, but no preorder
// window, so their items are stored with stage: 'announced' and never counted as open preorders.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const DATA_FILE = `${ROOT}/data/items.json`;
export const HEALTH_FILE = `${ROOT}/data/health.json`;
export const UA = `YoyakuBot/0.2 (preorder deadline calendar; ${process.env.SITE_URL || 'contact via site'})`;
const DELAY_MS = Number(process.env.SCRAPE_DELAY_MS || 1200);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const jstNow = () => new Date(Date.now() + 9 * 3600e3);
export const today = () => jstNow().toISOString().slice(0, 10);
export const thisMonth = () => today().slice(0, 7);

// Named entities seen in product names. &amp; is decoded last so that "&amp;Delta;" stays literal text.
const ENTITIES = { quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', times: '×', ldquo: '"', rdquo: '"', lsquo: '‘', rsquo: '’', hellip: '…', ndash: '–', mdash: '—', middot: '・', trade: '™', reg: '®', copy: '©', deg: '°', hearts: '♥', star: '☆', infin: '∞', eacute: 'é', Eacute: 'É', uuml: 'ü', ouml: 'ö', auml: 'ä', Alpha: 'Α', Delta: 'Δ', Omega: 'Ω', Sigma: 'Σ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', omega: 'ω', nu: 'ν', mu: 'μ' };
export const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m)
    .replace(/&amp;/g, '&');
export const text = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// One request at a time, at least DELAY_MS apart, retried twice. 404 resolves to null.
export function makeFetcher() {
  let last = 0;
  return async function get(url, { encoding = 'utf-8' } = {}) {
    for (let attempt = 1; ; attempt++) {
      const wait = last + DELAY_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      try {
        const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json,application/xml;q=0.9,*/*;q=0.5', 'accept-language': 'ja' }, signal: AbortSignal.timeout(30000) });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return new TextDecoder(encoding).decode(await res.arrayBuffer());
      } catch (err) {
        if (attempt >= 3) throw new Error(`GET ${url} failed: ${err.message}`);
        await sleep(3000 * attempt);
      }
    }
  };
}

// "2027年5月下旬" -> { month: '2027-05', text: '2027年5月下旬' }
export function parseReleaseMonth(s) {
  const m = String(s || '').match(/(\d{4})年\s*(\d{1,2})月(上旬|中旬|下旬)?/);
  return m ? { month: `${m[1]}-${m[2].padStart(2, '0')}`, text: `${m[1]}年${Number(m[2])}月${m[3] || ''}` } : { month: null, text: null };
}

// "19,800円(税込)" -> 19800. When both are given ("29,480円（税抜26,800円）") the first number is the tax-included one.
export function parsePrice(s) {
  const m = String(s || '').match(/([\d,]{3,})\s*円/);
  const n = m ? Number(m[1].replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function loadFile() {
  try {
    return JSON.parse(await readFile(DATA_FILE, 'utf8'));
  } catch {
    return { items: [] };
  }
}
export async function loadData() {
  return (await loadFile()).items;
}

// Remembers which sources are failing and since when; a success clears it. scripts/health.mjs reads this and tells the owner.
export async function noteRun(source, err = null) {
  const health = await readFile(HEALTH_FILE, 'utf8').then(JSON.parse, () => ({}));
  const { failingSince, error, ...rest } = health[source] || {};
  health[source] = err ? { ...rest, failingSince: failingSince || new Date().toISOString(), error: String(err.message || err).slice(0, 300) } : rest;
  await writeFile(HEALTH_FILE, JSON.stringify(health, null, 1) + '\n');
}

// Replace one source's items with the fresh ones, leaving every other source untouched.
// Announced items stay on the site until their release month is over, even after the
// source's listing has moved on to newer announcements.
export async function saveSource(source, fresh) {
  const file = await loadFile();
  const prev = file.items;
  const now = today();
  const freshIds = new Set(fresh.map((i) => i.id));
  const carried = prev.filter((i) => i.source === source && !freshIds.has(i.id) && i.releaseMonth && i.releaseMonth >= thisMonth());
  const others = prev.filter((i) => i.source !== source);
  const items = [...others, ...fresh, ...carried].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  await mkdir(dirname(DATA_FILE), { recursive: true });
  // updatedAt belongs to the Good Smile scrape (scripts/check.mjs uses it to catch a stalled main source),
  // so this source records its own time instead of touching it.
  const out = { updatedAt: file.updatedAt, sourceUpdatedAt: { ...file.sourceUpdatedAt, [source]: new Date().toISOString() }, items };
  await writeFile(DATA_FILE, JSON.stringify(out, null, 1) + '\n');
  console.log(`${source}: ${fresh.length} listed, ${carried.length} carried over, ${now}`);
}

// Same, for sources that publish a real preorder window. Items that leave the list, or whose window has
// passed, are kept as closed for a while (like the Good Smile ones) so links to them keep working.
const KEEP_CLOSED_DAYS = 60;
// goneAs: 'delisted' for a shop, where a vanished item means the shop took it down (sold out, paused, shipped), not that
// the preorder closed. It leaves every list but stays on file, so a visitor following it learns why it is gone.
export async function savePreorders(source, fresh, { goneAs = 'closed' } = {}) {
  const file = await loadFile();
  const now = today();
  const ids = new Set(fresh.map((i) => i.id));
  const gone = file.items
    .filter((i) => i.source === source && !ids.has(i.id) && i.stage !== 'announced')
    // Gone without a closing date because it is due out: not "closed", simply no longer a preorder.
    .filter((i) => goneAs === 'delisted' || i.status === 'closed' || i.preorderEnd || !i.releaseMonth || i.releaseMonth > thisMonth())
    .map((i) => (i.status === goneAs ? i : { ...i, status: goneAs, closedAt: now }))
    .filter((i) => (Date.parse(now) - Date.parse(i.closedAt)) / 864e5 <= KEEP_CLOSED_DAYS);
  const blank = { series: null, category: null, spec: null, jan: null, priceJpy: null, preorderStart: null, preorderEnd: null, preorderEndAt: null, releaseMonth: null, availability: null, image: null, thumb: null, isRerelease: false, shops: [] };
  const rows = fresh.map((i) => ({ ...blank, ...i, status: 'open' }));
  const items = [...file.items.filter((i) => i.source !== source), ...rows, ...gone].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const out = { updatedAt: file.updatedAt, sourceUpdatedAt: { ...file.sourceUpdatedAt, [source]: new Date().toISOString() }, items };
  await writeFile(DATA_FILE, JSON.stringify(out, null, 1) + '\n');
  console.log(`${source}: ${rows.length} listed (${rows.filter((i) => i.preorderEnd).length} with a deadline, ${rows.filter((i) => i.stage).length} announced), ${gone.length} ${goneAs}`);
}

export function announcedItem(fields) {
  return {
    jan: null, preorderStart: null, preorderEnd: null, preorderEndAt: null, availability: null,
    shops: [], series: null, category: null, spec: null, isRerelease: false,
    ...fields,
    stage: 'announced',
    status: 'open',
  };
}
