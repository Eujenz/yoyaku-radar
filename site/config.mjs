// Everything a human owner may want to change lives here or in the matching env var.
const env = process.env;
const url = (env.SITE_URL || 'https://yoyaku.fans').replace(/\/+$/, '');

export const SITE = {
  name: env.SITE_NAME || 'Yoyaku',
  nameEn: env.SITE_NAME_EN || 'Yoyaku',
  tagline: '公仔・周邊預購截止日與再販提醒',
  url,
  base: new URL(url).pathname.replace(/\/+$/, ''), // '' or '/yoyaku-radar'
  contactEmail: env.CONTACT_EMAIL || 'hello@yoyaku.fans', // Cloudflare Email Routing, receive-only
  threadsUrl: env.THREADS_URL || null,
  // Newsletter: set once a provider is chosen; until then the subscribe page offers RSS + calendar only.
  newsletterFormAction: env.NEWSLETTER_FORM_ACTION || null,
  googleSiteVerification: env.GOOGLE_SITE_VERIFICATION || null,
  // Cloudflare Web Analytics site token (public: it is printed in every page). Unset = no analytics script.
  cfAnalyticsToken: env.CF_ANALYTICS_TOKEN || null,
  indexNowKey: env.INDEXNOW_KEY || null,
  // Set to true once any link below earns a commission; the site then shows a disclosure line.
  affiliateActive: env.AFFILIATE_ACTIVE === '1',
};

