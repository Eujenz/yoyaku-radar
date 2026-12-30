// How products are sorted for browsing. Makers use dozens of their own category names; visitors think in
// three questions: what kind of thing is it (type), which product line (line), which work (work).
//   typeOf(item) -> key of TYPES       lineOf(item) -> name of a product line or null
//   makeWorks(...)(item) -> { ja, zh, words } or null
// The rules read only the official category, name and scale. When unsure, an item stays in the broad type.

export const TYPES = [
  { key: 'scale', zh: '比例模型', note: '1/7、1/6 等固定比例的完成品公仔' },
  { key: 'chibi', zh: '黏土人・Q 版', note: '黏土人與其他 Q 版造型的小尺寸公仔' },
  { key: 'action', zh: '可動公仔', note: 'figma、S.H.Figuarts 等可以自己擺姿勢的公仔' },
  { key: 'figure', zh: '無比例公仔', note: 'POP UP PARADE 等固定姿勢、沒有標示比例的公仔' },
  { key: 'prize', zh: '景品', note: '日本遊樂場推出的公仔，官方不開放預購' },
  { key: 'kit', zh: '組裝模型', note: '鋼彈、機娘等要自己組裝的角色模型' },
  { key: 'vehicle', zh: '車船飛機模型', note: '汽車、飛機、船艦與軌道車的組裝模型' },
  { key: 'mecha', zh: '機器人・超合金', note: '不用組裝的機器人與合金玩具' },
  { key: 'statue', zh: '雕像', note: '大型的樹脂雕像與胸像' },
  { key: 'trading', zh: '盒玩・轉蛋', note: '隨機款式的小型收藏' },
  { key: 'plush', zh: '絨毛玩偶', note: '布偶與絨毛吊飾' },
  { key: 'doll', zh: '娃娃', note: '可以換裝的娃娃與黏土娃' },
  { key: 'goods', zh: '周邊用品', note: '服飾、文具、立牌與場景配件' },
];
export const typeName = (key) => TYPES.find((t) => t.key === key).zh;

const has = (list) => new Set(list);
// Official category -> type. Categories that mix kinds (MAX FACTORY, フィギュア, no category…) are decided by name.
const BY_CATEGORY = [
  ['chibi', has(['ねんどろいど', 'ねんどろいどシリーズ', 'ねんどろいどらいと', 'ねんどろいどもあ', 'ねんどろいどぷらす', 'HELLO! GOOD SMILE', 'Figuarts mini', 'てくとも', 'デフォルメフィギュア', '4.5ちゃん'])],
  ['doll', has(['ねんどろいどどーる', 'Harmonia bloom', 'ドール', 'Blythe'])],
  ['trading', has(['ねんどろいどさぷらいず', 'トレーディング・カプセルトイ', 'トレーディング・カプセル（グッズ）', 'トレーディングフィギュア'])],
  ['goods', has(['サイクルウェア', 'DVD/BD/CD', 'ファッション雑貨', '魂STAGE', '機動文具', 'PROPLICA', 'Resparkle', 'その他（グッズ）', 'グッズ'])],
  ['action', has(['figma', 'S.H.Figuarts', 'S.H.Figuarts（真骨彫製法）', 'リボルテック', 'S.H.MonsterArts', '装着変身', 'アクションフィギュア', '聖闘士聖衣神話EX', '聖闘士聖衣神話', '聖闘士聖衣大系', 'ABSOLUTE ACT', 'CHANGEARTS'])],
  ['mecha', has(['ROBOT魂', 'METAL ROBOT魂', 'METAL BUILD', '超合金', '超合金魂', 'DX超合金', 'HI-METAL R', 'オリジン・オブ・バルキリー', 'THE合体', 'METAL STRUCTURE 解体匠機', 'ポピニカ', 'GUNDAM UNIVERSE'])],
  ['figure', has(['フィギュアーツZERO', "LUFFY's", 'POP UP PARADE', 'POP UP PARADE L size', 'POP UP PARADE SP', 'ノンスケールフィギュア', 'Figuarts Zero chouette', '日本人形フィギュア', 'ソフビフィギュア', 'SOFVI', 'mofamofy', 'TENITOL', 'フォトフレームフィギュア', 'nazoQ'])],
  ['kit', has(['MODEROID', 'PLAMATEA', 'PLAMAX', 'BRICKROID'])],
  ['prize', has(['プライズ'])],
  ['plush', has(['ぬいぐるみ'])],
  ['vehicle', has(['ミニ四駆', 'ミニカー'])],
];

