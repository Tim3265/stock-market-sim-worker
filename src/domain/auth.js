const enc = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const bytes = value => new Uint8Array(value.match(/../g).map(c=>parseInt(c,16)));
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async value => hex(await crypto.subtle.digest('SHA-256',enc.encode(value)));
async function derive(password,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(salt),iterations:100000},key,256));
}
// limit：同一個 IP 每 5 分鐘最多幾次。名字登入另外計算且較寬，避免整班同學共用學校網路時被擋。
export async function allowAttempt(db,request,scope='auth',limit=15){
 const address=request.headers.get('CF-Connecting-IP')||'local';
 const key=await digest(address+':'+scope),now=Date.now(),windowStart=now-300000;
 if(Math.random()<0.02)await db.prepare('DELETE FROM auth_rate_limits WHERE window_start<?').bind(now-3600000).run();
 const row=await db.prepare(`INSERT INTO auth_rate_limits(key_hash,window_start,attempts) VALUES(?,?,1)
 ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts`).bind(key,now,windowStart,windowStart).first();
 return row.attempts<=limit;
}
function same(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function newAccountId(db){
 for(let i=0;i<5;i++){
  const id=10000000+crypto.getRandomValues(new Uint32Array(1))[0];
  if(!await db.prepare('SELECT id FROM accounts WHERE id=?').bind(id).first())return id;
 }
 throw new Error('ACCOUNT_ID_EXHAUSTED');
}

export async function register(db,username,password){
 if(typeof username!=='string'||!/^[a-zA-Z0-9_]{3,24}$/.test(username)||typeof password!=='string'||password.length<8||password.length>128)return {error:'帳號請使用 3 至 24 個英數字或底線，密碼至少 8 個字元'};
 const salt=randomHex(16),hash=await derive(password,salt);
 try{
  const id=await newAccountId(db);
  const initialCash = await marketInitialCash(db);
  await db.batch([db.prepare('INSERT INTO accounts(id,name,initial_cash,cash) VALUES(?,?,?,?)').bind(id,username,initialCash,initialCash),db.prepare('INSERT INTO player_credentials(account_id,username,password_salt,password_hash) VALUES(?,?,?,?)').bind(id,username,salt,hash)]);
  return {accountId:id,username};
 }catch(e){if(String(e).includes('UNIQUE'))return {error:'帳號名稱已存在，請換一個'};throw e;}
}
export async function login(db,username,password){
 if(typeof username!=='string'||typeof password!=='string'||password.length>128)return null;
 await db.prepare('DELETE FROM player_sessions WHERE expires_at<=?').bind(Date.now()).run();
 const user=await db.prepare('SELECT account_id,username,password_salt,password_hash FROM player_credentials WHERE username=?').bind(username).first();
 if(!user || !same(await derive(password,user.password_salt),user.password_hash))return null;
 const token=randomHex(32),tokenHash=await digest(token),expires=Date.now()+7*86400000;
 await db.prepare('INSERT INTO player_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').bind(tokenHash,user.account_id,expires).run();
 return {token,accountId:user.account_id,username:user.username};
}
export async function session(db,request){
 const token=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)stock_session=([a-f0-9]{64})(?:;|$)/)?.[1];
 if(!token)return null;
 return await db.prepare('SELECT c.account_id,c.username FROM player_sessions s JOIN player_credentials c ON c.account_id=s.account_id WHERE s.token_hash=? AND s.expires_at>?').bind(await digest(token),Date.now()).first();
}
export async function logout(db,request){
 const token=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)stock_session=([a-f0-9]{64})(?:;|$)/)?.[1];
 if(token)await db.prepare('DELETE FROM player_sessions WHERE token_hash=?').bind(await digest(token)).run();
}

// 初始資金依市場總量計算：六檔股票 流動性×現價 的總市值的 1/1000，最低 10 萬。
// 新玩家的起始資金：六檔指數股「股價 × 流動性」加總的千分之一（至少 10 萬）。
export const INDEX_SYMBOLS = ['2330', '2317', '2454', '3711', 'YZU', 'YOUJIAN'];
export function initialCashFrom(stocks) {
 const total = stocks.filter(s => INDEX_SYMBOLS.includes(s.symbol)).reduce((sum, s) => sum + Number(s.price) * (Number(s.liquidity) || 0), 0);
 return Math.max(100000, Math.round(total / 1000));
}
export async function marketInitialCash(db) {
 const rows = (await db.prepare("SELECT symbol, price, liquidity FROM stocks WHERE symbol IN ('2330','2317','2454','3711','YZU','YOUJIAN')").all()).results;
 return initialCashFrom(rows);
}

export async function guestLogin(db, nickname) {
 await db.prepare('DELETE FROM player_sessions WHERE expires_at<=?').bind(Date.now()).run();
const GUEST_BASES=['阿財','股神','韭菜','大戶','散戶','水手','菜雞','金主','營業員','巴菲特','航海王','少年董','抄底王','當沖哥','佛系股神'];
const GUEST_PREFIXES=['少年','抄底','隔日沖','滿手','無敵','佛系','永和','信義區'];
function guestCandidate(){
  const b=GUEST_BASES[Math.floor(Math.random()*GUEST_BASES.length)];
  const p=Math.random()<0.35?GUEST_PREFIXES[Math.floor(Math.random()*GUEST_PREFIXES.length)]:'';
  return (p+b).slice(0,6);
}
 const cleanNick = (typeof nickname === 'string' && nickname.trim()) ? nickname.trim().slice(0, 6) : '';
 const baseName = cleanNick.replace(/[^a-zA-Z0-9_一-龥]/g, '');
 // 名字 = 帳號 = 密碼：輸入過名字就登入同名帳戶；不存在才開新帳戶
 if (baseName) {
  const existing = await db.prepare('SELECT account_id,username FROM player_credentials WHERE username=? AND is_guest=1').bind(baseName).first();
  if (existing) {
   const token = randomHex(32), tokenHash = await digest(token), expires = Date.now() + 7 * 86400000;
   await db.prepare('INSERT INTO player_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').bind(tokenHash, existing.account_id, expires).run();
   return { token, accountId: existing.account_id, username: existing.username };
  }
 }
 const initialCash = await marketInitialCash(db);
 let username, id;
 for (let attempt = 0; attempt < 8; attempt++) {
  if (attempt === 0 && baseName) username = baseName;
  else if (attempt === 1 && baseName) username = baseName.slice(0,4) + (1 + Math.floor(Math.random()*99));
  else if (attempt < 5) username = guestCandidate();
  else username = GUEST_BASES[Math.floor(Math.random()*GUEST_BASES.length)].slice(0,3) + (1 + Math.floor(Math.random()*99));
  const salt = randomHex(16), hash = await derive(randomHex(16), salt);
  id = await newAccountId(db);
  try {
   await db.batch([
    db.prepare('INSERT INTO accounts(id,name,initial_cash,cash) VALUES(?,?,?,?)').bind(id, username, initialCash, initialCash),
    db.prepare('INSERT INTO player_credentials(account_id,username,password_salt,password_hash,is_guest) VALUES(?,?,?,?,1)').bind(id, username, salt, hash)
   ]);
   break;
  } catch (e) { if (attempt === 7) throw e; } // username UNIQUE 碰撞時換名重試
 }
 const token = randomHex(32), tokenHash = await digest(token), expires = Date.now() + 7 * 86400000;
 await db.prepare('INSERT INTO player_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').bind(tokenHash, id, expires).run();
 return { token, accountId: id, username };
}
