// 博物館大盜：共用資料（伺服器與網頁都會讀這份）
// 換展品、調角色數值只要改這個檔案。

export const VERSION = 'v1.5';

export const CONFIG = {
  tickRate: 20,          // 伺服器每秒計算次數
  sendRate: 10,          // 每秒送給每位玩家的畫面更新次數
  roundSeconds: 240,     // 一局 4 分鐘
  roundsPerMatch: 3,     // 一場 3 局
  pickSeconds: 20,       // 選角時間
  resultSeconds: 12,     // 每局結果停留時間
  winRatio: 0.6,         // 大盜偷走全館 60% 價值就贏
  thiefSpeed: 3.2,       // 格／秒
  guardSpeed: 3.4,
  slowWalkRatio: 0.55,   // 搖桿推不到一半算慢走，移動感應器偵測不到
  heavySlow: 0.7,        // 搬鎮館之寶時速度變 70%
  radius: 0.36,
  catchDist: 0.85,
  interactDist: 1.4,
  visionLit: 7.5,
  visionDark: 3.2,
  flashlightRange: 7,
  flashlightHalfAngle: 0.55,
  revealSeconds: 3,      // 感應器觸發後現形秒數
  cameraRevealSeconds: 4,
  maxPlayers: 6,
  minPlayers: 2,
};

// 依人數分配 [大盜, 守衛]
export const TEAM_SPLIT = { 2: [1, 1], 3: [2, 1], 4: [3, 1], 5: [3, 2], 6: [4, 2] };

export const THIEF_CHARS = [
  { id: 'shadow', name: '影子', color: 0x6b5bd6, passive: '移動感應器偵測不到你', skill: '隱身 3 秒', cd: 25 },
  { id: 'locksmith', name: '鎖匠', color: 0xd99a2b, passive: '撬鎖只要 1 秒', skill: '讓最近的門卡住 20 秒，打不開也鎖不上', cd: 30 },
  { id: 'hacker', name: '駭客', color: 0x2bb5a0, passive: '看得到附近的隱藏感應裝置', skill: '讓附近一台監視器或感應器失效 10 秒', cd: 25 },
  { id: 'mover', name: '搬運工', color: 0xc8553d, passive: '搬鎮館之寶不會變慢', skill: '衝刺 2 秒', cd: 15 },
  { id: 'magician', name: '魔術師', color: 0xb94fa8, passive: '開局一定拿到分身', skill: '和自己的分身交換位置', cd: 20 },
];

export const GUARD_CHARS = [
  { id: 'captain', name: '巡邏隊長', color: 0x2f6fd6, passive: '移動速度快 15%', skill: '衝刺抓捕 1.5 秒', cd: 15 },
  { id: 'watcher', name: '監控員', color: 0x3d9be0, passive: '監控時可同時看 2 台監視器', skill: '接下來 10 秒，監視器標記延長為 8 秒', cd: 30 },
  { id: 'dogman', name: '警犬訓練師', color: 0x4a6fa5, passive: '帶一隻警犬，自動追最近的大盜', skill: '警犬吠叫，附近大盜現形 3 秒', cd: 25 },
  { id: 'tech', name: '技術員', color: 0x5a7d9a, passive: '門禁冷卻減半', skill: '在腳下放一個移動感應器（最多 2 個）', cd: 20 },
];

export const ITEMS = {
  decoy: { name: '分身', seconds: 6, desc: '放出假大盜往前走' },
  smoke: { name: '煙霧', seconds: 6, desc: '擋住視線與監視器' },
  disguise: { name: '變裝', seconds: 8, desc: '守衛看你像守衛' },
};

export const GUARD_TOOLS = {
  lockSeconds: 10, maxLocks: 2, lockCooldown: 15,
  lightSeconds: 5, lightCooldown: 20,
  blackoutSeconds: 20,
};

// 快速訊號（不開放打字）
export const SIGNALS = ['這邊！', '小心', '我拿到了', '救我', '守衛來了', '撤退'];

