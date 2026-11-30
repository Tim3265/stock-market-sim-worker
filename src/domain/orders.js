import { matchOrders } from './orderbook.js';
const cents=x=>Math.round(Number(x)*100);
const money=x=>x/100;

// 大樹證券：手續費 0.1425% 打 2.8 折 = 0.0399%，向上取到 0.01 元。
// 手續費率見下方 feeCents；UI 文案見 page.js broker-note
const feeCents=(priceCents,shares)=>Math.ceil(priceCents*shares*399/1000000);
const err=(code,message)=>({ok:false,code,message});

// 放空（融券）規則，仿台股：
//   放空賣出時押「成交金額 90%」的保證金，連同賣出所得一起凍結當擔保品；
//   維持率 = 擔保品 ÷（現價 × 空單股數），低於 130% 就強制回補（斷頭）。
//   同一檔股票不能同時有持股和空單：有持股要先賣掉才能放空，有空單要用「回補」買回。
export const SHORT_MARGIN=0.9, MAINTENANCE=1.3;
const INTENTS=['SHORT','COVER','MARGIN_CALL'];
async function loadShort(db,accountId,symbol){
 try{return await prepare(db,'SELECT * FROM short_positions WHERE account_id=? AND symbol=?',accountId,symbol).first();}
 catch(e){if(String(e).includes('short_positions'))return null;throw e;}
}
const prepare=(db,sql,...values)=>db.prepare(sql).bind(...values);
// 多人同時下單時，市場版本號（match_seq）衝突就重試，重試前隨機等一下讓請求錯開。
// 伺服器端只重試幾次：每次重試都要重算撮合，免費方案每個請求只有 10ms CPU，
// 重試太多會超時。仍然衝突就回 CONFLICT，由網頁換一個新請求自動再送（見 page.js place）。
export const MAX_ATTEMPTS=4;
export async function backoff(attempt){if(attempt>0)await new Promise(r=>setTimeout(r,Math.random()*Math.min(80,15*2**attempt)));}
export async function book(db,symbol,depth=10){
 const stock=await prepare(db,'SELECT symbol,price,ref_price FROM stocks WHERE symbol=?',symbol).first();
 if(!stock)return err('NOT_FOUND','沒有這檔股票');
 const rows=(await prepare(db,"SELECT side,price,SUM(shares-filled_shares) quantity FROM orders WHERE symbol=? AND status IN ('OPEN','PARTIAL') AND type='LIMIT' GROUP BY side,price",symbol).all()).results;
 return {ok:true,stock,bids:rows.filter(x=>x.side==='BUY').sort((a,b)=>b.price-a.price).slice(0,depth),asks:rows.filter(x=>x.side==='SELL').sort((a,b)=>a.price-b.price).slice(0,depth)};
}
export async function listOrders(db,accountId,status){
 if(!Number.isSafeInteger(accountId)||accountId<1)return err('INVALID_INPUT','帳戶錯誤');
 if(status&&!['OPEN','PARTIAL','FILLED','CANCELLED'].includes(status))return err('INVALID_INPUT','狀態篩選錯誤');
 const account=await prepare(db,'SELECT id,cash,frozen_cash FROM accounts WHERE id=?',accountId).first();
 if(!account)return err('NOT_FOUND','找不到帳戶');
 const result=status
  ?await prepare(db,'SELECT id,symbol,side,type,price,shares,filled_shares,status,intent,created_at FROM orders WHERE account_id=? AND status=? ORDER BY id DESC LIMIT 100',accountId,status).all()
  :await prepare(db,'SELECT id,symbol,side,type,price,shares,filled_shares,status,intent,created_at FROM orders WHERE account_id=? ORDER BY id DESC LIMIT 100',accountId).all();
 return {ok:true,orders:result.results,frozenCash:account.frozen_cash,availableCash:money(cents(account.cash)-cents(account.frozen_cash))};
}
export async function cancelOrder(db,accountId,orderId){
 if(!Number.isSafeInteger(accountId)||accountId<1||!Number.isSafeInteger(orderId)||orderId<1)return err('INVALID_INPUT','委託資料錯誤');
 for(let attempt=0;attempt<MAX_ATTEMPTS;attempt++){
  await backoff(attempt);
  const version=await db.prepare('SELECT match_seq FROM market_state WHERE id=1').first();
  const order=await prepare(db,'SELECT * FROM orders WHERE id=?',orderId).first();
  if(!order)return err('ORDER_NOT_FOUND','找不到委託');
  if(order.account_id!==accountId)return err('NOT_YOUR_ORDER','不能取消其他帳戶的委託');
  if(order.type!=='LIMIT'||!['OPEN','PARTIAL'].includes(order.status))return err('INVALID_INPUT','此委託無法取消');
  const remaining=order.shares-order.filled_shares;
  const ops=[prepare(db,'UPDATE market_state SET match_seq=match_seq+1 WHERE id=1 AND match_seq=?',version.match_seq),db.prepare('INSERT INTO transaction_guard(value) SELECT changes()'),prepare(db,"UPDATE orders SET status='CANCELLED' WHERE id=?",order.id)];
  if(order.side==='BUY')ops.push(prepare(db,'UPDATE accounts SET frozen_cash=ROUND(frozen_cash-?,2) WHERE id=?',money(cents(order.price)*remaining+(order.fee_scheme?feeCents(cents(order.price),remaining):0)),accountId));
  else ops.push(prepare(db,'UPDATE holdings SET frozen_shares=frozen_shares-? WHERE account_id=? AND symbol=?',remaining,accountId,order.symbol));
  ops.push(db.prepare('DELETE FROM transaction_guard'));
  try{await db.batch(ops);return {ok:true,orderId,status:'CANCELLED'};}catch(e){if(String(e).includes('market_revision_guard'))continue;throw e;}
 }
 return err('CONFLICT','市場正在更新，請重試');
}
// New quotes can cross an existing player limit order. Settle each crossed pair
// under the same revision guard as normal orders, preserving both reservations.
export async function matchCrossed(db){
 // 先用索引做便宜的檢查：沒有任何股票「最高買價 ≥ 最低賣價」就不可能穿價，直接結束，
 // 不必每個請求都跑下面那個要掃上千列的配對查詢。
 const maybe=await db.prepare(`SELECT 1 FROM stocks st WHERE
   (SELECT MAX(price) FROM orders WHERE symbol=st.symbol AND side='BUY' AND type='LIMIT' AND status IN ('OPEN','PARTIAL'))
   >= (SELECT MIN(price) FROM orders WHERE symbol=st.symbol AND side='SELL' AND type='LIMIT' AND status IN ('OPEN','PARTIAL')) LIMIT 1`).first();
 if(!maybe)return;
 for(let count=0;count<10;count++){
  const version=await db.prepare('SELECT match_seq FROM market_state WHERE id=1').first();
  const pair=await db.prepare(`SELECT b.id bid_id,b.account_id buyer,b.price bid,b.fee_scheme bid_fee,b.shares-b.filled_shares bid_qty,
    s.id ask_id,s.account_id seller,s.price ask,s.fee_scheme ask_fee,s.shares-s.filled_shares ask_qty,b.symbol
    FROM orders b JOIN stocks st ON st.symbol=b.symbol JOIN orders s ON s.symbol=b.symbol AND s.side='SELL' AND s.type='LIMIT'
      AND s.status IN ('OPEN','PARTIAL') AND s.price<=b.price AND s.account_id<>b.account_id
    WHERE b.side='BUY' AND b.type='LIMIT' AND b.status IN ('OPEN','PARTIAL')
      AND ROUND((CASE WHEN b.id<s.id THEN b.price ELSE s.price END)*100) BETWEEN CAST(CEIL(ROUND(st.ref_price*100)*0.9) AS INTEGER) AND CAST(FLOOR(ROUND(st.ref_price*100)*1.1) AS INTEGER)
    ORDER BY b.symbol,b.price DESC,b.id ASC,s.price ASC,s.id ASC LIMIT 1`).first();
  if(!pair)return;
  const shares=Math.min(pair.bid_qty,pair.ask_qty),price=pair.bid_id<pair.ask_id?pair.bid:pair.ask;
  const bidReserve=n=>cents(pair.bid)*n+(pair.bid_fee?feeCents(cents(pair.bid),n):0);
  const amount=money(cents(price)*shares),reserved=money(bidReserve(pair.bid_qty)-bidReserve(pair.bid_qty-shares));
  const buyerFee=pair.bid_fee?money(bidReserve(pair.bid_qty)-bidReserve(pair.bid_qty-shares)-cents(pair.bid)*shares):0,sellerFee=pair.ask_fee?money(feeCents(cents(price),shares)):0;
  const maker=Math.min(pair.bid_id,pair.ask_id),taker=Math.max(pair.bid_id,pair.ask_id);
  const ops=[
   prepare(db,'UPDATE market_state SET match_seq=match_seq+1 WHERE id=1 AND match_seq=?',version.match_seq),
   db.prepare('INSERT INTO transaction_guard(value) SELECT changes()'),
   prepare(db,"INSERT INTO trades(account_id,symbol,side,shares,price,amount,fee_amount) VALUES(?,?,'BUY',?,?,?,?)",pair.buyer,pair.symbol,shares,price,amount,buyerFee),
   prepare(db,"INSERT INTO trades(account_id,symbol,side,shares,price,amount,fee_amount) VALUES(?,?,'SELL',?,?,?,?)",pair.seller,pair.symbol,shares,price,amount,sellerFee),
   prepare(db,'UPDATE accounts SET cash=ROUND(cash-?-?,2),frozen_cash=ROUND(frozen_cash-?,2) WHERE id=?',amount,buyerFee,reserved,pair.buyer),
   prepare(db,'UPDATE holdings SET shares=shares-?,frozen_shares=frozen_shares-?,cost=CASE WHEN shares>0 THEN ROUND(cost*(shares-?)/shares,2) ELSE 0 END WHERE account_id=? AND symbol=?',shares,shares,shares,pair.seller,pair.symbol),
   prepare(db,'UPDATE accounts SET cash=ROUND(cash+?-?,2) WHERE id=?',amount,sellerFee,pair.seller),
   prepare(db,'UPDATE fee_revenue SET amount=ROUND(amount+?+?,2) WHERE id=1',buyerFee,sellerFee),
   prepare(db,'INSERT INTO holdings(account_id,symbol,shares,cost) VALUES(?,?,?,?) ON CONFLICT(account_id,symbol) DO UPDATE SET shares=shares+excluded.shares,cost=ROUND(cost+excluded.cost,2)',pair.buyer,pair.symbol,shares,money(cents(amount)+cents(buyerFee))),
   prepare(db,"UPDATE orders SET filled_shares=filled_shares+?,status=CASE WHEN filled_shares+?=shares THEN 'FILLED' ELSE 'PARTIAL' END WHERE id IN (?,?)",shares,shares,pair.bid_id,pair.ask_id),
   prepare(db,'INSERT INTO order_fills(maker_order_id,taker_order_id,buyer_id,seller_id,symbol,shares,price,amount) VALUES(?,?,?,?,?,?,?,?)',maker,taker,pair.buyer,pair.seller,pair.symbol,shares,price,amount),
   prepare(db,'UPDATE stocks SET price=? WHERE symbol=?',price,pair.symbol),
   prepare(db,"INSERT INTO price_history(symbol,price,source) VALUES(?,?,'TRADE')",pair.symbol,price),
   db.prepare('DELETE FROM transaction_guard')
  ];
  try{await db.batch(ops);}catch(e){const m=String(e);if(m.includes('market_revision_guard'))continue;if(m.includes('CHECK constraint failed'))break;throw e;}
 }
}
export async function placeMarketOrder(db,input){
 const accountId=Number(input.account_id??input.accountId??1),symbol=String(input.symbol??'').trim(),side=String(input.side??'').toUpperCase(),shares=Number(input.shares);
 const type=input.type??'MARKET', limit=Number(input.price);
 const intent=input.intent?String(input.intent).toUpperCase():null;
 const requestId=String(input.request_id??crypto.randomUUID());
 if(intent){
  if(!INTENTS.includes(intent))return err('INVALID_INPUT','委託資料錯誤');
  if(type!=='MARKET')return err('INVALID_INPUT','放空和回補只能用市價');
  if((intent==='SHORT')!==(side==='SELL'))return err('INVALID_INPUT','放空是賣出、回補是買進');
 }
 if(!Number.isSafeInteger(accountId)||accountId<1||!symbol||!['BUY','SELL'].includes(side)||!Number.isSafeInteger(shares)||shares<1||shares>10000000||!/^[-a-zA-Z0-9_]{16,100}$/.test(requestId))return err('INVALID_INPUT','委託資料錯誤');
 if(type==='LIMIT'){
  const stock=await prepare(db,'SELECT ref_price FROM stocks WHERE symbol=?',symbol).first();
  if(!stock)return err('NOT_FOUND','沒有這檔股票');
  if(!Number.isFinite(limit)||limit<=0||Math.abs(limit*100-Math.round(limit*100))>1e-7)return err('INVALID_INPUT','限價必須大於零且最多兩位小數');
  if(cents(limit)<Math.ceil(cents(stock.ref_price)*0.9)||cents(limit)>Math.floor(cents(stock.ref_price)*1.1))return err('PRICE_LIMIT','限價超出漲跌停範圍');
 }
 if(!['MARKET','LIMIT'].includes(type))return err('INVALID_INPUT','委託類型錯誤');
 for(let attempt=0;attempt<MAX_ATTEMPTS;attempt++){
  await backoff(attempt);
  const prior=await prepare(db,'SELECT * FROM orders WHERE request_id=?',requestId).first();
  if(prior){if(prior.account_id!==accountId||prior.symbol!==symbol||prior.side!==side||prior.shares!==shares||prior.type!==type||(prior.intent??null)!==intent||(type==='LIMIT'&&cents(prior.price)!==cents(limit)))return err('CONFLICT','重複識別碼的交易資料不一致');return readResult(db,prior);}
  const version=await db.prepare('SELECT match_seq FROM market_state WHERE id=1').first();
  const stock=await prepare(db,'SELECT * FROM stocks WHERE symbol=?',symbol).first();
  const account=await prepare(db,'SELECT * FROM accounts WHERE id=?',accountId).first();
  if(!stock||!account)return err('NOT_FOUND','找不到股票或帳戶');
  const held=await prepare(db,'SELECT * FROM holdings WHERE account_id=? AND symbol=?',accountId,symbol).first();
  const short=await loadShort(db,accountId,symbol);
  if(intent==='SHORT'){if(Number(held?.shares??0)>0)return err('HAS_LONG','這檔還有持股，請先賣出才能放空');}
  else if(side==='SELL'&&Number(held?.shares??0)-Number(held?.frozen_shares??0)<shares)return err('INSUFFICIENT_SHARES','可用持股不足');
  if(side==='BUY'&&!intent&&short)return err('HAS_SHORT','這檔有空單，請用「回補」買回');
  if(intent==='COVER'||intent==='MARGIN_CALL'){
   if(!short)return err('NO_SHORT','這檔沒有空單');
   if(shares>Number(short.shares))return err('INVALID_INPUT','回補股數超過空單的 '+short.shares+' 股');
  }
  const opposite=side==='BUY'?'SELL':'BUY',asc=side==='BUY'?'ASC':'DESC';
  const rows=(await prepare(db,`SELECT id,account_id accountId,side,price,fee_scheme,shares-filled_shares remaining FROM orders WHERE symbol=? AND side=? AND type='LIMIT' AND status IN ('OPEN','PARTIAL') AND account_id<>? ORDER BY price ${asc},id ASC LIMIT 50`,symbol,opposite,accountId).all()).results;
  const lower=cents(stock.ref_price)*0.9,upper=cents(stock.ref_price)*1.1;
  const eligible=rows.filter(o=>cents(o.price)>=Math.ceil(lower)&&cents(o.price)<=Math.floor(upper));
  const plan=matchOrders({accountId,side,shares,limitPrice:type==='LIMIT'?limit:null},eligible),filled=shares-plan.remaining;
  const total=plan.fills.reduce((sum,f)=>sum+cents(f.price)*f.shares,0);
  const takerFee=plan.fills.reduce((sum,f)=>sum+feeCents(cents(f.price),f.shares),0);
  // 預扣手續費與成交時一致：用整體股數計算，避免逐股進位造成的誤差。
  const reserved=type==='LIMIT'?(cents(limit)*plan.remaining+feeCents(cents(limit),plan.remaining)):0;
  // 放空：保證金 + 賣出所得一起凍結。回補：按回補比例釋放擔保品，可以拿來付買回的錢。
  const covering=intent==='COVER'||intent==='MARGIN_CALL';
  const marginCents=intent==='SHORT'?Math.ceil(total*SHORT_MARGIN):0;
  const collateralCents=intent==='SHORT'?marginCents+total-takerFee:0;
  const releaseCents=covering&&filled?(filled===Number(short.shares)?cents(short.collateral):Math.round(cents(short.collateral)*filled/Number(short.shares))):0;
  if(intent==='SHORT'&&cents(account.cash-account.frozen_cash)<marginCents)return err('INSUFFICIENT_MARGIN','可用現金不夠付保證金（成交金額的 90%）');
  if(side==='BUY'&&cents(account.cash-account.frozen_cash)+releaseCents<total+takerFee+reserved)return err('INSUFFICIENT_CASH','可用現金不足');
  const status=plan.remaining?(type==='LIMIT'?(filled?'PARTIAL':'OPEN'):'CANCELLED'):'FILLED';
  const ops=[
   prepare(db,'UPDATE market_state SET match_seq=match_seq+1 WHERE id=1 AND match_seq=?',version.match_seq),
   db.prepare('INSERT INTO transaction_guard(value) SELECT changes()'),
   intent
    ?prepare(db,"INSERT INTO orders(account_id,symbol,side,type,price,shares,filled_shares,status,request_id,fee_scheme,intent) VALUES(?,?,?,?,?,?,?,?,?,1,?)",accountId,symbol,side,type,null,shares,filled,status,requestId,intent)
    :prepare(db,"INSERT INTO orders(account_id,symbol,side,type,price,shares,filled_shares,status,request_id,fee_scheme) VALUES(?,?,?,?,?,?,?,?,?,1)",accountId,symbol,side,type,type==='LIMIT'?limit:null,shares,filled,status,requestId),
  ];
  // 放空：先向券商「借」股票放進持股，下面再照一般賣出流程賣掉（成交前資料庫觸發器會檢查持股夠不夠）。
  if(intent==='SHORT'&&filled)ops.push(prepare(db,'INSERT INTO holdings(account_id,symbol,shares,cost) VALUES(?,?,?,0) ON CONFLICT(account_id,symbol) DO UPDATE SET shares=shares+excluded.shares',accountId,symbol,filled));
  // 回補：先解凍擔保品，買回的錢才付得出來。
  if(covering&&filled)ops.push(prepare(db,'UPDATE accounts SET frozen_cash=ROUND(frozen_cash-?,2) WHERE id=?',money(releaseCents),accountId));
  for(const f of plan.fills){
   const buyer=side==='BUY'?accountId:f.accountId,seller=side==='SELL'?accountId:f.accountId;
   const amount=money(cents(f.price)*f.shares);
   const makerRow=rows.find(row=>row.id===f.orderId);
   const mkReserve=n=>cents(f.price)*n+(makerRow?.fee_scheme?feeCents(cents(f.price),n):0);
   const reserveCents=side==='SELL'?mkReserve(makerRow.remaining)-mkReserve(makerRow.remaining-f.shares):0;
   const makerFee=makerRow?.fee_scheme?money(feeCents(cents(f.price),f.shares)):0;
   const fillTakerFee=money(feeCents(cents(f.price),f.shares));
   const buyerFee=side==='BUY'?fillTakerFee:money(reserveCents-cents(f.price)*f.shares),sellerFee=side==='SELL'?fillTakerFee:makerFee;
   // Legacy per-account trade rows retain the existing portfolio/history API.
   ops.push(prepare(db,"INSERT INTO trades(account_id,symbol,side,shares,price,amount,fee_amount) VALUES(?,?,'BUY',?,?,?,?)",buyer,symbol,f.shares,f.price,amount,buyerFee));
   ops.push(prepare(db,"INSERT INTO trades(account_id,symbol,side,shares,price,amount,fee_amount) VALUES(?,?,'SELL',?,?,?,?)",seller,symbol,f.shares,f.price,amount,sellerFee));
   if(side==='BUY'){
    ops.push(prepare(db,'UPDATE accounts SET cash=ROUND(cash-?-?,2) WHERE id=?',amount,buyerFee,buyer));
    ops.push(prepare(db,'UPDATE holdings SET shares=shares-?,frozen_shares=frozen_shares-?,cost=CASE WHEN shares>0 THEN ROUND(cost*(shares-?)/shares,2) ELSE 0 END WHERE account_id=? AND symbol=?',f.shares,f.shares,f.shares,seller,symbol));
   }else{
    // 逐筆釋放採用「成交前後預扣差額」（reserve(before)-reserve(after)），
    // 多次部分成交的手續費總和恰好等於下單時凍結的金額，不會多扣或少扣。
    const reserve=money(reserveCents);
    ops.push(prepare(db,'UPDATE accounts SET cash=ROUND(cash-?-?,2),frozen_cash=ROUND(frozen_cash-?,2) WHERE id=?',amount,buyerFee,reserve,buyer));
    ops.push(prepare(db,'UPDATE holdings SET shares=shares-?,cost=CASE WHEN shares>0 THEN ROUND(cost*(shares-?)/shares,2) ELSE 0 END WHERE account_id=? AND symbol=?',f.shares,f.shares,seller,symbol));
   }
   ops.push(prepare(db,'UPDATE accounts SET cash=ROUND(cash+?-?,2) WHERE id=?',amount,sellerFee,seller));
   ops.push(prepare(db,'UPDATE fee_revenue SET amount=ROUND(amount+?+?,2) WHERE id=1',buyerFee,sellerFee));
   ops.push(prepare(db,'INSERT INTO holdings(account_id,symbol,shares,cost) VALUES(?,?,?,?) ON CONFLICT(account_id,symbol) DO UPDATE SET shares=shares+excluded.shares,cost=ROUND(cost+excluded.cost,2)',buyer,symbol,f.shares,money(cents(amount)+cents(buyerFee))));
   ops.push(prepare(db,"UPDATE orders SET filled_shares=filled_shares+?,status=CASE WHEN filled_shares+?=shares THEN 'FILLED' ELSE 'PARTIAL' END WHERE id=?",f.shares,f.shares,f.orderId));
   ops.push(prepare(db,'INSERT INTO order_fills(maker_order_id,taker_order_id,buyer_id,seller_id,symbol,shares,price,amount) VALUES(?,(SELECT id FROM orders WHERE request_id=?),?,?,?,?,?,?)',f.orderId,requestId,buyer,seller,symbol,f.shares,f.price,amount));
   ops.push(prepare(db,'UPDATE stocks SET price=? WHERE symbol=?',f.price,symbol));
   ops.push(prepare(db,"INSERT INTO price_history(symbol,price,source) VALUES(?,?,'TRADE')",symbol,f.price));
  }
  if(intent==='SHORT'&&filled){
   ops.push(prepare(db,'UPDATE accounts SET frozen_cash=ROUND(frozen_cash+?,2) WHERE id=?',money(collateralCents),accountId));
   ops.push(prepare(db,'INSERT INTO short_positions(account_id,symbol,shares,proceeds,collateral) VALUES(?,?,?,?,?) ON CONFLICT(account_id,symbol) DO UPDATE SET shares=shares+excluded.shares,proceeds=ROUND(proceeds+excluded.proceeds,2),collateral=ROUND(collateral+excluded.collateral,2)',accountId,symbol,filled,money(total),money(collateralCents)));
  }
  if(covering&&filled){
   // 買回的股票直接還給券商：持股歸零，空單減少（全部還清就刪掉這筆空單）。
   ops.push(prepare(db,'UPDATE holdings SET shares=shares-?,cost=0 WHERE account_id=? AND symbol=?',filled,accountId,symbol));
   if(filled===Number(short.shares))ops.push(prepare(db,'DELETE FROM short_positions WHERE account_id=? AND symbol=?',accountId,symbol));
   else ops.push(prepare(db,'UPDATE short_positions SET shares=shares-?,proceeds=ROUND(proceeds*(shares-?)/shares,2),collateral=ROUND(collateral-?,2) WHERE account_id=? AND symbol=?',filled,filled,money(releaseCents),accountId,symbol));
  }
  if(type==='LIMIT'&&plan.remaining){
   if(side==='BUY')ops.push(prepare(db,'UPDATE accounts SET frozen_cash=ROUND(frozen_cash+?,2) WHERE id=?',money(reserved),accountId));
   else ops.push(prepare(db,'UPDATE holdings SET frozen_shares=frozen_shares+? WHERE account_id=? AND symbol=?',plan.remaining,accountId,symbol));
  }
  ops.push(db.prepare('DELETE FROM transaction_guard'));
  try{await db.batch(ops);return readResult(db,await prepare(db,'SELECT * FROM orders WHERE request_id=?',requestId).first());}
  catch(e){const message=String(e);if(message.includes('market_revision_guard')||message.includes('UNIQUE constraint failed: orders.request_id'))continue;if(message.includes('INSUFFICIENT_CASH'))return err('INSUFFICIENT_CASH','可用現金不足');if(message.includes('INSUFFICIENT_SHARES'))return err('INSUFFICIENT_SHARES','可用持股不足');if(message.includes('CHECK constraint failed'))return err('INVALID_STATE','資料違反資料庫約束，請重新整理後再試');throw e;}
 }
 return err('CONFLICT','市場正在更新，請重試');
}
// 維持率不足的空單強制回補（斷頭）。市場每推進一輪檢查一次；空單很少，只讀幾列。
export async function marginCalls(db,now=Date.now()){
 let rows;
 try{rows=(await db.prepare('SELECT sp.account_id,sp.symbol,sp.shares FROM short_positions sp JOIN stocks s ON s.symbol=sp.symbol WHERE sp.collateral<?*sp.shares*s.price').bind(MAINTENANCE).all()).results;}
 catch(e){if(String(e).includes('short_positions'))return [];throw e;}
 const results=[];
 for(const r of rows){
  const result=await placeMarketOrder(db,{account_id:r.account_id,symbol:r.symbol,side:'BUY',type:'MARKET',shares:Number(r.shares),intent:'MARGIN_CALL',request_id:'margin-call-'+r.account_id+'-'+r.symbol+'-'+now});
  results.push({accountId:r.account_id,symbol:r.symbol,...result});
 }
 return results;
}
async function readResult(db,order){
 const fills=(await prepare(db,'SELECT maker_order_id orderId,price,shares,amount FROM order_fills WHERE taker_order_id=? ORDER BY id',order.id).all()).results;
 const total=fills.reduce((n,f)=>n+cents(f.price)*f.shares,0);
 const fee=order.fee_scheme?fills.reduce((n,f)=>n+feeCents(cents(f.price),f.shares),0):0;
 const remaining=order.shares-order.filled_shares;
 const cancelReason=order.status==='CANCELLED'&&remaining>0?'IOC_NO_LIQUIDITY':null;
 const stock=await prepare(db,'SELECT price FROM stocks WHERE symbol=?',order.symbol).first();
 return {ok:true,orderId:order.id,intent:order.intent??null,status:order.status,filledShares:order.filled_shares,remaining,avgPrice:order.filled_shares?money(Math.round(total/order.filled_shares)):null,amount:money(total),fee:money(fee),cancelReason,fills,lastPrice:fills.length?fills[fills.length-1].price:(stock?stock.price:null)};
}
