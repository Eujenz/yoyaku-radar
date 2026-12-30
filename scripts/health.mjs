// Notices when a source stops working, so that nobody has to read the run logs (Sentinel failed unseen for six
// days in December 2026). Runs after the scrapers. Two kinds of trouble:
//   - a source that has kept failing, or has not been read, for a while (recorded by scraper/lib.mjs noteRun)
//   - a source that still answers but suddenly gives far less: prices, months, photos… missing from most items
// Each source in trouble gets one GitHub issue, which is closed again when the source recovers.
// Usage: node scripts/health.mjs [--dry]   (--dry prints what it would do and writes nothing)
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { ROOT, HEALTH_FILE, DATA_FILE } from '../scraper/lib.mjs';
import { SOURCES } from '../site/config.mjs';

const TELL_AFTER_H = 24; // a few failed runs in a row are normal
const NOT_READ_H = 48;
const ACCEPT_DAYS = 14; // after this long the smaller amount is taken as the new normal
const FIELDS = { priceJpy: '價格', releaseMonth: '發售月份', thumb: '圖片', series: '作品名', spec: '規格', preorderEnd: '截止日', category: '系列' };
const TITLE = '抓取失敗：';

// Compares a source's items with what it usually gives. Returns the updated record.
export function judge(record, items, now) {
  const r = { ...record, usual: { ...record.usual } };
  const missing = [];
  if (items.length >= 8) {
    const accepted = r.dropSince && now - Date.parse(r.dropSince) > ACCEPT_DAYS * 864e5;
    for (const k of Object.keys(FIELDS)) {
      const share = items.filter((i) => i[k]).length / items.length;
      const usual = r.usual[k] ?? share;
      if (!accepted && usual >= 0.5 && share < usual / 2) missing.push(`${FIELDS[k]} ${Math.round(usual * 100)}% → ${Math.round(share * 100)}%`);
      else r.usual[k] = Math.round((share >= usual || accepted ? share : usual * 0.98 + share * 0.02) * 1000) / 1000;
    }
  }
  if (missing.length) Object.assign(r, { dropSince: r.dropSince || new Date(now).toISOString(), drop: missing.join('、') });
  else { delete r.dropSince; delete r.drop; }
  return r;
}

// What to tell the owner about one source, or null when it is fine (or has only just started failing).
export function trouble(key, record, lastRead, now) {
  const hours = (t) => (now - Date.parse(t)) / 36e5;
  if (key !== 'gsc' && record.failingSince && hours(record.failingSince) >= TELL_AFTER_H) return { since: record.failingSince, what: `讀取失敗：\`${record.error}\`` };
  if (key !== 'gsc' && !(hours(lastRead) < NOT_READ_H)) return { since: lastRead, what: '超過 48 小時沒有讀取成功，也沒有留下錯誤訊息。可能是執行時間到了還沒輪到它。' };
  if (record.dropSince && hours(record.dropSince) >= TELL_AFTER_H) return { since: record.dropSince, what: `讀得到，但資料突然變少：${record.drop}。可能是官網改版。` };
  return null;
}

const taipei = (t) => (t ? new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, dateStyle: 'medium', timeStyle: 'short' }) : '沒有紀錄');

async function main() {
  const dry = process.argv.includes('--dry');
  const now = Date.now();
  const file = JSON.parse(await readFile(DATA_FILE, 'utf8'));
  const health = await readFile(HEALTH_FILE, 'utf8').then(JSON.parse, () => ({}));
  const found = new Map();
  for (const key of Object.keys(SOURCES)) {
    const lastRead = key === 'gsc' ? file.updatedAt : file.sourceUpdatedAt?.[key];
    const items = file.items.filter((i) => i.source === key && i.status === 'open');
    health[key] = judge(health[key] || {}, items, now);
    const t = trouble(key, health[key], lastRead, now);
    if (t) found.set(key, { ...t, lastRead });
    if (t || health[key].failingSince || health[key].drop) console.log(`${key}: ${t ? 'tell the owner' : 'watching'} | ${health[key].error || health[key].drop || ''}`);
  }
  if (!dry) await writeFile(HEALTH_FILE, JSON.stringify(Object.fromEntries(Object.entries(health).filter(([k]) => SOURCES[k])), null, 1) + '\n');
  if (dry || !process.env.GITHUB_REPOSITORY) { console.log(`${found.size} source(s) to report`); return; }

  const gh = (...args) => execFileSync('gh', [...args, '--repo', process.env.GITHUB_REPOSITORY], { encoding: 'utf8' });
  const run = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  const open = JSON.parse(gh('issue', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title')).filter((i) => i.title.startsWith(TITLE));
  const titleOf = (key) => `${TITLE}${SOURCES[key].short}${SOURCES[key].zh ? `（${SOURCES[key].zh}）` : ''}`;
  for (const [key, t] of found) {
    if (open.some((i) => i.title === titleOf(key))) continue;
    gh('issue', 'create', '--title', titleOf(key), '--body', [
      `從 ${taipei(t.since)} 開始（台灣時間）。`, '', `- ${t.what}`, `- 上次讀取成功：${taipei(t.lastRead)}`, `- 官方網站：${SOURCES[key].url}`, `- 執行紀錄：${run}`, '',
      '網站會先沿用上次的資料；超過 10 天沒有更新時，這家的商品會從清單上移除。恢復後這則通知會自動關閉。',
    ].join('\n'));
    console.log(`issue opened: ${titleOf(key)}`);
  }
  for (const i of open) {
    const key = Object.keys(SOURCES).find((k) => titleOf(k) === i.title);
    if (key && found.has(key)) continue;
    gh('issue', 'close', String(i.number), '--comment', `已恢復正常。執行紀錄：${run}`);
    console.log(`issue closed: ${i.title}`);
  }
}
if (process.argv[1]?.endsWith('health.mjs')) await main();
