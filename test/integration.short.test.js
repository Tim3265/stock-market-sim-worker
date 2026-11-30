// 盤子大小（幾個人能買到漲停）與放空（融券）。
import { beforeEach, describe, expect, it } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { maybeTick } from '../src/domain/marketMaker.js';
import { marginCalls, placeMarketOrder } from '../src/domain/orders.js';
import { marketInitialCash } from '../src/domain/auth.js';

const base = 'https://example.com';
beforeEach(async () => { for (const m of env.ORDERBOOK_MIGRATIONS) await env.DB.batch(m.queries.map(sql => env.DB.prepare(sql))); });

const q = (sql, ...a) => env.DB.prepare(sql).bind(...a);
const one = (sql, ...a) => q(sql, ...a).first();
async function quote() { await maybeTick(env.DB, Date.now(), 0); }
async function player(id, cash) { await q('INSERT INTO accounts(id,name,initial_cash,cash) VALUES(?,?,?,?)', id, 'p' + id, cash, cash).run(); }
let n = 0;
const order = (input) => placeMarketOrder(env.DB, { type: 'MARKET', request_id: 'short-test-' + String(++n).padStart(8, '0'), ...input });

describe('盤子大小：從平盤買到漲停要幾個人的錢', () => {
  it('每檔的賣單一路掛到漲停，總金額約等於 push_players 位玩家的起始資金', async () => {
    await quote();
    const P = await marketInitialCash(env.DB);
    const stocks = (await q("SELECT symbol, price, ref_price, push_players FROM stocks WHERE symbol IN ('2330','2317','2454','3711','YZU','YOUJIAN')").all()).results;
    const need = {};
    for (const s of stocks) {
      const high = Math.floor(Math.round(s.ref_price * 100) * 1.1) / 100;
      const asks = (await q("SELECT price, shares - filled_shares AS qty FROM orders WHERE account_id=1000000 AND symbol=? AND side='SELL' AND status IN ('OPEN','PARTIAL')", s.symbol).all()).results;
      const maxAsk = Math.max(...asks.map(a => a.price));
      expect(maxAsk).toBeLessThanOrEqual(high);
      expect(maxAsk).toBeGreaterThan(high * 0.95);
      need[s.symbol] = asks.reduce((sum, a) => sum + a.price * a.qty, 0) / P;
      expect(need[s.symbol]).toBeGreaterThan(s.push_players * 0.9);
      expect(need[s.symbol]).toBeLessThan(s.push_players * 1.2);
    }
    console.log('PUSH-PLAYERS', JSON.stringify(Object.fromEntries(Object.entries(need).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
    expect(need.YOUJIAN).toBeLessThan(need['2330']);
  });

  it('右鍵：一個人買不到漲停，兩個人可以', async () => {
    await quote();
    const P = await marketInitialCash(env.DB);
    const asks = (await q("SELECT price, shares - filled_shares AS qty FROM orders WHERE account_id=1000000 AND symbol='YOUJIAN' AND side='SELL' AND status IN ('OPEN','PARTIAL') ORDER BY price").all()).results;
    const top = asks[asks.length - 1].price;
    // 每個人把全部起始資金拿去買（留 0.1% 給手續費）
    const spend = async (id) => {
      await player(id, P);
      const book = (await q("SELECT price, shares - filled_shares AS qty FROM orders WHERE account_id=1000000 AND symbol='YOUJIAN' AND side='SELL' AND status IN ('OPEN','PARTIAL') AND shares > filled_shares ORDER BY price").all()).results;
      let budget = P * 0.999, shares = 0;
      for (const a of book) { const k = Math.min(a.qty, Math.floor(budget / a.price)); shares += k; budget -= k * a.price; if (k < a.qty) break; }
      const r = await order({ account_id: id, symbol: 'YOUJIAN', side: 'BUY', shares });
      expect(r.ok).toBe(true);
      return Number((await one("SELECT price FROM stocks WHERE symbol='YOUJIAN'")).price);
    };
    const afterOne = await spend(501);
    expect(afterOne).toBeLessThan(top * 0.97);
    const afterTwo = await spend(502);
    expect(afterTwo).toBeGreaterThan(top * 0.985);
  });
});

describe('放空與回補', () => {
  it('放空：借股票賣出、凍結保證金和賣出所得；回補後全部結清', async () => {
    await quote();
    await player(601, 100000);
    const r = await order({ account_id: 601, symbol: 'YZU', side: 'SELL', shares: 100, intent: 'SHORT' });
    expect(r).toMatchObject({ ok: true, status: 'FILLED', filledShares: 100, intent: 'SHORT' });
    const sp = await one('SELECT shares, proceeds, collateral FROM short_positions WHERE account_id=601');
    expect(sp.shares).toBe(100);
    expect(sp.proceeds).toBeCloseTo(r.amount, 2);
    expect(sp.collateral).toBeCloseTo(Math.ceil(r.amount * 90) / 100 + r.amount - r.fee, 2);
    const acc = await one('SELECT cash, frozen_cash FROM accounts WHERE id=601');
    expect(acc.cash).toBeCloseTo(100000 + r.amount - r.fee, 2);
    expect(acc.frozen_cash).toBeCloseTo(sp.collateral, 2);
    expect((await one("SELECT COALESCE(SUM(shares),0) n FROM holdings WHERE account_id=601")).n).toBe(0);

    // 有空單時不能直接買進，要用回補
    expect(await order({ account_id: 601, symbol: 'YZU', side: 'BUY', shares: 1 })).toMatchObject({ ok: false, code: 'HAS_SHORT' });
    expect(await order({ account_id: 601, symbol: 'YZU', side: 'BUY', shares: 101, intent: 'COVER' })).toMatchObject({ ok: false, code: 'INVALID_INPUT' });

    const c1 = await order({ account_id: 601, symbol: 'YZU', side: 'BUY', shares: 40, intent: 'COVER' });
    expect(c1).toMatchObject({ ok: true, status: 'FILLED', filledShares: 40 });
    expect((await one('SELECT shares FROM short_positions WHERE account_id=601')).shares).toBe(60);
    const c2 = await order({ account_id: 601, symbol: 'YZU', side: 'BUY', shares: 60, intent: 'COVER' });
    expect(c2).toMatchObject({ ok: true, status: 'FILLED' });
    expect(await one('SELECT * FROM short_positions WHERE account_id=601')).toBeNull();
    const end = await one('SELECT cash, frozen_cash FROM accounts WHERE id=601');
    expect(end.frozen_cash).toBe(0);
    // 最後現金 = 本金 + 賣出所得 − 買回成本 − 全部手續費
    expect(end.cash).toBeCloseTo(100000 + r.amount - r.fee - c1.amount - c1.fee - c2.amount - c2.fee, 2);
    expect((await one("SELECT COALESCE(SUM(shares),0) n FROM holdings WHERE account_id=601")).n).toBe(0);
  });

  it('跌了回補賺錢：放空後股價下跌，買回比賣出便宜', async () => {
    await quote();
    await player(602, 100000);
    const r = await order({ account_id: 602, symbol: '2317', side: 'SELL', shares: 100, intent: 'SHORT' });
    // 造市商依較低的價格重新報價（模擬股價下跌）
    await q("UPDATE stocks SET price=ROUND(price*0.95,2) WHERE symbol='2317'").run();
    await q('UPDATE market_state SET tick_count=8, last_tick_at=0 WHERE id=1').run();
    await quote();
    const c = await order({ account_id: 602, symbol: '2317', side: 'BUY', shares: 100, intent: 'COVER' });
    expect(c.ok).toBe(true);
    expect(c.amount).toBeLessThan(r.amount);
    expect((await one('SELECT cash FROM accounts WHERE id=602')).cash).toBeGreaterThan(100000);
  });

  it('規則：有持股不能放空、沒空單不能回補、只能市價、保證金不夠會擋', async () => {
    await quote();
    await player(603, 100000);
    await order({ account_id: 603, symbol: 'YZU', side: 'BUY', shares: 10 });
    expect(await order({ account_id: 603, symbol: 'YZU', side: 'SELL', shares: 5, intent: 'SHORT' })).toMatchObject({ ok: false, code: 'HAS_LONG' });
    expect(await order({ account_id: 603, symbol: '2317', side: 'BUY', shares: 5, intent: 'COVER' })).toMatchObject({ ok: false, code: 'NO_SHORT' });
    expect(await order({ account_id: 603, symbol: '2317', side: 'SELL', shares: 5, intent: 'SHORT', type: 'LIMIT', price: 200 })).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(await order({ account_id: 603, symbol: '2317', side: 'BUY', shares: 5, intent: 'SHORT' })).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    await player(604, 1000);
    expect(await order({ account_id: 604, symbol: '2317', side: 'SELL', shares: 10, intent: 'SHORT' })).toMatchObject({ ok: false, code: 'INSUFFICIENT_MARGIN' });
    expect(await one('SELECT * FROM short_positions WHERE account_id=604')).toBeNull();
  });

  it('維持率低於 130% 會被強制回補', async () => {
    await quote();
    await player(605, 100000);
    await player(606, 100000);
    await order({ account_id: 605, symbol: 'YZU', side: 'SELL', shares: 100, intent: 'SHORT' });
    await order({ account_id: 606, symbol: 'YZU', side: 'SELL', shares: 100, intent: 'SHORT' });
    // 605 的擔保品只剩一半（模擬股價大漲），606 正常
    await q('UPDATE short_positions SET collateral=ROUND(collateral*0.6,2) WHERE account_id=605').run();
    await q('UPDATE accounts SET frozen_cash=(SELECT collateral FROM short_positions WHERE account_id=605) WHERE id=605').run();
    const calls = await marginCalls(env.DB);
    expect(calls.map(c => c.accountId)).toEqual([605]);
    expect(await one('SELECT * FROM short_positions WHERE account_id=605')).toBeNull();
    expect(await one('SELECT shares FROM short_positions WHERE account_id=606')).toEqual({ shares: 100 });
    expect(await one("SELECT COUNT(*) n FROM orders WHERE account_id=605 AND intent='MARGIN_CALL' AND status='FILLED'")).toEqual({ n: 1 });
    expect((await one('SELECT frozen_cash FROM accounts WHERE id=605')).frozen_cash).toBe(0);
  });

  it('網頁 API：放空後持股資產、排行榜都扣掉空單；玩家不能自己送強制回補', async () => {
    const g = await SELF.fetch(base + '/api/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nickname: '空軍' }) });
    const cookie = g.headers.get('Set-Cookie').split(';')[0];
    const post = (body) => SELF.fetch(base + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) }).then(r => r.json());
    await SELF.fetch(base + '/api/live?symbol=YZU', { headers: { Cookie: cookie } });
    const r = await post({ symbol: 'YZU', side: 'SELL', shares: 50, intent: 'SHORT', request_id: 'web-short-000000001' });
    expect(r).toMatchObject({ ok: true, intent: 'SHORT' });
    expect(await post({ symbol: 'YZU', side: 'BUY', shares: 50, intent: 'MARGIN_CALL', request_id: 'web-short-000000002' })).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    const acct = await SELF.fetch(base + '/api/account', { headers: { Cookie: cookie } }).then(x => x.json());
    expect(acct.shorts).toHaveLength(1);
    expect(acct.shorts[0]).toMatchObject({ symbol: 'YZU', shares: 50 });
    expect(acct.shorts[0].maintenance).toBeGreaterThan(130);
    const price = acct.shorts[0].price;
    expect(acct.summary.totalAssets).toBeCloseTo(acct.account.cash - 50 * price, 2);
    const lb = await SELF.fetch(base + '/api/leaderboard').then(x => x.json());
    const me = lb.players.find(p => p.username === acct.account.name);
    expect(me.total_assets).toBeCloseTo(acct.summary.totalAssets, 1);
    const live = await SELF.fetch(base + '/api/live?symbol=YZU', { headers: { Cookie: cookie } }).then(x => x.json());
    expect(live.shorts).toHaveLength(1);
  });
});
