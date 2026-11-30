// 資產結算。
// computeSummary 是純函式，可以單獨測試；
// snapshot 負責讀資料庫，再把結果交給純函式。

import * as queries from "../db/queries.js";
import { round2 } from "./market.js";

export function computeSummary({ cash, initialCash, holdings = [], shorts = [] }) {
  const marketValue = round2(
    holdings.reduce((sum, h) => {
      const value =
        h.market_value ?? Number(h.shares) * Number(h.price);
      return sum + Number(value);
    }, 0)
  );

  // 空單市值：現在買回來還要花多少錢（負債）。
  const shortValue = round2(shorts.reduce((sum, s) => sum + Number(s.shares) * Number(s.price), 0));
  const cashValue = round2(cash);
  const totalAssets = round2(cashValue + marketValue - shortValue);
  const initial = Number(initialCash);
  const profit = round2(totalAssets - initial);
  const profitPct = initial > 0 ? round2((profit / initial) * 100) : 0;

  return {
    cash: cashValue,
    marketValue,
    shortValue,
    totalAssets,
    profit,
    profitPct,
  };
}

export async function snapshot(db, accountId) {
  const account = await queries.findAccount(db, accountId);
  if (!account) {
    return { ok: false, code: "NOT_FOUND", message: "找不到帳戶" };
  }

  const holdings = await queries.listHoldings(db, accountId);
  // 舊版 schema（測試用 v1）沒有 frozen_cash 欄位時視為 0。
  let frozenCash = 0;
  try {
    const accRow = await db.prepare('SELECT frozen_cash FROM accounts WHERE id=?').bind(accountId).first();
    frozenCash = Number(accRow?.frozen_cash ?? 0);
  } catch { /* v1 schema 無 frozen_cash 欄位 */ }
  account.frozenCash = frozenCash;
  // 持股成本（0016 之後才有 cost 欄位）：算出均價與未實現損益。
  try {
    const rows = (await db.prepare('SELECT symbol,cost FROM holdings WHERE account_id=?').bind(accountId).all()).results;
    const costBySymbol = Object.fromEntries(rows.map(r => [r.symbol, Number(r.cost)]));
    for (const h of holdings) {
      const cost = costBySymbol[h.symbol];
      if (!(cost > 0) || !(Number(h.shares) > 0)) continue;
      h.cost = round2(cost);
      h.avg_cost = round2(cost / Number(h.shares));
      h.unrealized = round2(Number(h.market_value) - cost);
      h.unrealized_pct = round2((Number(h.market_value) - cost) / cost * 100);
    }
  } catch { /* v1 schema 無 cost 欄位 */ }
  account.availableCash = Math.round((Number(account.cash) - frozenCash) * 100) / 100;
  let shorts = [];
  try {
    shorts = (await db.prepare('SELECT sp.symbol, s.name, s.nickname, sp.shares, s.price, sp.proceeds, sp.collateral FROM short_positions sp JOIN stocks s ON s.symbol = sp.symbol WHERE sp.account_id = ? ORDER BY sp.symbol').bind(accountId).all()).results;
  } catch { /* 0018 之前沒有放空 */ }
  for (const s of shorts) {
    const liability = Number(s.shares) * Number(s.price);
    s.market_value = round2(liability);
    s.avg_price = round2(Number(s.proceeds) / Number(s.shares));
    s.unrealized = round2(Number(s.proceeds) - liability);
    s.unrealized_pct = Number(s.proceeds) > 0 ? round2((Number(s.proceeds) - liability) / Number(s.proceeds) * 100) : 0;
    s.maintenance = liability > 0 ? round2(Number(s.collateral) / liability * 100) : null;
  }
  const summary = computeSummary({
    cash: account.cash,
    initialCash: account.initial_cash,
    holdings,
    shorts,
  });

  return { ok: true, account, holdings, shorts, summary };
}
