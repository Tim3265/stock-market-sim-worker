// 市場快訊：市場每推進 20 輪（有人在玩時約 5 分鐘）發布一則利多或利空，真的會影響股價。
//   合理價（造市商報價往這裡靠）照 impact 調整；股價當下先跳一半，其餘由造市商慢慢帶過去。
//   一定守在當天漲跌停（參考價 ±10%）內。每則消息存進 market_events 表，網頁顯示最新幾則。
// 利多、利空各半，市場不會只漲不跌。

export const NEWS_EVERY = 20;

export const CATALYSTS = [
  { symbol: '2330', type: 'BULL', title: '晶圓急單：中東超算中心追加百億訂單，外資連續買超', impact: 0.05 },
  { symbol: '2330', type: 'BEAR', title: '南科廠區電網跳脫，部分產線緊急停機檢修', impact: -0.04 },
  { symbol: '2317', type: 'BULL', title: '機器人代工量產提前，法人上修全年獲利', impact: 0.06 },
  { symbol: '2317', type: 'BEAR', title: '大客戶砍單傳聞延燒，下季營收恐衰退', impact: -0.05 },
  { symbol: '2454', type: 'BULL', title: '北美基金秘密建倉，新一代 AI 晶片拿下大單', impact: 0.05 },
  { symbol: '2454', type: 'BEAR', title: '新晶片良率不如預期，出貨可能延後一季', impact: -0.05 },
  { symbol: '3711', type: 'BULL', title: '董事會通過加碼配發現金股利，高殖利率吸金', impact: 0.04 },
  { symbol: '3711', type: 'BEAR', title: '封測報價鬆動，毛利率恐下滑', impact: -0.04 },
  { symbol: 'YZU', type: 'BULL', title: '室溫超導材料獲國際認證，資金湧入', impact: 0.08 },
  { symbol: 'YZU', type: 'BEAR', title: '超導論文遭質疑數據有誤，短線獲利了結', impact: -0.08 },
  { symbol: 'YOUJIAN', type: 'BULL', title: '社群爆紅，散戶大軍湧入搶買', impact: 0.08 },
  { symbol: 'YOUJIAN', type: 'BEAR', title: '網紅出貨被抓包，散戶恐慌拋售', impact: -0.08 },
];

// 這一輪要不要發布快訊、發布哪一則（由輪數決定，同一輪不管誰觸發都一樣）。
export function newsFor(tickCount) {
  const tick = Number(tickCount || 0);
  if (tick <= 0 || tick % NEWS_EVERY !== 0) return null;
  const n = tick / NEWS_EVERY;
  // 打散順序：利多、利空、各檔股票輪流出現
  return CATALYSTS[(n * 7) % CATALYSTS.length];
}

// 最新幾則快訊（給網頁與 /api/events）。0019 之前沒有這張表時回傳空陣列。
export async function recentNews(db, limit = 3) {
  try {
    return (await db.prepare('SELECT e.id, e.symbol, s.nickname, s.name, e.kind AS type, e.title, e.impact, e.created_at FROM market_events e JOIN stocks s ON s.symbol = e.symbol ORDER BY e.id DESC LIMIT ?').bind(limit).all()).results;
  } catch (err) {
    if (String(err).includes('market_events')) return [];
    throw err;
  }
}