// Every value of item.source needs an entry here. `gives` says what the maker publishes:
//   deadline = a closing date for each product; open = "accepting orders" without a closing date;
//   release = only the release month (stage: 'announced', listed under /upcoming/).
export const SOURCES = {
  gsc: { name: 'Good Smile Company 官方網站', short: 'Good Smile Company', zh: '好微笑', url: 'https://www.goodsmile.com/ja', gives: 'deadline', brands: 'Max Factory、FREEing、Phat!、Orange Rouge 等，以及它代理的其他品牌' },
  tamashii: { name: '魂ウェブ（BANDAI SPIRITS）官方網站', short: 'TAMASHII NATIONS', zh: '萬代收藏玩具', url: 'https://tamashiiweb.com/schedule/', gives: 'deadline', brands: 'S.H.Figuarts、METAL BUILD、ROBOT魂、超合金、Figuarts ZERO' },
  pbandai: { name: 'Premium Bandai 官方網站', short: 'Premium Bandai', zh: '萬代官方商城（限定鋼彈模型）', url: 'https://p-bandai.jp/hobby/', gives: 'open', brands: '限定鋼彈模型（PG、MG、RG、HG）' },
  bandaihobby: { name: 'BANDAI HOBBY SITE 官方網站', short: 'BANDAI HOBBY', zh: '萬代模型', url: 'https://bandai-hobby.net/schedule/', gives: 'release', brands: '一般販售的鋼彈模型、Figure-rise' },
  banpresto: { name: 'バンプレストナビ官方網站', short: 'BANPRESTO', zh: '萬代景品公仔', url: 'https://bsp-prize.jp/schedule/', gives: 'release', brands: '遊樂場景品公仔' },
  fnex: { name: 'FURYU HOBBY MALL 官方網站', short: 'FuRyu', zh: '', url: 'https://furyu-hm.com/', gives: 'deadline', brands: 'F:NEX、TENITOL、4.5ちゃん' },
  taito: { name: 'TAITO GEAR&GOODS 官方網站', short: 'TAITO', zh: '', url: 'https://taito-goods.jp/', gives: 'deadline', brands: 'Spiritale' },
  sfire: { name: 'S-FIRE（SEGA）官方網站', short: 'SEGA S-FIRE', zh: '世嘉', url: 'https://s-fire.net/', gives: 'deadline', brands: 'S-FIRE' },
  ssf: { name: 'SHIBUYA SCRAMBLE FIGURE 官方網站', short: 'SHIBUYA SCRAMBLE FIGURE', zh: '', url: 'https://ec.shibuya-scramble-figure.com/', gives: 'deadline', brands: 'eStream' },
  union: { name: 'Union Creative 官方網站', short: 'Union Creative', zh: '', url: 'https://union-creative.jp/', gives: 'deadline', brands: 'Union Creative，以及它代理的 INART、HIYA TOYS（中國）' },
  prime1: { name: 'Prime 1 Studio 官方網站', short: 'Prime 1 Studio', zh: '', url: 'https://www.prime1studio.co.jp/', gives: 'open', brands: '大型雕像、PRISMA WING' },
  sentinel: { name: '千値練（Sentinel）官方網站', short: 'Sentinel', zh: '千值練', url: 'https://sen-ti-nel.co.jp/item_status/onsale/', gives: 'open', brands: 'RIOBOT、FIGHTING ARMOR' },
  mh: { name: 'MegaHouse（メガホビ）官方網站', short: 'MegaHouse', zh: '', url: 'https://www.megahobby.jp/products/order_calender/', gives: 'release', brands: 'P.O.P、G.E.M.、Lookup' },
  alter: { name: 'ALTER 官方網站', short: 'ALTER', zh: '', url: 'https://alter-web.jp/products/', gives: 'release', brands: 'ALTER' },
  tokyofigure: { name: '東京フィギュア官方網站', short: '東京フィギュア', zh: '東京 Figure', url: 'https://tokyofigure.jp/', gives: 'deadline', brands: '東京フィギュア，以及它的商店代售的其他品牌' },
  bushiroad: { name: 'Bushiroad Creative 官方網站', short: 'Bushiroad Creative', zh: '武士道', url: 'https://bushiroad-creative.com/products/', gives: 'release', brands: 'PalVerse、てくとも、角色周邊' },
  volks: { name: 'ボークス（VOLKS）官方網站', short: 'VOLKS', zh: '', url: 'https://hobby.ec.volks.co.jp/category/H_PREORDER.html', gives: 'deadline', brands: '造形村 SWS、キャラグミン、プチラマ、模型與公仔（Dollfie 商店目前只有現貨）' },
  tamiya: { name: '田宮（TAMIYA）官方網站', short: 'TAMIYA', zh: '田宮', url: 'https://www.tamiya.com/japan/newitems/list.html', gives: 'release', brands: '比例模型、迷你四驅車（不含遙控車與工具）' },
  hasegawa: { name: '長谷川（Hasegawa）官方網站', short: 'Hasegawa', zh: '長谷川', url: 'http://www.hasegawa-model.co.jp/', gives: 'release', brands: '飛機、汽車、角色模型' },
  quesq: { name: 'quesQ 官方網站', short: 'quesQ', zh: '', url: 'https://www.quesq.net/products/', gives: 'release', brands: 'quesQ' },
  kaiyodo: { name: '海洋堂官方網站', short: '海洋堂', zh: '', url: 'https://kaiyodo.co.jp/items/', gives: 'release', brands: 'Revoltech、ARTPLA' },
  aoshima: { name: '青島文化教材社官方網站', short: 'AOSHIMA', zh: '青島社', url: 'https://www.aoshima-bk.co.jp/product/', gives: 'release', brands: 'V.F.G.、ACKS、汽車與機車模型' },
  myethos: { name: 'Myethos 日本官方商店', short: 'Myethos', zh: '', region: 'cn', url: 'https://myethos.jp/', gives: 'deadline', brands: 'Myethos、Gift+' },
  popmart: { name: 'POP MART 日本官方網站', short: 'POP MART', zh: '泡泡瑪特', region: 'cn', url: 'https://www.popmart.com/jp', gives: 'open', brands: '首頁與主要系列頁標示預購與即將推出的商品' },
  sootang: { name: 'SOOTANG HOBBY（日本模型店，非官方）', short: 'SOOTANG HOBBY', zh: '日本模型店', shop: true, url: 'https://www.sootang.jp/', gives: 'open', brands: '' },
};

