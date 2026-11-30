// HTTP adapter：只做兩件事
//   1. request  → 參數
//   2. 領域結果 → HTTP 狀態碼
//
// 商業規則在 src/domain/*，SQL 在 src/db/queries.js，前端在 src/page.js。

import { adminRoute, recordLogin } from './admin.js';
import { indexBaseFor, taipeiDate } from "./domain/indexBase.js";
import * as queries from "./db/queries.js";
import { snapshot } from "./domain/portfolio.js";
import { fail, ok } from "./http.js";
import { PAGE_HTML } from "./page.js";
import { book, placeMarketOrder, listOrders, cancelOrder, matchCrossed, marginCalls, backoff, MAX_ATTEMPTS } from './domain/orders.js';
import { maybeTick } from './domain/marketMaker.js';
import * as auth from './domain/auth.js';
import { runBotActivity } from './domain/botActivity.js';
import { noteRequest, tickIntervalMs, pollMs } from './domain/activity.js';
import { getActiveEvents } from './domain/events.js';
import { meter, flushUsage, noteUsageRequest } from './usage.js';
import { idleTick } from './domain/idleMarket.js';

const DEFAULT_TRADE_LIMIT = 20;
const upgradedCache = new WeakMap();
async function isUpgraded(db) {
  if (upgradedCache.has(db)) return upgradedCache.get(db);
  // 直接查 market_state（讀 1 列）；查 sqlite_master 每次要掃過整張系統表（約 40 列）。
  let upgraded = true;
  try { await db.prepare('SELECT 1 FROM market_state LIMIT 1').first(); }
  catch (err) { if (!String(err).includes('market_state')) throw err; upgraded = false; }
  upgradedCache.set(db, upgraded);
  return upgraded;
}
const MAX_TRADE_LIMIT = 100;

// 看盤資料（股價、委託簿、指數、走勢）人人相同：同一個 Worker 執行個體內快取，
// 40 人同時輪詢時只有少數請求真的去查資料庫，省下 D1 讀取額度，也避免「10 秒內用量過多」被擋。
// 股價、委託簿快取 2 秒；走勢圖、排行榜這類變化慢的資料快取 10 秒（倍數 5）。
// 個人資料（現金、持股、委託）不快取。下單不清快取（否則人多時快取幾乎永遠是空的），只有市場推進時清空。
const liveCache = new Map();

// 同一個 Worker 執行個體內，下單／撤單／重設資金一次只處理一筆（排隊）。
// 多筆同時寫入會互相讓對方的版本號失效、整筆重做；排隊後幾乎都一次成功，
// 資料庫少做很多白工。排隊等待不算 CPU 時間。
let writeChain = Promise.resolve();
function serialized(fn) {
  const run = writeChain.then(fn, fn);
  writeChain = run.catch(() => {});
  return run;
}
function liveCacheTtl(env) { const n = Number(env.LIVE_CACHE_MS ?? 2000); return Number.isFinite(n) && n > 0 ? n : 0; }
async function cachedLive(env, key, load, factor = 1) {
  const ttl = liveCacheTtl(env) * factor;
  if (!ttl) return load();
  const hit = liveCache.get(key), now = Date.now();
  if (hit && now - hit.at < ttl) return hit.value;
  const value = load();
  liveCache.set(key, { at: now, value });
  value.catch(() => liveCache.delete(key));
  return value;
}

export default {
  async fetch(request, env, ctx) {
    // 所有資料庫查詢都經過用量計（見 usage.js），後台才看得到今天用了多少免費額度。
    const rawDb = env.DB;
    env = { ...env, DB: meter(rawDb) };
    noteUsageRequest();
    try {
      return await route(request, env, rawDb);
    } catch (err) {
      // 不要把 stack 丟給使用者；log 留給 wrangler tail。
      console.error("unhandled error", err);
      if (String(err).includes('exceeded D1')) return fail("INTERNAL", "今天的資料庫免費額度已用完，台灣時間早上 8 點會恢復");
      return fail("INTERNAL", "伺服器錯誤，請稍後再試");
    } finally {
      const flushing = flushUsage(rawDb);
      if (ctx && ctx.waitUntil) ctx.waitUntil(flushing); else await flushing;
    }
  },

  // Cloudflare 排程（wrangler.jsonc 的 triggers.crons，每 5 分鐘）：沒人上線時讓股價繼續走，見 domain/idleMarket.js。
  async scheduled(event, env) {
    const rawDb = env.DB;
    try {
      const result = await idleTick(meter(rawDb), event?.scheduledTime || Date.now());
      if (!result.ran) console.log('idle tick skipped:', result.reason);
    } catch (err) {
      console.error('idle tick failed', String(err));
    } finally {
      await flushUsage(rawDb, Date.now(), true);
    }
  },
};