// 展品：資料已對照公開資料查證（2026-12-21）
export const ARTIFACTS = [
  {
    id: 'cabbage', name: '翠玉白菜', museum: '國立故宮博物院（臺北）', shape: 'cabbage',
    intro: '清代的翡翠雕刻，長 18.7 公分。工匠利用一塊半白半綠的翡翠，白的雕成菜梗、綠的雕成菜葉，葉子上還藏了一隻螽斯和一隻蝗蟲。它原本擺在紫禁城永和宮，是光緒皇帝的妃子瑾妃的住處。',
  },
  {
    id: 'meatstone', name: '肉形石', museum: '國立故宮博物院（臺北）', shape: 'meat',
    intro: '清代的碧石作品，高只有 5.73 公分。石頭本身有一層一層的天然紋路，看起來就像一塊肥瘦分明的東坡肉。',
  },
  {
    id: 'maogong', name: '毛公鼎', museum: '國立故宮博物院（臺北）', shape: 'ding',
    intro: '西周晚期的青銅鼎，大約在西元前 805 年鑄造，重 34.7 公斤。鼎的內壁刻了 32 行、約 500 個字，是目前已知銘文最長的青銅器之一。1843 年在陝西岐山出土。',
  },
  {
    id: 'jue', name: '人獸形玉玦', museum: '國立臺灣史前文化博物館（臺東）', shape: 'jue',
    intro: '1984 年在臺東卑南遺址出土，距今大約 2,300 到 2,800 年。只有 6.9 公分長，上面是兩個雙手叉腰的人，頭上頂著一隻動物。2012 年被指定為國寶。',
  },
  {
    id: 'monalisa', name: '蒙娜麗莎', museum: '羅浮宮（巴黎）', shape: 'painting',
    intro: '達文西的畫作。1911 年 8 月，曾在羅浮宮打工的文森佐・佩魯賈躲在儲藏室過夜，隔天早上穿上工作服把畫拿走。畫失蹤了兩年多，直到 1913 年 12 月他在佛羅倫斯想把畫賣掉才被抓。',
  },
  {
    id: 'rosetta', name: '羅塞塔石碑', museum: '大英博物館（倫敦）', shape: 'stele',
    intro: '西元前 196 年刻成，同一段公告用古埃及象形文字、世俗體和古希臘文刻了三次。1799 年被法國軍官在埃及發現。因為看得懂希臘文，商博良在 1822 年靠它解開了象形文字。',
  },
  {
    id: 'tut', name: '圖坦卡門黃金面具', museum: '大埃及博物館（開羅）', shape: 'mask',
    intro: '大約西元前 1323 年製作，高 54 公分、重 10.23 公斤，用兩層金片打造，再鑲上青金石等寶石。1925 年由霍華德・卡特的團隊在圖坦卡門的墓中發現。',
  },
  {
    id: 'sue', name: '暴龍「蘇」的化石', museum: '菲爾德自然史博物館（芝加哥）', shape: 'fossil',
    intro: '1990 年由化石獵人蘇・亨德里克森在美國南達科他州發現，所以取名「蘇」。距今約 6,700 萬年，暴龍全身大約 380 塊骨頭，蘇保留了 250 塊，大約 90% 完整。',
  },
  {
    id: 'hope', name: '希望鑽石', museum: '史密森尼國家自然史博物館（華盛頓）', shape: 'gem',
    intro: '重 45.52 克拉的深藍色鑽石。1958 年珠寶商哈利・溫斯頓把它捐給博物館，竟然是用掛號郵件寄過去的，郵資和保險費一共 145.29 美元。',
  },
  {
    id: 'warrior', name: '兵馬俑', museum: '秦始皇帝陵博物院（西安）', shape: 'warrior',
    intro: '1974 年 3 月，西安附近的農民挖井時意外挖到。這是秦始皇的陪葬，目前已挖出大約 8,000 尊。頭部只用了 8 種模具，再用手工捏出不同五官，所以幾乎每一尊的臉都不一樣。',
  },
];

export const ROOM_NAMES = ['東方珍寶廳', '古文明廳', '恐龍化石廳', '名畫廳', '寶石廳', '青銅器廳', '雕塑廳', '特展廳', '玉器廳', '文字的故事廳', '大廳', '史前廳'];

export const EXIT_NAMES = { N: '窗戶', E: '通風口', S: '卸貨門', W: '屋頂梯' };