const PLUSH = /ぬいぐるみ|プラッシュ|もふもふ|ぬい(?!ぐるみ)(?:$|[\s（(・])|寝そべり/;
const TRADING = /ブラインドボックス|トレーディング|全\d+種|\d+個?入|BOX(?:$|】|販売)|ボックスセット|MEGA CAT|きゃらきゃっちゃ|ちょこりん|とびマス|アソート|ガチャ|カプセル|カラころ|お茶友|いるすた|ぴたきゅ/;
const GOODS = /アクリル|ゆらゆらスタンド|キーホルダー|キーキャップ|缶バッジ|マグネット|ステッカー|タオル|クリアファイル|Tシャツ|T-Shirt|ネックレス|きぐるみマスコット|ちょきんばこ|じおらまんしょん|パーカー|マグカップ|ラバーマスコット|らばーますこっと|ハンガースタイルベース|ディスプレイ(?!モデル)|ジオラマ|台座|収納|工具|文具|抱き枕|ピンズ|チャーム|CASE\b|専用ケース|オルゴール|時計|塗料|LEDベース|Q VILLAGE|スポンジ|\d+インチ|フィギュアシット|ナイトライト/;
const CHIBI = /るかっぷ|デフォルメ|ねんどろいど|キューティ|Cuties|アドラブルアーツ|ちびキャラ|ぷちキャラ|Huggy|OSHI WORKS Mini|Mini Memory|ロドス・キッズ/;
const ACTION = /可動|MAFEX|DIGACTION|アクションフィギュア|マスターピース (?!MP)|figma|ファイティングアーマー|アメイジング・ヤマグチ|リボルテック|S\.H\.Figuarts|Infinity Action|ブリングアーツ|BRING ARTS|プレイアーツ|PLAY ARTS|FIGLITE|フィグゼロ|DLX アイアン|VARIABLE ACTION|ヴァリアブルアクション/i;
const MECHA = /DLX|ロボ道|超合金|RIOBOT|アダマスマキナ|トイライズ|合金|ダイキャスト|トランスフォーマー|TRANSFORMERS|テッカイザー|雪風/i;
const KIT = /プラモデル|プラスチックモデル|プラスチックキット|PLASTIC MODEL|プラモ|けもプラ|組立|VAKIT|PLAMATEA|PLAMAX|MODEROID|BRICKROID|1\/144|1\/100(?!.*(?:雪風|完成品))|\bHG\b|\bRG\b|\bMG\b|\bPG\b|30M[MSFP]|FULL MECHANICS|メガミデバイス|アルカナディア|創彩少女庭園|メガロマリア|フレームアームズ|ヘキサギア|M\.S\.G|V\.I\.|HMM|D-スタイル|ZOIDS|ゾイド|リアライズモデル|プリプラ|ARTPLA|ガレージキット|レジンキット/;
const STATUE = /スタチュー|STATUE|胸像|バスト|マスター.?ライン|レガシー(?:アート|ミュージアム)/i;
const VEHICLE = /SWS|Honda|ホンダ|ヤマハ|カワサキ|スズキ|トヨタ|ニッサン|GT-R|戦闘機|飛行艇/;
// Kits of the makers known for real cars, ships and aircraft are vehicles unless the name says character.
const CHARACTER = /マクロス|バルキリー|VF-|SDF|リガード|クァドラン|ヌージャデル|ガンダム|パトレイバー|ボトムズ|雪風|エヴァ|フルメタル|モスピーダ|ドラグナー|メカトロ|ウィーゴ|たまご|ゴジラ|リオレウス|けもプラ|おまねこ|アイベックス|パーツセット|リアルフィギュア|ハニー|コン・バトラー|ビキニ|クリィミー|ターシャ|自販機|ファイアボール|P\.K\.A|V\.F\.G|ACKS/;
const SHOP_KITS = /ガール|ドゥルガー|ルーデンス|戦艦|DHV|EL-PC|FULL EDITION|艦隊旗艦/;

export function typeOf(i) {
  const name = `${i.name}`.normalize('NFKC');
  const cat = (i.category || '').trim();
  const by = Number((i.scale || '').split('/')[1]) || 0; // 7 for 1/7
  const official = BY_CATEGORY.find(([, set]) => set.has(cat))?.[0];
  if (official) {
    if (official === 'plush' && /アクリル|マスコット猫|きぐるみマスコット/.test(name)) return /アクリル/.test(name) ? 'goods' : 'plush';
    if (official === 'action' && cat === 'アクションフィギュア' && MECHA.test(name) && !ACTION.test(name)) return 'mecha';
    if (['デフォルメフィギュア', 'nazoQ'].includes(cat) && TRADING.test(name)) return 'trading';
    return official;
  }
  if (/スケールフィギュア$/.test(cat)) return STATUE.test(name) ? 'statue' : 'scale';
  if (cat === 'スタチュー' || cat === 'ポリストーンスタチュー') return /キューティ/.test(name) ? 'chibi' : /PRISMA WING/i.test(name) ? 'scale' : 'statue';
  if (cat === 'プラスチックモデル' || cat === 'その他（プラモデル）') {
    if (PLUSH.test(name)) return 'plush';
    if (/デカール|工具|スタンド|ケース|インチ|スポンジ/.test(name)) return 'goods';
    return ['aoshima', 'hasegawa', 'tamiya'].includes(i.source) && !CHARACTER.test(name) ? 'vehicle' : 'kit';
  }
  // No usable category: the maker first, then the name, most specific words first.
  if (i.source === 'popmart') return ACTION.test(name) ? 'action' : 'trading';
  if (/Dollymate|ドルフィー/.test(name)) return 'doll';
  if (PLUSH.test(name)) return 'plush';
  if (TRADING.test(name)) return 'trading';
  if (KIT.test(name)) return 'kit';
  if (i.maker === 'Blokees' || (i.maker === 'コトブキヤ' && (by >= 12 || SHOP_KITS.test(name))) || (i.maker === 'ベルファイン' && by)) return 'kit';
  if (ACTION.test(name)) return 'action';
  if (by >= 3 && by <= 8) return 'scale';
  if (GOODS.test(name)) return 'goods';
  if (['JOYTOY', 'ZD Toys'].includes(i.maker)) return 'action';
  if (CHIBI.test(name)) return 'chibi';
  if (MECHA.test(name)) return 'mecha';
  if (STATUE.test(name)) return 'statue';
  if (by >= 12 && VEHICLE.test(name)) return 'vehicle';
  return by >= 2 && by <= 12 ? 'scale' : 'figure';
}

// Product lines collectors know by name. The official category is used where it is one; the makers that file
// everything under "プラスチックモデル" or give no category are read from the product name.
const NOT_LINES = has(['プラスチックモデル', 'その他（プラモデル）', 'スケールフィギュア', '1/7スケールフィギュア', 'ノンスケールフィギュア', 'プライズ', 'ぬいぐるみ', 'スタチュー', 'アクションフィギュア', 'フィギュア',
  'デフォルメフィギュア', 'ハイクオリティフィギュア', 'コレクションアイテム', 'その他 ホビー商品', 'その他フィギュア', 'その他', 'その他（グッズ）', 'グッズ', 'ファッション雑貨', 'サイクルウェア', 'DVD/BD/CD', 'MAX FACTORY', 'ドール', 'ミニカー',
  'トレーディング・カプセルトイ', 'トレーディング・カプセル（グッズ）', 'トレーディングフィギュア', 'ソフビフィギュア', '日本人形フィギュア', 'フォトフレームフィギュア']);
const SAME_LINE = { 'ねんどろいどシリーズ': 'ねんどろいど', 'S.H.Figuarts（真骨彫製法）': 'S.H.Figuarts', 'POP UP PARADE L size': 'POP UP PARADE', 'POP UP PARADE SP': 'POP UP PARADE' };
const LINES = [
  ['figma', /\bfigma\b/i], ['PLAMATEA', /PLAMATEA/], ['PLAMAX', /PLAMAX/], ['MODEROID', /MODEROID/], ['POP UP PARADE', /POP UP PARADE/], ['THE合体', /THE合体/], ['ねんどろいどどーる', /ねんどろいどどーる/], ['ねんどろいど', /ねんどろいど/],
  ['フィグゼロ', /フィグゼロ/], ['DLX', /\bM?DLX\b/], ['ロボ道', /ロボ道/], ['Huggy Good Smile', /Huggy/], ['CHILLfigg', /CHILLfigg/], ['Harmonia bloom', /Harmonia bloom/],
  ['HG', /\bHG(?:UC|CE|BF|AC|AW|FC)?\b/], ['RG', /\bRG\b/], ['MG', /\bMG(?:SD|EX)?\b/], ['PG', /\bPG\b/], ['30 MINUTES', /\b30M[MSFP]\b|30 MINUTES/],
  ['るかっぷ', /るかっぷ/], ['MEGA CAT PROJECT', /MEGA CAT/], ['ちょこりんコレクション', /ちょこりん/], ['G.E.M.シリーズ', /G\.E\.M\./], ['Portrait.Of.Pirates', /Portrait\.Of\.Pirates|P\.O\.P\b/], ['VAKIT', /\bVAKIT\b/],
  ['メガミデバイス', /メガミデバイス/], ['アルカナディア', /アルカナディア/], ['創彩少女庭園', /創彩少女庭園/], ['無限邂逅メガロマリア', /メガロマリア/], ['フレームアームズ・ガール', /フレームアームズ・ガール/], ['ヘキサギア', /ヘキサギア/], ['V.I.シリーズ', /V\.I\.シリーズ/], ['HMM', /\bHMM\b/], ['OSHI WORKS', /OSHI WORKS/],
  ['MAFEX', /\bMAFEX\b/], ['UDF', /\bUDF\b/], ['BE@RBRICK', /BE@RBRICK/], ['超像可動', /超像可動/], ['Re▼Dress', /Re▼Dress/], ['DIGACTION', /DIGACTION/], ['プリプラ', /プリプラ/],
  ['トランスフォーマー', /トランスフォーマー/], ['リアライズモデル', /リアライズモデル/], ['ZOIDS', /\bZOIDS\b/], ['トイライズ', /トイライズ/], ['アダマスマキナ', /アダマスマキナ/], ['RIOBOT', /RIOBOT/],
  ['PRISMA WING', /PRISMA WING/], ['コンセプトマスターライン', /コンセプトマスターライン/], ['ライフスケールマスターライン', /ライフスケールマスターライン/], ['アルティメットプレミアムマスターライン', /アルティメットプレミアムマスター/],
  ['LIMEPIE', /LIMEPIE/], ['Gift+', /Gift\+/], ['カプコンフィギュアビルダー', /カプコンフィギュアビルダー/], ['ブライトアーツギャラリー', /ブライトアーツギャラリー/], ['プラフィア', /プラフィア/], ['けもプラ', /けもプラ|^おまねこ|^アイベックス|^ボディパーツセット|^悪魔パーツセット/],
  ['12リアルフィギュア コレクション', /12リアルフィギュア/], ['ホットトイズ マスターピース', /(?:ムービー|テレビ)・マスターピース/], ['ARTPLA', /\bARTPLA\b/],
];
export function lineOf(i) {
  const cat = (i.category || '').trim();
  if (cat && !NOT_LINES.has(cat)) return SAME_LINE[cat] || cat;
  const name = `${i.name}`.normalize('NFKC');
  // An accessory or a prize that only mentions a line in its name is not part of it.
  if (i.source === 'banpresto' || /^\[BD\]|デカール/.test(name)) return null;
  return LINES.find(([, re]) => re.test(name))?.[0] || null;
}

// ---- works ----
const plain = (s) => `${s}`.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const wordRe = (t) => new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');
const cleanWork = (s) => s.replace(/^(?:TVアニメ|TV アニメ|アニメ|劇場版|劇場アニメ|映画)(?=[「『\s])/, '').trim().replace(/^[「『]([^」』]+)[」』]$/, '$1');

// data: data/works.json. known: official series name -> Chinese name (data/aliases.json). items: everything on
// the site, whose official series names help to recognise the work in the names of products without one.
export function makeWorks(data, known, items) {
  const texts = [];
  for (const w of data.works) {
    const work = { ja: w.ja, zh: w.zh || null, words: w.words || '' };
    for (const [list, nameOnly] of [[w.match, false], [w.names || [], true]]) for (const m of list) {
      const whole = m.startsWith('='); const t = plain(whole ? m.slice(1) : m);
      texts.push({ t, re: whole ? wordRe(t) : null, nameOnly, work });
    }
  }
  texts.sort((a, b) => b.t.length - a.t.length);
  const not = new Set(data.notWorks.map(plain));
  const find = (s, inName) => texts.find((x) => (inName || !x.nameOnly) && (x.re ? x.re.test(s) : s.includes(x.t)))?.work || null;
  const own = new Map(); // official series without a line in works.json
  const bySeries = (raw) => {
    const key = plain(raw);
    if (!key || not.has(key)) return null;
    const hit = find(key, false);
    if (hit) return hit;
    const ja = cleanWork(raw.trim()); const k = plain(ja).replace(/[\s・･:：!！?？~〜～\-‐–―「」『』"“”'.。]/g, '');
    if (!own.has(k)) own.set(k, { ja, zh: known[raw] || known[ja] || null, words: '' });
    return own.get(k);
  };
  const fallback = [...new Set([...Object.keys(known), ...items.map((i) => i.series).filter(Boolean)])]
    .map((s) => [plain(cleanWork(s)), s]).filter(([t]) => t.length >= 4 && !not.has(t)).sort((a, b) => b[0].length - a[0].length);
  const memo = new Map();
  return (i) => {
    const key = `${i.series || ''}\n${i.name}`;
    if (memo.has(key)) return memo.get(key);
    let r = i.series ? bySeries(i.series) : null;
    if (!r) { const name = plain(i.name); r = find(name, true) || null; if (!r) { const f = fallback.find(([t]) => name.includes(t)); r = f ? bySeries(f[1]) : null; } }
    memo.set(key, r);
    return r;
  };
}