async function route(request, env, rawDb) {
  const url = new URL(request.url);
  const path = url.pathname;
  const adminResponse = await adminRoute(request, env, path);
  if (adminResponse) return adminResponse;
  const upgraded = path.startsWith('/api/') && await isUpgraded(rawDb);
  noteRequest();
  // 只有市場推進（造市商重新報價、換日改漲跌停）才可能讓兩張委託「穿價」，所以只在推進後檢查撮合；
  // 下限價單時已經當場撮合過了。以前每個請求都檢查，一次要讀上百列。
  if (upgraded) { const ticked = await maybeTick(env.DB, Date.now(), tickIntervalMs()); if (ticked) { liveCache.clear(); await matchCrossed(env.DB); await runBotActivity(env.DB); await marginCalls(env.DB); } }
  if (path.startsWith('/api/') && !['GET','HEAD'].includes(request.method)) {
    const origin=request.headers.get('Origin');
    if(origin && origin!==url.origin)return Response.json({ok:false,code:'FORBIDDEN',message:'請從本站操作'}, {status:403});
  }
  if (path === '/api/auth/guest' && request.method === 'POST') {
    if(!await auth.allowAttempt(env.DB,request,'guest',120))return fail('RATE_LIMITED','操作太頻繁，請五分鐘後再試');
    const input = await request.json().catch(() => ({}));
    const result = await auth.guestLogin(env.DB, input.nickname);
    await recordLogin(env.DB,request,result,'guest',input.nickname);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return Response.json({ ok: true, username: result.username }, {
      headers: { 'Set-Cookie': 'stock_session=' + result.token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800' + secure }
    });
  }
  if (path === '/api/account/recharge' && request.method === 'POST') {
    if (!await auth.allowAttempt(env.DB, request, 'recharge')) return fail('RATE_LIMITED', '操作太頻繁，請五分鐘後再試');
    const current = await auth.session(env.DB, request);
    if (!current) return fail('UNAUTHENTICATED', '請先登入');
    const initialCash = await auth.marketInitialCash(env.DB);
    // 重設＝重新開始：現金與本金都回到目前的起始金額，損益從 0 算起。先撤銷未成交委託、清空凍結，避免 frozen_cash > cash 觸發 CHECK。
    let done = false;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await backoff(attempt);
      const version = await env.DB.prepare('SELECT match_seq FROM market_state WHERE id=1').first();
      try {
        await env.DB.batch([
          env.DB.prepare('UPDATE market_state SET match_seq=match_seq+1 WHERE id=1 AND match_seq=?').bind(version.match_seq),
          env.DB.prepare('INSERT INTO transaction_guard(value) SELECT changes()'),
          env.DB.prepare("UPDATE orders SET status='CANCELLED' WHERE account_id=? AND status IN ('OPEN','PARTIAL')").bind(current.account_id),
          env.DB.prepare('UPDATE accounts SET frozen_cash=0 WHERE id=?').bind(current.account_id),
          env.DB.prepare('UPDATE holdings SET frozen_shares=0 WHERE account_id=?').bind(current.account_id),
          env.DB.prepare('DELETE FROM holdings WHERE account_id=?').bind(current.account_id),
          env.DB.prepare('DELETE FROM short_positions WHERE account_id=?').bind(current.account_id),
          env.DB.prepare('UPDATE accounts SET cash=?,initial_cash=? WHERE id=?').bind(initialCash, initialCash, current.account_id),
          env.DB.prepare('DELETE FROM transaction_guard'),
        ]);
        done = true;
        break;
      } catch (e) { if (String(e).includes('market_revision_guard')) continue; throw e; }
    }
    if (!done) return fail('CONFLICT', '市場正在更新，請重試');
    return ok({ message: '已重設資金為 $' + initialCash.toLocaleString('en-US') });
  }
  if (path === '/api/live' && request.method === 'GET') {
    const symbol = url.searchParams.get('symbol') || '2330';
    const light = url.searchParams.get('light') === '1'; // 市場分頁只拿看盤需要的資料
    const tradeSide = url.searchParams.get('trade_side') || '';
    if (tradeSide && !['BUY', 'SELL'].includes(tradeSide)) return fail('INVALID_INPUT','篩選條件錯誤');
    const stocks = await cachedLive(env, 'stocks', async () => upgraded
      ? (await env.DB.prepare("SELECT symbol,name,nickname,price,ref_price FROM stocks WHERE symbol IN ('2330','2317','2454','3711','YZU','YOUJIAN') ORDER BY symbol").all()).results
      : queries.listStocks(env.DB));
    const session = await auth.session(env.DB, request);
    let account = null, holdings = [], shorts = [], orders = [], trades = [];
    if (session) {
      const snap = await snapshot(env.DB, session.account_id);
      if (snap.ok) {
        account = snap.account;
        holdings = snap.holdings;
        shorts = snap.shorts;
        if (upgraded) {
          const frozen = (await env.DB.prepare('SELECT symbol,frozen_shares FROM holdings WHERE account_id=?').bind(session.account_id).all()).results;
          const bySymbol = Object.fromEntries(frozen.map(row => [row.symbol, row.frozen_shares]));
          const nickBySymbol = Object.fromEntries(stocks.map(s => [s.symbol, s.nickname]));
          for (const h of holdings) { h.frozen_shares = bySymbol[h.symbol] || 0; h.nickname = nickBySymbol[h.symbol]; }
        }
      }
      if (!light) {
        const ordResult = await listOrders(env.DB, session.account_id);
        if (ordResult.ok) {
          orders = ordResult.orders;
          if (account) {
            account.frozen_cash = ordResult.frozenCash;
            account.available_cash = ordResult.availableCash;
          }
        }
        trades = await queries.listTrades(env.DB, session.account_id, 30, 0, {side: tradeSide});
      } else if (account) {
        account.frozen_cash = account.frozenCash;
        account.available_cash = account.availableCash;
      }
    }
    // 只快取六檔股票的委託簿，亂打的代號不佔快取。
    const bookResult = /^(2330|2317|2454|3711|YZU|YOUJIAN)$/.test(symbol) ? await cachedLive(env, 'book|' + symbol, () => book(env.DB, symbol)) : await book(env.DB, symbol);
    const fills = light || !upgraded ? [] : await cachedLive(env, 'fills', async () => (await env.DB.prepare(`
        SELECT f.id, f.symbol, s.name as stock_name, s.nickname, f.shares, f.price, f.amount, f.created_at,
               b.name as buyer_name, b.is_bot as buyer_is_bot,
               se.name as seller_name, se.is_bot as seller_is_bot
        FROM order_fills f
        JOIN stocks s ON s.symbol = f.symbol
        JOIN accounts b ON b.id = f.buyer_id
        JOIN accounts se ON se.id = f.seller_id
        ORDER BY f.id DESC LIMIT 30
      `).all()).results);
    const { state, indexInfo } = await cachedLive(env, 'index', async () => ({
      state: upgraded ? await env.DB.prepare('SELECT tick_count FROM market_state WHERE id=1').first() : null,
      indexInfo: upgraded ? await computeIndex(env.DB) : null,
    }));
    // 迷你走勢與大盤走勢只在成交、推進時變動，快取 10 秒。
    const { indexHistory, histories } = await cachedLive(env, 'charts', async () => {
      if (!upgraded) return { indexHistory: [], histories: {} };
      const stockSymbols = ['2330','2317','2454','3711','YZU','YOUJIAN'];
      const histRows = await env.DB.batch(stockSymbols.map(sym => env.DB.prepare("SELECT price, created_at FROM price_history WHERE symbol=? ORDER BY id DESC LIMIT 24").bind(sym)));
      const indexHistory = (await env.DB.prepare("SELECT value AS price, created_at FROM index_history ORDER BY id DESC LIMIT 60").all()).results.reverse();
      return { indexHistory, histories: Object.fromEntries(stockSymbols.map((sym, i) => [sym, histRows[i].results.reverse()])) };
    }, 5);
    const index = indexInfo ? indexInfo.value : null;
    const events = getActiveEvents(state?.tick_count || 0);
    return ok({
      stocks,
      account,
      holdings,
      shorts,
      ...(light?{}:{orders,trades}),
      bookSymbol: symbol,
      bids: bookResult.bids || [],
      asks: bookResult.asks || [],
      ...(light?{}:{fills}),
      events,
      index,
      indexBase: indexInfo ? indexInfo.base : null,
      indexHistory,
      pollMs: pollMs(),
      histories,
      username: session ? session.username : null
    });
  }
  if (path === '/api/index' && request.method === 'GET') {

    const indexInfo = await computeIndex(env.DB);
    const history = (await env.DB.prepare("SELECT value AS price, created_at FROM index_history ORDER BY id DESC LIMIT 120").all()).results.reverse();
    return ok({ index: indexInfo.value, indexBase: indexInfo.base, history });
  }
  if (path === '/api/events' && request.method === 'GET') {
    const state = upgraded ? await env.DB.prepare('SELECT tick_count FROM market_state WHERE id=1').first() : null;
    return ok({ events: getActiveEvents(state?.tick_count || 0) });
  }
  if (path === '/api/market-activity' && request.method === 'GET') {
    const fills = upgraded ? (await env.DB.prepare(`
      SELECT f.id, f.symbol, s.name as stock_name, s.nickname, f.shares, f.price, f.amount, f.created_at,
             b.name as buyer_name, b.is_bot as buyer_is_bot,
             se.name as seller_name, se.is_bot as seller_is_bot
      FROM order_fills f
      JOIN stocks s ON s.symbol = f.symbol
      JOIN accounts b ON b.id = f.buyer_id
      JOIN accounts se ON se.id = f.seller_id
      ORDER BY f.id DESC LIMIT 30
    `).all()).results : [];
    return ok({ fills });
  }
  if (path === '/api/tick' && request.method === 'POST') {
    // 開發／demo 用：需要登入，避免匿名請求推進市場、燒 D1 寫入額度。
    const current = await auth.session(env.DB, request);
    if (!current) return Response.json({ ok: false, code: 'UNAUTHENTICATED', message: '請先登入' }, { status: 401 });
    if (!env.DEV_SECRET || request.headers.get('Authorization') !== 'Bearer ' + env.DEV_SECRET)
      return Response.json({ ok: false, code: 'FORBIDDEN', message: '需要開發金鑰' }, { status: 403 });
    if (!await auth.allowAttempt(env.DB, request, 'dev')) return fail('RATE_LIMITED', '操作太頻繁，請五分鐘後再試');
    if (upgraded) {
      // 手動 tick 強制推進一輪（用未來時間戳繞過 15 秒間隔），結束後把時鐘拉回現在。
      const state = await env.DB.prepare('SELECT last_tick_at FROM market_state WHERE id=1').first();
      await maybeTick(env.DB, Math.max(Date.now(), (state?.last_tick_at || 0) + 15000), 0);
      await env.DB.prepare('UPDATE market_state SET last_tick_at=? WHERE id=1').bind(Date.now()).run();
      await matchCrossed(env.DB);
      await runBotActivity(env.DB);
    }
    return ok({ message: 'tick processed' });
  }
  if(path==='/api/auth/register' && request.method==='POST'){
    if(!await auth.allowAttempt(env.DB,request))return fail('RATE_LIMITED','操作太頻繁，請五分鐘後再試');
    const input=await request.json().catch(()=>({}));
    const result=await auth.register(env.DB,input.username,input.password);
    return result.error?fail('INVALID_INPUT',result.error):ok({username:result.username});
  }
  if(path==='/api/auth/login' && request.method==='POST'){
    if(!await auth.allowAttempt(env.DB,request))return fail('RATE_LIMITED','操作太頻繁，請五分鐘後再試');
    const input=await request.json().catch(()=>({}));
    const result=await auth.login(env.DB,input.username,input.password);
    await recordLogin(env.DB,request,result,'password',input.username);
    if(!result)return fail('UNAUTHENTICATED','帳號或密碼錯誤');
    const secure=url.protocol==='https:'?'; Secure':'';
    return Response.json({ok:true,username:result.username},{headers:{'Set-Cookie':'stock_session='+result.token+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800'+secure}});
  }
  if(path==='/api/auth/logout' && request.method==='POST'){
    await auth.logout(env.DB,request);
    return Response.json({ok:true},{headers:{'Set-Cookie':'stock_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'}});
  }
  if(path==='/api/auth/session' && request.method==='GET'){
    const current=await auth.session(env.DB,request);
    return current?ok({username:current.username}):fail('UNAUTHENTICATED','請先登入');
  }
  const protectedPath=path==='/api/account'||path==='/api/trades'||path==='/api/trades/export'||path==='/api/trade'||path==='/api/orders'||/^\/api\/orders\/\d+$/.test(path);
  const current=protectedPath?await auth.session(env.DB,request):null;
  if(protectedPath&&!current)return Response.json({ok:false,code:'UNAUTHENTICATED',message:'請先登入'},{status:401});

  if (path === '/api/histories' && request.method === 'GET') {
    const stocks = (await env.DB.prepare("SELECT symbol FROM stocks WHERE symbol IN ('2330','2317','2454','3711','YZU','YOUJIAN') ORDER BY symbol").all()).results;
    const queries = stocks.map(stock => env.DB.prepare("SELECT price, created_at FROM price_history WHERE symbol=? ORDER BY id DESC LIMIT 500").bind(stock.symbol));
    const rows = queries.length ? await env.DB.batch(queries) : [];
    return ok({ histories: Object.fromEntries(stocks.map((stock,i)=>[stock.symbol,rows[i].results.reverse()])) });
  }
  if(path==='/api/bots' && request.method==='GET'){
    return ok(await cachedLive(env, 'bots', async () => {
      const bots=(await env.DB.prepare("SELECT id,name,bot_kind,ROUND(cash,2) cash FROM accounts WHERE is_bot=1 ORDER BY id").all()).results;
      // 機器人只有 4 個：逐一用 (account_id, symbol) 主鍵查，不必掃過所有玩家的持股。
      const holdings=!bots.length?[]:(await env.DB.batch(bots.map(b=>env.DB.prepare(`SELECT h.account_id,? bot_name,h.symbol,s.nickname,h.shares,h.frozen_shares
        FROM holdings h JOIN stocks s ON s.symbol=h.symbol WHERE h.account_id=? AND h.shares>0 ORDER BY h.symbol`).bind(b.name,b.id)))).flatMap(r=>r.results);
      return {bots,holdings};
    }, 5));
  }
  if(path==='/api/volume' && request.method==='GET'){
    const symbol=url.searchParams.get('symbol')||'';
    if(!symbol)return fail('INVALID_INPUT','請提供 symbol');
    const rows=(await env.DB.prepare(`SELECT strftime('%Y-%m-%d %H:%M',created_at) minute, SUM(shares) volume, COUNT(*) trades
      FROM (SELECT shares,created_at FROM order_fills WHERE symbol=? ORDER BY id DESC LIMIT 500)
      GROUP BY minute ORDER BY minute`).bind(symbol).all()).results;
    return ok({symbol,volume:rows});
  }
  if(path==='/api/trades/export' && request.method==='GET'){
    const rows=(await env.DB.prepare(`SELECT t.id,t.symbol,s.name,t.side,t.shares,t.price,t.amount,t.fee_amount,t.created_at
      FROM trades t JOIN stocks s ON s.symbol=t.symbol WHERE t.account_id=? ORDER BY t.id`).bind(current.account_id).all()).results;
    const header='id,symbol,name,side,shares,price,amount,fee,created_at';
    const esc=v=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
    const csv=[header,...rows.map(r=>[r.id,r.symbol,r.name,r.side,r.shares,r.price,r.amount,r.fee_amount,r.created_at].map(esc).join(','))].join('\r\n');
    return new Response(csv,{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="trades.csv"'}});
  }
  if(path==='/api/leaderboard' && request.method==='GET'){
    // 排行榜只列真人玩家：排除機器人，以及後台設定為「從排行榜隱藏」的帳號。快取 10 秒。
    const players=await cachedLive(env, 'leaderboard', async () => (await env.DB.prepare(`SELECT COALESCE(c.username,a.name) username,ROUND(a.cash+COALESCE(SUM(h.shares*s.price),0)-COALESCE((SELECT SUM(sp.shares*ss.price) FROM short_positions sp JOIN stocks ss ON ss.symbol=sp.symbol WHERE sp.account_id=a.id),0),2) total_assets
      FROM accounts a LEFT JOIN player_credentials c ON c.account_id=a.id
      LEFT JOIN holdings h ON h.account_id=a.id LEFT JOIN stocks s ON s.symbol=h.symbol
      WHERE a.is_bot=0 AND a.hidden=0 GROUP BY a.id ORDER BY total_assets DESC,username LIMIT 100`).all()).results, 5);
    return ok({players});
  }

  if (path === '/api/history' && request.method === 'GET') {
    const symbol = url.searchParams.get('symbol') || '';
    if (!/^[A-Z0-9]{1,10}$/.test(symbol)) return fail('NOT_FOUND', '沒有這檔股票');
    const result = await cachedLive(env, 'history|' + symbol, async () => {
      const stock = await env.DB.prepare('SELECT symbol, price FROM stocks WHERE symbol=?').bind(symbol).first();
      if (!stock) return null;
      const rows = await env.DB.prepare("SELECT price, created_at FROM price_history WHERE symbol=? ORDER BY id DESC LIMIT 500").bind(symbol).all();
      const fills = await env.DB.prepare(`SELECT f.id,f.shares,f.price,f.amount,f.created_at,b.name buyer_name,se.name seller_name
        FROM order_fills f JOIN accounts b ON b.id=f.buyer_id JOIN accounts se ON se.id=f.seller_id
        WHERE f.symbol=? ORDER BY f.id DESC LIMIT 20`).bind(symbol).all();
      return { stock, history: rows.results.reverse(), fills: fills.results };
    }, 5);
    if (!result) return fail('NOT_FOUND', '沒有這檔股票');
    return ok(result);
  }

  if (path === '/api/orderbook' && request.method === 'GET') {
    const depthRaw=Number(url.searchParams.get('depth')??10);
    const depth=Number.isInteger(depthRaw)?Math.min(Math.max(depthRaw,1),20):10;
    const result=await book(env.DB,url.searchParams.get('symbol')??'',depth);
    return result.ok ? ok(result) : fail(result.code,result.message);
  }
  if (path === '/api/market/fast-forward' && request.method === 'POST') {
    // 開發／demo 用：需要登入；若環境設定 DEV_SECRET 則需帶 Authorization: Bearer。
    const current = await auth.session(env.DB, request);
    if (!current) return Response.json({ ok: false, code: 'UNAUTHENTICATED', message: '請先登入' }, { status: 401 });
    if (!env.DEV_SECRET || request.headers.get('Authorization') !== 'Bearer ' + env.DEV_SECRET)
      return Response.json({ ok: false, code: 'FORBIDDEN', message: '需要開發金鑰' }, { status: 403 });
    if (!await auth.allowAttempt(env.DB, request, 'dev')) return fail('RATE_LIMITED', '操作太頻繁，請五分鐘後再試');
    let input;try{input=await request.json();}catch{return fail('INVALID_INPUT','請求內容必須是 JSON');}
    const ticks=Math.min(Math.max(Math.trunc(Number(input.ticks??1)),1),60);
    for(let i=0;i<ticks;i++){
      await maybeTick(env.DB,Date.now()+i*15000,0);
      await matchCrossed(env.DB);
      await runBotActivity(env.DB);
    }
    // 快轉會把 last_tick_at 推到未來，結束後重置為現在，避免市場停擺。
    if (upgraded) await env.DB.prepare('UPDATE market_state SET last_tick_at=? WHERE id=1').bind(Date.now()).run();
    return ok({message:`已快轉 ${ticks} 輪`,ticks});
  }
  if (path === '/api/orders' && request.method === 'GET') {
    const result=await listOrders(env.DB,current.account_id,url.searchParams.get('status')||'');
    return result.ok ? ok(result) : fail(result.code,result.message);
  }
  const cancelMatch=path.match(/^\/api\/orders\/(\d+)$/);
  if (cancelMatch && request.method === 'DELETE') {
    const result=await serialized(()=>cancelOrder(env.DB,current.account_id,Number(cancelMatch[1])));
    return result.ok ? ok(result) : fail(result.code,result.message);
  }
  if (path === '/api/orders' && request.method === 'POST') {
    let input;try{input=await request.json();}catch{return fail('INVALID_INPUT','請求內容必須是 JSON');}
    // 強制回補（MARGIN_CALL）只能由系統發出。
    if(input&&String(input.intent||'').toUpperCase()==='MARGIN_CALL')return fail('INVALID_INPUT','委託資料錯誤');
    const result=await serialized(()=>placeMarketOrder(env.DB,{...input,account_id:current.account_id}));
    return result.ok ? ok(result) : fail(result.code,result.message);
  }

  if (path === "/api/stocks" && request.method === "GET") {
    return listStocks(env);
  }
  if (path === "/api/account" && request.method === "GET") {
    return getAccount(env, current.account_id, upgraded);
  }
  if (path === "/api/trades" && request.method === "GET") {
    return getTrades(env, url, current.account_id);
  }
  if (path === "/api/trade" && request.method === "POST") {
    // The old direct-settlement route would bypass order-book reservations.
    return fail('INVALID_INPUT','請使用委託簿下單');
  }

  // 未知的 /api/* 要回 404 JSON，不要回網頁，
  // 否則前端會拿到 HTML、解析失敗後卡住。
  if (path.startsWith("/api/")) {
    return fail("NOT_FOUND", `找不到 API：${path}`);
  }

  return new Response(PAGE_HTML, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    },
  });
}

// ---------- GET /api/stocks ----------
async function listStocks(env) {
  const stocks = await isUpgraded(env.DB)
    ? (await env.DB.prepare("SELECT symbol,name,nickname,price,ref_price FROM stocks WHERE symbol IN ('2330','2317','2454','3711','YZU','YOUJIAN') ORDER BY symbol").all()).results
    : await queries.listStocks(env.DB);
  return ok({ stocks });
}

// ---------- GET /api/account（帳戶由 session 決定） ----------
async function getAccount(env, accountId, upgraded) {
  if (accountId === null) return fail("INVALID_INPUT", "帳戶編號錯誤");

  const result = await snapshot(env.DB, accountId);
  if (!result.ok) return fail(result.code, result.message);
  if (upgraded) {
    result.account.frozen_cash = result.account.frozenCash;
    result.account.available_cash = result.account.availableCash;
    const frozen=(await env.DB.prepare('SELECT symbol,frozen_shares FROM holdings WHERE account_id=?').bind(accountId).all()).results;
    const bySymbol=Object.fromEntries(frozen.map(row=>[row.symbol,row.frozen_shares]));
    for(const holding of result.holdings)holding.frozen_shares=bySymbol[holding.symbol]||0;
  }

  return ok({
    account: result.account,
    holdings: result.holdings,
    shorts: result.shorts,
    summary: result.summary,
  });
}

// ---------- GET /api/trades?limit=20（帳戶由 session 決定） ----------
async function getTrades(env, url, accountId) {
  if (accountId === null) return fail("INVALID_INPUT", "帳戶編號錯誤");

  const rawLimit = Number(url.searchParams.get("limit") ?? DEFAULT_TRADE_LIMIT);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), MAX_TRADE_LIMIT)
    : DEFAULT_TRADE_LIMIT;

  const rawOffset=Number(url.searchParams.get('offset')||0);
  const offset=Number.isSafeInteger(rawOffset)&&rawOffset>=0?Math.min(rawOffset,100000):0;
  const symbol=url.searchParams.get('symbol')||'',side=url.searchParams.get('side')||'',from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
  if((side&&!['BUY','SELL'].includes(side))||(from&&!/^\d{4}-\d{2}-\d{2}$/.test(from))||(to&&!/^\d{4}-\d{2}-\d{2}$/.test(to)))return fail('INVALID_INPUT','篩選條件錯誤');
  const trades = await queries.listTrades(env.DB, accountId, limit+1, offset,{symbol,side,from,to});
  return ok({ trades:trades.slice(0,limit),hasMore:trades.length>limit,offset });
}

// ---------- 六檔加權指數 ----------
// 以流動性為權重、當日參考價為基期（1000點），反映六檔整體漲跌。
async function computeIndex(db) {
  const stocks = (await db.prepare("SELECT symbol,price,ref_price,ref_date,liquidity FROM stocks WHERE symbol IN ('2330','2317','2454','3711','YZU','YOUJIAN')").all()).results;
  const date = taipeiDate(Date.now());
  const state = await db.prepare('SELECT index_base,index_base_date FROM market_state WHERE id=1').first();
  const indexBase = (await indexBaseFor(db, state, date)).value;
  let base = 0, cur = 0;
  for (const s of stocks) {
    const w = Number(s.liquidity) || 0;
    const ref = s.ref_date === date ? Number(s.ref_price) : Number(s.price);
    base += w * ref;
    cur += w * Number(s.price);
  }
  const value = base > 0 ? Math.round(indexBase * cur / base * 100) / 100 : indexBase;
  return { value, base: indexBase };
}