// Makers with no readable site of their own, listed through SOOTANG HOBBY (owner's exception, 2026-12-24).
// handle: its maker page there; vendor: used when it has none. region 'cn' only when we are sure (mainland China or Hong Kong).
export const SHOP_MAKERS = [
  { handle: 'snail-shell', name: '蝸之殼 Snail Shell', region: 'cn' },
  { handle: 'apex', name: 'APEX', zh: 'APEX-TOYS', region: 'cn' },
  { handle: 'anigame', name: 'AniGame', region: 'cn' },
  { handle: 'hobby-sakura', name: 'Hobby sakura', region: 'cn' },
  { handle: 'reverse-studio', name: 'Reverse Studio', region: 'cn' },
  { handle: 'ribose', name: 'RIBOSE', zh: '核糖文化', region: 'cn' },
  { handle: 'animester', name: 'AniMester', zh: '大漫匠', region: 'cn' },
  { handle: 'nuclear-gold-reconstruction', name: 'Nuclear Gold Reconstruction', zh: 'AniMester 旗下', region: 'cn' },
  { handle: 'bearpanda', name: 'Bearpanda', region: 'cn' },
  { handle: 'magi-arts', name: 'MAGI ARTS', region: 'cn' },
  { handle: 'mihoyo', name: 'miHoYo', zh: '米哈遊', region: 'cn' },
  { handle: 'infinity-studio', name: 'Infinity Studio', zh: '開天工作室', region: 'cn' },
  { handle: 'joytoy', name: 'JOYTOY', zh: '暗源', region: 'cn' },
  { handle: '52toys', name: '52TOYS', region: 'cn' },
  { vendor: 'Blokees', name: 'Blokees', zh: '布魯可', region: 'cn' },
  { vendor: 'ZD Toys', name: 'ZD Toys', zh: '中動玩具', region: 'cn' },
  { handle: 'hot-toys', name: 'ホットトイズ（Hot Toys）', region: 'cn' },
  { handle: 'threezero', name: 'スリー・ゼロ（threezero）', region: 'cn' },
  { handle: 'soap-studio', name: 'SOAP STUDIO', region: 'cn' },
  { handle: 'kotobukiya', name: 'コトブキヤ', zh: '壽屋' },
  { handle: 'medicom-toy', name: 'メディコム・トイ', zh: 'MEDICOM TOY' },
  { handle: 'medicos', name: 'メディコス・エンタテインメント', zh: 'Medicos' },
  { handle: 'bellfine', name: 'ベルファイン', zh: 'BellFine' },
  { handle: 'hobbyjapan', name: 'ホビージャパン', zh: 'Hobby Japan、AMAKUNI' },
  { handle: 'takaratomy', name: 'タカラトミー', zh: 'Takara Tomy' },
  { handle: 'square-enix', name: 'スクウェア・エニックス', zh: 'Square Enix' },
  { handle: 'capcom', name: 'カプコン', zh: 'CAPCOM' },
  { handle: 'x-plus', name: 'エクスプラス', zh: 'X-PLUS' },
  { handle: 'wave', name: 'WAVE' },
  { handle: 'plum', name: 'プラム', zh: 'PLUM' },
  { handle: 'proof', name: 'PROOF' },
  { handle: 'dig', name: 'ディーアイジー', zh: 'DIG' },
  { handle: 'azone', name: 'アゾン', zh: 'AZONE，官網目前停止服務' },
  { handle: 'fujimi', name: 'フジミ模型', zh: '富士美' },
  { handle: 'finemolds', name: 'ファインモールド', zh: 'FineMolds' },
  { handle: '1000toys', name: '1000TOYS' },
  { handle: 'flame-toys', name: 'Flame Toys' },
];

// Makers people will look for but this site cannot list, with the plain reason. Shown on /makers/.
export const NOT_COVERED = [
  { name: 'ANIPLEX+', why: '官網聲明不允許程式讀取預購頁面。由 Good Smile Company 代售的 Aniplex 商品仍會列出' },
  { name: '只在微博、淘寶、B 站預售的大陸商品', why: '沒有可以讀取的公開網站。同一商品若有日本店家受理預購，會列在上面' },
];

// "Where to buy" links shown on every item page, after the official shop.
// To monetise one, wrap its URL in the affiliate network's tracking link here and set AFFILIATE_ACTIVE=1.
export const PARTNERS = [
  {
    name: '蝦皮購物',
    note: '搜尋台灣賣家與代購',
    url: (item) => `https://shopee.tw/search?keyword=${encodeURIComponent(item.searchName)}`,
  },
];
