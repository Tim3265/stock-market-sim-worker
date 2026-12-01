// 電玩像素風前端：純原生 JS + SVG 走勢圖，資料來自 /api/*。
// 版面：登入畫面（暱稱即可開始）→ 六檔平等網格 + 大盤指數 → 個股十檔盤口下單。

export const PAGE_HTML = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>股市模擬大戶 — PIXEL Trader</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Noto+Sans+TC:wght@400;500;700;900&display=swap" rel="stylesheet">
<style>
  :root{
    --bg:#0d0f1a; --panel:#171a2b; --panel2:#1f2338; --line:#2e3352;
    --txt:#e8ecff; --dim:#8a90b8; --green:#3ddc78; --red:#ff5470;
    --gold:#ffd23f; --blue:#4db2ff; --px:4px;
  }
  *{box-sizing:border-box; margin:0; padding:0;}
  html,body{height:100%;}
  body{
    background:var(--bg);
    background-image:
      linear-gradient(rgba(46,51,82,.25) 1px, transparent 1px),
      linear-gradient(90deg, rgba(46,51,82,.25) 1px, transparent 1px);
    background-size:32px 32px;
    color:var(--txt);
    font-family:'Noto Sans TC', system-ui, -apple-system, 'Segoe UI', sans-serif;
    font-size:14px; line-height:1.7; font-variant-numeric:tabular-nums;
  }
  .hidden{display:none !important;}
  button,input{font-family:inherit; font-size:14px;}
  button{
    background:var(--gold); color:#1a1a2e; border:0; padding:10px 14px; cursor:pointer;
    box-shadow:0 var(--px) 0 #b8860b; font-weight:bold;
  }
  button:active{transform:translateY(var(--px)); box-shadow:none;}
  button.ghost{background:var(--panel2); color:var(--txt); box-shadow:0 var(--px) 0 var(--line);}
  button.buy{background:var(--red); color:#fff; box-shadow:0 var(--px) 0 #8f2438;}
  button.sell{background:var(--green); color:#08131f; box-shadow:0 var(--px) 0 #1d7a44;}
  /* 放空、回補：外框版，和一般買賣區分 */
  button.short{background:transparent; color:var(--green); box-shadow:inset 0 0 0 2px var(--green);}
  button.cover{background:transparent; color:var(--red); box-shadow:inset 0 0 0 2px var(--red);}
  input{
    background:#0a0c16; color:var(--txt); border:2px solid var(--line); padding:10px; width:100%;
  }
  input:focus{outline:none; border-color:var(--gold);}
  .panel{background:var(--panel); border:2px solid var(--line); box-shadow:6px 6px 0 rgba(0,0,0,.45);}

  /* ===== 登入畫面 ===== */
  #login-screen{
    min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center;
    gap:24px; text-align:center; padding:24px;
  }
  #login-screen h1{font-family:'Noto Sans TC',sans-serif; font-weight:900;
    font-size:clamp(30px,8vw,52px); color:var(--gold); line-height:1.25; letter-spacing:3px;
    text-shadow:4px 4px 0 #b8860b, 8px 8px 0 rgba(0,0,0,.5);
  }
  .px-latin{font-family:'Press Start 2P',monospace; letter-spacing:1px;}
  #login-screen .sub{color:var(--dim); font-size:11px;}
  #login-box{width:min(420px,92vw); padding:24px; display:flex; flex-direction:column; gap:14px;}
  #login-box .hint{color:var(--dim); font-size:10px;}

  /* ===== 主畫面 ===== */
  header{
    display:flex; align-items:center; gap:16px; flex-wrap:wrap;
    padding:12px 16px; border-bottom:2px solid var(--line); background:var(--panel);
  }
  /* 分頁標籤 + 下單列固定在頂部 */
  .sticky-top{
    position:sticky; top:0; z-index:10;
    background:var(--bg);
    padding:10px 0; display:flex; flex-direction:column; gap:8px;
    border-bottom:2px solid var(--line);
  }
  header .logo{color:var(--gold); font-size:17px; font-weight:900; letter-spacing:1px; text-shadow:2px 2px 0 #b8860b; line-height:1; display:flex; align-items:center; gap:7px;}
  #index-chip{display:flex; align-items:center; gap:10px; padding:6px 12px; background:var(--panel2); border:2px solid var(--line); line-height:1.2;}
  #index-chip .up{color:var(--red);} #index-chip .down{color:var(--green);}
  header .spacer{flex:1;}
  #cash-chip{color:var(--green); line-height:1.2; display:flex; align-items:center; gap:6px;}
  main{max-width:1200px; margin:0 auto; padding:16px; display:flex; flex-direction:column; gap:16px;}

  nav.tabs{display:flex; gap:8px; flex-wrap:wrap;}
  nav.tabs button{background:var(--panel2); color:var(--dim); box-shadow:0 var(--px) 0 var(--line);}
  nav.tabs button.active{background:var(--blue); color:#08131f; box-shadow:0 var(--px) 0 #1d5f8f;}

  /* 六檔平等網格 */
  #stock-grid{display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:12px;}
  .stock-card{padding:14px; cursor:pointer; transition:transform .08s;}
  .stock-card:hover{transform:translate(-2px,-2px); border-color:var(--gold);}
  .stock-card .sym{color:var(--blue); font-size:10px;}
  .stock-card .name{font-size:13px; margin:4px 0;}
  .stock-card .price{font-size:18px;}
  .chg-pill{display:inline-block;margin-top:2px;padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700;color:#fff;}
  .chg-pill.up{background:var(--red);color:#fff !important;} .chg-pill.down{background:var(--green);color:#08131f !important;}
  .spark-btn{display:block;cursor:pointer;margin-top:4px;}
  .rank{display:inline-block;min-width:22px;text-align:center;padding:1px 6px;border:2px solid var(--line);font-weight:700;}
  .rank.r1{background:var(--gold);color:#14162b;border-color:#c8951a;}
  .rank.r2{background:#c8d0e8;color:#14162b;border-color:#8a90b8;}
  .rank.r3{background:#d2691e;color:#fff;border-color:#a0522d;}
  #my-rank{position:sticky;bottom:8px;margin-top:10px;padding:10px 14px;font-size:13px;}
  .stock-card .spark-btn svg{width:100%; height:48px; display:block; margin-top:8px;}
  .stock-head{display:flex; align-items:center; gap:8px; margin-bottom:6px;}
  .stock-head .nick{font-size:15px; font-weight:bold;}
  .stock-head .sym{margin-left:auto; color:var(--blue); font-size:10px;}
  .px-icon{display:inline-flex;}
  .px-icon svg{display:block; image-rendering:pixelated; shape-rendering:crispEdges;}
  /* 像素 icon 動畫幀：每個幀用 steps(1) 切換 opacity */
  @keyframes pxframe2330{0%,33.33%{opacity:1;}33.34%,66.66%{opacity:0;}66.67%,100%{opacity:0;}}
  @keyframes pxframe2317{0%,33.33%{opacity:1;}33.34%,66.66%{opacity:0;}66.67%,100%{opacity:0;}}
  @keyframes pxframe2454{0%,33.33%{opacity:1;}33.34%,66.66%{opacity:0;}66.67%,100%{opacity:0;}}
  @keyframes pxframe3711{0%,33.33%{opacity:1;}33.34%,66.66%{opacity:0;}66.67%,100%{opacity:0;}}
  @keyframes pxframeYZU{0%,33.33%{opacity:1;}33.34%,66.66%{opacity:0;}66.67%,100%{opacity:0;}}
  @keyframes pxframeYOUJIAN{0%,33.33%{opacity:1;}33.34%,66.66%{opacity:0;}66.67%,100%{opacity:0;}}
  @keyframes pxframeCOIN{0%,25%{opacity:1;}25.01%,50%{opacity:0;}50.01%,75%{opacity:0;}75.01%,100%{opacity:0;}}
  .px-anim{position:relative;display:inline-flex;}
  .px-anim>span{position:absolute;inset:0;}
  /* 環境動畫：登入游標閃爍 */
  .px-cursor{display:inline-block;width:10px;height:18px;background:var(--gold);vertical-align:-2px;margin-left:4px;animation:blink 1s steps(2) infinite;}
  @keyframes blink{50%{opacity:0;}}
  /* 環境動畫：價格變動閃爍（台股紅漲綠跌） */
  .flash-up{animation:flashUp .4s steps(3);}
  .flash-down{animation:flashDown .4s steps(3);}
  @keyframes flashUp{0%{border-color:var(--red);box-shadow:0 0 12px var(--red);}100%{border-color:var(--line);box-shadow:6px 6px 0 rgba(0,0,0,.45);}}
  @keyframes flashDown{0%{border-color:var(--green);box-shadow:0 0 12px var(--green);}100%{border-color:var(--line);box-shadow:6px 6px 0 rgba(0,0,0,.45);}}
  /* 環境動畫：底部跑馬燈 */
  .ticker-wrap{overflow:hidden;white-space:nowrap;border-top:2px solid var(--line);background:var(--panel);padding:6px 0;}
  .ticker-inner{display:inline-block;animation:ticker 20s linear infinite;}
  @keyframes ticker{0%{transform:translateX(100%);}100%{transform:translateX(-100%);}}
  #chart-modal{position:fixed; inset:0; background:rgba(4,6,14,.8); display:flex; align-items:center; justify-content:center; z-index:60;}
  #chart-modal .panel{width:min(880px,94vw); max-height:92vh; overflow:auto; padding:16px;}
  #k-canvas{width:100%; height:380px; display:block; background:#0b0e1a; border:2px solid var(--line); cursor:crosshair;}
  #k-fills-table{width:100%;}
  .stock-card.sel{border-color:var(--gold); box-shadow:6px 6px 0 rgba(0,0,0,.45), 0 0 0 2px var(--gold);}
  .stock-card .price{transition:color .6s;}
  .stock-card .price.flash-up{color:var(--red);} .stock-card .price.flash-down{color:var(--green);}
  button{transition:transform .06s, box-shadow .06s, background .12s;}
  button:active{transform:translate(0,3px); box-shadow:none !important;}
  .ghost.active{background:var(--gold); color:#1a1a2e; box-shadow:0 var(--px) 0 #8a6d1a;}
  #chart-modal .panel{animation:pop .14s ease-out;}
  @keyframes pop{from{transform:scale(.96); opacity:.4} to{transform:scale(1); opacity:1}}

  /* 個股面板 */
  #stock-detail{padding:16px; display:flex; flex-direction:column; gap:14px;}
  #stock-detail h2{font-size:16px; color:var(--gold);}
  #detail-chart{width:100%; height:180px; background:#0a0c16; border:2px solid var(--line);}
  .book-wrap{display:grid; grid-template-columns:1fr 1fr; gap:12px;}
  @media(max-width:720px){
    .book-wrap{grid-template-columns:1fr;}
    input{font-size:16px;} /* iOS 聚焦時會自動放大，字級小於 16px 會造成畫面跳動 */
    button{touch-action:manipulation;} /* 手機點擊不延遲 */
    main{padding:10px; gap:10px;}
    header{gap:8px; padding:10px 12px;}
    header .logo{font-size:14px;}
    #stock-grid{grid-template-columns:repeat(2,1fr); gap:8px;}
    .stock-card{padding:10px;}
    .stock-card .price{font-size:16px;}
    .stock-head .nick{font-size:13px;}
    nav.tabs button{padding:10px 12px; min-height:44px; font-size:13px; flex:1;}
    .panel{overflow-x:auto;}
    #chart-modal{padding:0; align-items:stretch;}
    #chart-modal .panel{width:100vw; max-height:100vh; border-left:0; border-right:0; padding:12px;}
    #k-canvas{height:auto; aspect-ratio:840/380;}
    table{font-size:12px;}
    #stock-detail{padding:12px;}
  }
  .book-col h3{font-size:11px; margin-bottom:8px; color:var(--dim);}
  .book-row{display:flex; justify-content:space-between; padding:3px 6px; font-size:11px;}
  .book-row .bid{color:var(--green);} .book-row .ask{color:var(--red);}
  .book-row .bar{height:6px; margin-top:2px;}
  .bar.bid{background:rgba(61,220,120,.35);} .bar.ask{background:rgba(255,84,112,.35);}

  #order-form{display:grid; gap:8px; padding:10px;}
  #ord-info{display:flex; flex-wrap:wrap; gap:4px 12px; align-items:center; font-size:13px;}
  #ord-sym{display:inline-flex; align-items:center; gap:6px; color:var(--gold); font-weight:bold;}
  #ord-avail{color:var(--dim);} #ord-avail b{color:var(--green); font-weight:normal;}
  .ord-inputs{display:grid; grid-template-columns:1fr 1fr; gap:8px;}
  .ord-inputs label{display:grid; gap:4px; font-size:11px; color:var(--dim);}
  #order-form input{width:100%; min-width:0;}
  /* 下單卡：先選買進／賣出／放空／回補，再按一顆大的送出鈕 */
  #trade-bar,#sheet-backdrop,.sheet-grip,#sheet-close{display:none;}
  #tb-info{flex:1; min-width:0; display:flex; align-items:center; gap:6px; font-size:13px; white-space:nowrap; overflow:hidden;}
  #trade-bar button{min-width:84px; min-height:48px;}
  #sheet-close{margin-left:auto; min-height:36px; padding:6px 12px;}
  .ord-sides{display:grid; grid-template-columns:repeat(4,1fr); gap:6px;}
  .ord-sides button{background:var(--panel2); color:var(--dim); box-shadow:none; border:2px solid var(--line); font-weight:normal;}
  .ord-sides button[aria-pressed="true"]{font-weight:bold; color:#fff;}
  .ord-sides button[data-side="BUY"][aria-pressed="true"]{background:var(--red); border-color:var(--red);}
  .ord-sides button[data-side="SELL"][aria-pressed="true"]{background:var(--green); border-color:var(--green); color:#08131f;}
  .ord-sides button[data-side="SHORT"][aria-pressed="true"]{color:var(--green); border-color:var(--green);}
  .ord-sides button[data-side="COVER"][aria-pressed="true"]{color:var(--red); border-color:var(--red);}
  .ord-quick{display:flex; gap:6px; align-items:center; flex-wrap:wrap;}
  .ord-quick button{padding:6px 12px; min-height:36px; font-size:13px;}
  #ord-max-hint{font-size:12px; color:var(--dim); margin-left:4px;}
  #ord-est{font-size:12px; color:var(--gold); min-height:16px;}
  #btn-submit{width:100%; min-height:46px; font-size:16px;}
  #ord-price:disabled{opacity:.5;}
  .book-row{width:100%; background:none; border:0; box-shadow:none; color:var(--txt); font-weight:normal; cursor:pointer; text-align:left;}
  .book-row:hover{background:var(--panel2);}
  /* 下單成功／失敗的大提示 */
  #toast{position:fixed; left:0; right:0; margin:0 auto; width:fit-content; top:12px; z-index:70; max-width:calc(100% - 32px);
    padding:12px 16px; font-size:14px; font-weight:bold; text-align:center; border-color:var(--green); color:var(--green);}
  #toast.err{border-color:var(--red); color:var(--red);}
  #toast:not(.hidden){animation:pop .16s ease-out;}
  @media(max-width:720px){
    /* 手機：下單區變成從下方滑出的下單卡，底部固定一條「賣出／買進」列（像 Robinhood、富途牛牛） */
    #trade-bar{display:flex; position:fixed; left:0; right:0; bottom:0; z-index:1; gap:8px; align-items:center;
      padding:8px 12px calc(8px + env(safe-area-inset-bottom)); background:var(--panel); border-top:2px solid var(--line);}
    body.has-bar #app{padding-bottom:84px;}
    body.has-bar #my-rank{bottom:78px;}
    #order-form{position:fixed; left:0; right:0; bottom:0; z-index:3; max-height:88vh; overflow:auto;
      padding:10px 12px calc(14px + env(safe-area-inset-bottom)); gap:10px; border-left:0; border-right:0; border-bottom:0;
      transform:translateY(105%); transition:transform .2s ease-out, visibility .2s; visibility:hidden;}
    #order-form.open{transform:none; visibility:visible;}
    #sheet-backdrop{position:fixed; inset:0; z-index:2; background:rgba(4,6,14,.6);}
    .sheet-grip{display:block; width:44px; height:5px; margin:0 auto; background:var(--line);}
    #sheet-close{display:inline-flex;}
    .ord-sides button,.ord-quick button{min-height:44px;}
    #btn-submit{min-height:52px;}
  }
  /* 市場快訊 */
  #news{padding:10px 12px; margin-bottom:10px; display:grid; gap:4px;}
  .news-head{font-size:12px; color:var(--dim);}
  button.news-item{display:flex; gap:8px; align-items:baseline; width:100%; text-align:left; background:none; border:0; box-shadow:none; padding:4px 0; color:var(--txt); font-weight:normal; font-size:13px;}
  button.news-item.old{opacity:.6; font-size:12px;}
  .news-item .tag{font-size:11px; padding:1px 6px; white-space:nowrap; font-weight:bold;}
  .news-item .tag.up{background:var(--red); color:#fff;} .news-item .tag.down{background:var(--green); color:#08131f;}
  .news-item .when{color:var(--dim); font-size:11px; margin-left:auto; white-space:nowrap; padding-left:8px;}
  #order-msg{font-size:11px; min-height:18px;}
  #order-msg.ok{color:var(--green);} #order-msg.err{color:var(--red);}

  table{width:100%; border-collapse:collapse; font-size:13px;}
  th,td{padding:6px 8px; text-align:right; border-bottom:1px solid var(--line);}
  th:first-child,td:first-child{text-align:left;}
  th{color:var(--dim);}
  .up{color:var(--red);} .down{color:var(--green);}
  .section-title{font-size:13px; color:var(--gold); margin-bottom:10px;}
  .row-actions button{padding:4px 8px; font-size:10px;}
  #broker-note{color:var(--dim); font-size:11px;}
  details summary{cursor:pointer; list-style:none;} details summary::-webkit-details-marker{display:none;} details summary::before{content:"▸ "; color:var(--gold);} details[open] summary::before{content:"▾ ";}
  footer{color:var(--dim); font-size:9px; text-align:center; padding:18px;}
</style>
</head>
<body>

<!-- 登入 -->
<div id="login-screen">
  <h1><span id="login-coin" class="px-icon" style="vertical-align:-4px"></span> 股市模擬大戶<span class="px-cursor"></span></h1>
  <div class="sub">PIXEL STOCK TRADER · 六檔虛擬市場 · 大樹證券 2.8 折</div>
  <div id="login-box" class="panel">
    <input id="nickname" maxlength="6" placeholder="輸入名字（留空隨機，最多 6 字）">
    <button id="btn-play" style="font-size:14px; padding:14px;">▶ 開始交易</button>
    <a href="/admin" style="display:block;text-align:center;padding:12px;color:var(--txt)">後台</a>
    <div class="hint">名字 = 帳號 = 密碼：輸入同一個名字就會回到同一個帳戶（留空則隨機開戶）</div>
  </div>
</div>

<!-- 主畫面 -->
<div id="app" class="hidden">
  <div id="toast" class="panel hidden" role="status" aria-live="polite"></div>
  <div id="idle-note" class="panel hidden" role="status" style="position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:50;max-width:calc(100% - 32px);padding:12px 16px;font-size:13px;text-align:center;cursor:pointer;border-color:var(--gold)">閒置超過 10 分鐘，已暫停更新行情。點任意處繼續。</div>
  <header>
    <span class="logo"><span class="px-latin" style="font-size:11px">▚▞</span>股市模擬大戶</span>
    <span id="index-chip">大盤指數 <b id="index-val">----</b> <span id="index-chg"></span></span>
    <span id="cash-chip"><span id="cash-coin" class="px-icon"></span>現金 $<span id="cash-val">-</span> <span id="frozen-val" style="color:var(--dim); font-size:11px"></span></span>
    <span class="spacer"></span>
    <span id="user-chip" style="color:var(--dim)"></span>
    <button class="ghost" id="btn-recharge">重設資金</button>
    <a href="/admin" style="display:inline-flex;align-items:center;min-height:44px;padding:0 12px;color:inherit">後台</a>
    <button class="ghost" id="btn-logout">登出</button>
  </header>
  <main>
    <div class="sticky-top">
      <nav class="tabs">
        <button data-tab="market" class="active">市場</button>
        <button data-tab="portfolio">持股資產</button>
        <button data-tab="orders">我的委託</button>
        <button data-tab="fills">市場成交</button>
        <button data-tab="leaderboard">排行榜</button>
        <button data-tab="bots">機器人</button>
      </nav>
      <div id="trade-bar"><span id="tb-info"></span><button class="sell" data-open="SELL">賣出</button><button class="buy" data-open="BUY">買進</button></div>
      <div id="sheet-backdrop"></div>
      <div id="order-form" class="panel" aria-label="下單">
        <div class="sheet-grip" aria-hidden="true"></div>
        <div id="ord-info"><span id="ord-sym"></span><span id="ord-avail"></span><button type="button" class="ghost" id="sheet-close" aria-label="關閉下單">✕</button></div>
        <div class="ord-sides">
          <button type="button" data-side="BUY" aria-pressed="true">買進</button>
          <button type="button" data-side="SELL" aria-pressed="false">賣出</button>
          <button type="button" data-side="SHORT" aria-pressed="false" title="借股票先賣，跌了再買回來賺差價（只能市價）">放空</button>
          <button type="button" data-side="COVER" aria-pressed="false" title="把放空的股票買回來還（只能市價）">回補</button>
        </div>
        <div class="ord-inputs">
          <label for="ord-shares">股數<input id="ord-shares" type="number" min="1" placeholder="要買賣幾股" inputmode="numeric" enterkeyhint="done"></label>
          <label for="ord-price">限價（選填）<input id="ord-price" type="number" step="0.01" placeholder="不填＝市價" inputmode="decimal" enterkeyhint="done"></label>
        </div>
        <div class="ord-quick"><button type="button" class="ghost" data-frac="0.25">1/4</button><button type="button" class="ghost" data-frac="0.5">1/2</button><button type="button" class="ghost" data-frac="1">全部</button><span id="ord-max-hint"></span></div>
        <div id="ord-est"></div>
        <button class="buy" id="btn-submit">買進</button>
        <span id="order-msg"></span>
      </div>
    </div>

    <section id="tab-market">
      <div id="news" class="panel"><div class="news-head">市場快訊 · 約每 5 分鐘一則，利多讓股價往上、利空往下（點消息切到那檔股票）</div><div id="events-bar"></div></div>
      <div id="stock-grid"></div>
      <div style="color:var(--dim); font-size:11px; margin:8px 2px">單擊股票卡選擇下單 · 點卡片迷你走勢或雙擊開 K 線圖（十字線＋歷史成交）</div>
      <div id="stock-detail" class="panel hidden">
        <h2 id="detail-title"></h2>
        <svg id="detail-chart" viewBox="0 0 600 180" preserveAspectRatio="none"></svg>
        <div id="detail-stats" style="display:flex; gap:18px; flex-wrap:wrap; margin:8px 0; font-size:12px"></div>
        <details open><summary style="cursor:pointer; color:var(--dim); font-size:13px; margin-bottom:8px">十檔委託簿（點價格直接帶入限價）</summary>
        <div class="book-wrap">
          <div class="book-col panel" style="padding:10px"><h3>賣出（十檔）</h3><div id="asks-rows"></div></div>
          <div class="book-col panel" style="padding:10px"><h3>買入（十檔）</h3><div id="bids-rows"></div></div>
        </div>
        </details>
      </div>
    </section>

    <section id="tab-portfolio" class="hidden">
      <div class="panel" style="padding:16px">
        <div class="section-title">資產總覽</div>
        <div id="portfolio-summary" style="display:flex; gap:24px; flex-wrap:wrap; margin-bottom:14px;"></div>
        <table id="holdings-table"><thead><tr><th>股票</th><th>持有股數</th><th>平均成本</th><th>市值</th><th>未實現損益</th></tr></thead><tbody></tbody></table>
        <div class="section-title" style="margin-top:16px">空單</div>
        <table id="shorts-table"><thead><tr><th>股票</th><th>空單股數</th><th>放空均價</th><th>現價</th><th>未實現損益</th><th>維持率</th></tr></thead><tbody></tbody></table>
        <p style="color:var(--dim); font-size:11px; margin:6px 2px 0">放空：先借股票賣出，等股價跌了再「回補」買回來還，賺中間的差價；漲了就會賠。放空時要押成交金額 90% 的保證金，連同賣出的錢一起凍結。維持率（擔保品 ÷ 現在買回要花的錢）低於 130% 會被強制回補。</p>
        <details style="margin-top:18px"><summary class="section-title" style="cursor:pointer">交易紀錄（進階） <a id="csv-link" href="/api/trades/export" onclick="event.stopPropagation()" style="color:var(--blue); font-size:11px">下載 CSV</a></summary>
        <table id="trades-table"><thead><tr><th>時間</th><th>股票</th><th>買賣</th><th>股數</th><th>價格</th><th>金額</th></tr></thead><tbody></tbody></table>
        </details>
      </div>
    </section>

    <section id="tab-orders" class="hidden">
      <div class="panel" style="padding:16px">
        <div class="section-title">進行中委託（限價單掛簿時會凍結資金/股票，成交或取消即解凍）</div>
        <table id="orders-table"><thead><tr><th>股票</th><th>買賣</th><th>類型</th><th>價格</th><th>股數</th><th>已成交</th><th>狀態</th><th></th></tr></thead><tbody></tbody></table>
      </div>
    </section>

    <section id="tab-fills" class="hidden">
      <div class="panel" style="padding:16px">
        <div class="section-title">最新市場成交</div>
        <table id="fills-table"><thead><tr><th>時間</th><th>股票</th><th>股數</th><th>價格</th><th>買方</th><th>賣方</th></tr></thead><tbody></tbody></table>
      </div>
    </section>

    <section id="tab-leaderboard" class="hidden">
      <div class="panel" style="padding:16px">
        <div class="section-title">台灣股神大戶榜（總資產，真人玩家）</div>
        <table id="lb-table"><thead><tr><th>#</th><th>玩家</th><th>總資產</th></tr></thead><tbody></tbody></table>
        <div id="my-rank" class="panel"></div>
      </div>
    </section>

    <section id="tab-bots" class="hidden">
      <div class="panel" style="padding:16px">
        <div class="section-title">機器人動向（造市商提供流動性，其餘製造趨勢與波動）</div>
        <div id="bots-wrap"></div>
      </div>
    </section>

    <div id="broker-note" class="panel" style="padding:10px 14px">手續費：大樹證券 0.1425% 打 2.8 折 = 0.0399%（向上取到 0.01）｜漲跌停 ±10%｜市價單吃不到剩餘即取消</div>
  </main>
  <div id="chart-modal" class="hidden">
    <div class="panel">
      <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px; flex-wrap:wrap">
        <span id="k-icon" class="px-icon"></span>
        <b id="k-title" style="font-size:16px"></b>
        <span style="color:var(--dim); font-size:11px">滾輪/雙指縮放 · 拖曳平移 · 點一下看十字線</span>
        <span style="flex:1"></span>
        <button class="ghost" id="k-close" style="min-height:36px">關閉 ✕</button>
      </div>
      <div style="display:flex; gap:6px; align-items:center; margin-bottom:8px; flex-wrap:wrap">
        <div id="k-modes" style="display:flex; gap:4px">
          <button class="ghost active" data-mode="line" style="padding:8px 12px; font-size:13px; min-height:36px">折線</button>
          <button class="ghost" data-mode="candle" style="padding:8px 12px; font-size:13px; min-height:36px">K 線</button>
        </div>
        <div id="k-ranges" style="display:flex; gap:4px">
          <button class="ghost active" data-range="all" style="padding:8px 12px; font-size:13px; min-height:36px">全部</button>
          <button class="ghost" data-range="4h" style="padding:8px 12px; font-size:13px; min-height:36px">4H</button>
          <button class="ghost" data-range="2h" style="padding:8px 12px; font-size:13px; min-height:36px">2H</button>
          <button class="ghost" data-range="1h" style="padding:8px 12px; font-size:13px; min-height:36px">1H</button>
        </div>
        <span style="flex:1"></span>
        <button class="ghost" id="k-zoom-out" style="padding:8px 12px; font-size:13px; min-height:36px">－</button>
        <button class="ghost" id="k-zoom-in" style="padding:8px 12px; font-size:13px; min-height:36px">＋</button>
        <button class="ghost" id="k-reset" style="padding:8px 12px; font-size:13px; min-height:36px">重置</button>
      </div>
      <canvas id="k-canvas" width="840" height="380"></canvas>
      <div id="k-info" style="color:var(--dim); font-size:12px; margin:6px 0 10px; min-height:16px">尚無資料</div>
      <details open><summary style="cursor:pointer; color:var(--dim); font-size:13px; margin-bottom:8px">最近成交紀錄（最近 20 筆）</summary>
        <table id="k-fills-table"><thead><tr><th>時間</th><th>股數</th><th>價格</th><th>金額</th><th>買方</th><th>賣方</th></tr></thead><tbody></tbody></table>
      </details>
    </div>
  </div>
  <div class="ticker-wrap"><div class="ticker-inner" id="ticker-inner"></div></div>
  <footer>股市模擬大戶 · Cloudflare Workers + D1 · 有人瀏覽時市場每 15 秒推進一輪</footer>
</div>

<script>
const $=s=>document.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
// SQLite 存 UTC 字串；這裡轉成玩家本地時間（台灣 UTC+8）。一小時內顯示相對時間，今天顯示 HH:MM:SS，跨日顯示 MM/DD HH:MM
function fmtTime(utc){
  if(!utc)return '-';
  const iso=utc.includes('T')?utc:utc.replace(' ','T');
  const d=new Date(iso.endsWith('Z')?iso:iso+'Z'); if(isNaN(d))return utc;
  const now=new Date(); const diff=(now-d)/1000;
  if(diff<15)return '剛剛';
  if(diff<60)return Math.floor(diff)+' 秒前';
  if(diff<3600)return Math.floor(diff/60)+' 分鐘前';
  const p=n=>String(n).padStart(2,'0');
  if(d.toDateString()===now.toDateString())return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
  return p(d.getMonth()+1)+'/'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
}
// 資料庫存的是 UTC（'YYYY-MM-DD HH:MM:SS'）。畫面一律換成玩家手機的當地時間（台灣 +8）。
function localStamp(utc){
  const d=new Date(String(utc).replace(' ','T')+(String(utc).endsWith('Z')?'':'Z')); if(isNaN(d))return String(utc);
  const p=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
}
const pct=(a,b)=>b?((a-b)/b*100):0;
let state=null, selected='2330', tab='market', timer=null, prevPrices={};

function sparkline(points,w,h,color){
  if(!points||points.length<2)return '';
  const vals=points.map(p=>Number(p.price));
  const min=Math.min(...vals),max=Math.max(...vals),span=(max-min)||1;
  const step=w/(vals.length-1);
  const pts=vals.map((v,i)=>((i*step).toFixed(1))+','+((h-4-((v-min)/span)*(h-8))).toFixed(1));
  const last=pts[pts.length-1].split(',');
  return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'
    +'<polygon points="0,'+(h-2)+' '+pts.join(' ')+' '+w+','+(h-2)+'" fill="'+color+'" opacity="0.15"/>'
    +'<polyline points="'+pts.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2"/>'
    +'<circle cx="'+Math.min(w-3,Number(last[0]))+'" cy="'+last[1]+'" r="3" fill="'+color+'"/></svg>';
}

async function api(path,opts){
  const r=await fetch(path,opts);
  if(path==='/api/trades/export')return r;
  return r.json();
}

async function login(){
  const nickname=$('#nickname').value.trim();
  const r=await api('/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nickname})});
  if(r.ok){$('#login-screen').classList.add('hidden');$('#app').classList.remove('hidden');start();}
}

$('#btn-play').onclick=login;
$('#nickname').addEventListener('keydown',e=>{if(e.key==='Enter')login();});

// 閒置 10 分鐘（沒有點擊、打字、捲動）就暫停更新行情：
// 開著分頁沒人看時，市場也不會一直推進、消耗資料庫每日免費額度。點任意處就恢復。
const IDLE_MS=10*60000;
let lastActive=Date.now(),idlePaused=false;
function wake(){lastActive=Date.now();if(idlePaused){idlePaused=false;$('#idle-note').classList.add('hidden');clearTimeout(timer);poll();}}
['pointerdown','keydown','wheel','touchstart'].forEach(ev=>addEventListener(ev,wake,{passive:true,capture:true}));
function tick(){
  if(document.hidden){timer=setTimeout(tick,1000);return;}
  if(Date.now()-lastActive>IDLE_MS){idlePaused=true;$('#idle-note').classList.remove('hidden');return;}
  poll();
}
// ---- 像素風 icon v2：16x16 字格，每個字元對應一種顏色，含動畫幀 ----
// 台股慣例：紅漲綠跌。RED=#ff5470 (up), GREEN=#3ddc78 (down)
const PX_PAL={K:'#14162b',k:'#3a3f5c',w:'#f4f7ff',g:'#8a90b8',G:'#c8d0e8',Y:'#ffd23f',y:'#c8951a',O:'#ff9f2e',o:'#d2691e',R:'#ff5470',r:'#c22434',E:'#3ddc78',e:'#1d9e52',B:'#4db2ff',b:'#1e5aa8',D:'#2b3a67',d:'#16204a',C:'#4dd0e1',P:'#b388ff',M:'#ff8a65'};
// 每檔股票的基礎幀（frame 0）+ 動畫幀（frame 1..n）
const PX_ICONS={
 '2330':{pal:{K:'#14162b',D:'#2b3a67',G:'#c8d0e8',Y:'#ffd23f',w:'#f4f7ff'},frames:[
  ['................','....KKKKKKKK....','..KKDDDDDDDDKK..','.KYDDDDDDDDDDYK.','KYKDDKKKKKKDDKYK','KYKDDKGGGGKDDKYK','KYKDDKGGGGKDDKYK','KYKDDKGGGGKDDKYK','KYKDDKGGGGKDDKYK','KYKDDKKKKKKDDKYK','.KYDDDDDDDDDDYK.','..KKDDDDDDDDKK..','....KKKKKKKK....','................','................','................'],
  ['................','....KKKKKKKK....','..KKDDDDDDDDKK..','.KYDDDDDDDDDDYK.','KYKDDKKKKKKDDKYK','KYKDDKwwwwKDDKYK','KYKDDKwwwwKDDKYK','KYKDDKwwwwKDDKYK','KYKDDKwwwwKDDKYK','KYKDDKKKKKKDDKYK','.KYDDDDDDDDDDYK.','..KKDDDDDDDDKK..','....KKKKKKKK....','................','................','................'],
  ['................','....KKKKKKKK....','..KKDDDDDDDDKK..','.KYDDDDDDDDDDYK.','wYKDDKKKKKKDDKYw','wYKDDKGGGGKDDKYw','wYKDDKGGGGKDDKYw','wYKDDKGGGGKDDKYw','wYKDDKGGGGKDDKYw','wYKDDKKKKKKDDKYw','.KYDDDDDDDDDDYK.','..KKDDDDDDDDKK..','....KKKKKKKK....','................','................','................']]},
 '2317':{pal:{R:'#ff5470',r:'#c22434',w:'#f4f7ff'},frames:[
  ['................','................','................','................','................','..RRR...RRR.....','.RwRRR.RwRRR....','RRRRRRRRRRRRRR..','.rrrrrrrrrrrr...','..RRR...RRR.....','.RwRRR.RwRRR....','RRRRRRRRRRRRRR..','.rrrrrrrrrrrr...','................','................','................'],
  ['................','................','................','................','................','...RRR...RRR....','..RwRRR.RwRRR...','.RRRRRRRRRRRRRR.','..rrrrrrrrrrrr..','...RRR...RRR....','..RwRRR.RwRRR...','.RRRRRRRRRRRRRR.','..rrrrrrrrrrrr..','................','................','................'],
  ['................','................','................','................','................','.RRR...RRR......','RwRRR.RwRRR.....','RRRRRRRRRRRRR...','rrrrrrrrrrrr....','.RRR...RRR......','RwRRR.RwRRR.....','RRRRRRRRRRRRR...','rrrrrrrrrrrr....','................','................','................']]},
 '2454':{pal:{Y:'#ffd23f',K:'#14162b',C:'#4dd0e1',w:'#f4f7ff'},frames:[
  ['................','................','.YY..........YY.','.YYY........YYY.','.YYYY......YYYY.','.YYKYY....YYKYY.','.YYKKYY..YYKKYY.','.YYKYYYYYYKYY...','.YYKKKKKKKKYY...','.YY..........YY.','.YY..........YY.','.YY..........YY.','.YY..........YY.','.CC..........CC.','................','................'],
  ['................','................','.YY..........YY.','.YYY........YYY.','.YYYY......YYYY.','.YYKYY....YYKYY.','.YYKKYY..YYKKYY.','.YYKYYYwwYKYY...','.YYKKKKKKKKYY...','.YY..........YY.','.YY..........YY.','.YY..........YY.','.YY..........YY.','.CC..........CC.','................','................'],
  ['................','................','.YY..........YY.','.YYY........YYY.','.YYYY......YYYY.','.YYKYY....YYKYY.','.YYKKYY..YYKKYY.','.YYKYYYYYYKYY...','.YYKKKKKKKKYY...','.YY..........YY.','.YY..........YY.','.YY..........YY.','.YY..........YY.','.ww..........ww.','................','................']]},
 '3711':{pal:{O:'#ff9f2e',Y:'#ffd23f',m:'#c8d0e8',w:'#f4f7ff',b:'#1e5aa8',B:'#4db2ff',K:'#14162b'},frames:[
  ['................','...O.O....mm....','..OYYYO..mwwm...','.OYYYYYOm.mwwm..','..OYYYO..mmmm...','...O.O....mm....','................','................','..bb..bb..bb....','bbbbbbbbbbbbbb..','.bb..bb..bb..bb.','bbbbbbbbbbbbbb..','.bb..bb..bb..bb.','................','................','................'],
  ['................','...Y.Y....mm....','..OYYYO..mwwm...','.OYYYYYOm.mwwm..','..OYYYO..mmmm...','...Y.Y....mm....','................','................','...bb..bb..bb...','.bbbbbbbbbbbbbb.','..bb..bb..bb..bb','.bbbbbbbbbbbbbb.','..bb..bb..bb..bb','................','................','................'],
  ['................','...O.O....ww....','..OYYYO..mwwm...','.OYYYYYOm.mwwm..','..OYYYO..mwww...','...O.O....ww....','................','................','..bb..bb..bb....','bbbbbbbbbbbbbb..','.bb..bb..bb..bb.','bbbbbbbbbbbbbb..','.bb..bb..bb..bb.','................','................','................']]},
 'YZU':{pal:{B:'#4db2ff',w:'#f4f7ff'},frames:[
  ['................','BB..............','BwB.............','.BB.............','..BBB....B......','...BBBB.BBB.....','....BBBBBBBB....','.....BBBBBBwB...','......BBBBBBB...','.......BBBBB....','........BBB.....','.........B......','................','................','................','................'],
  ['BB..............','BwB.............','.BB.............','..BBB....B......','...BBBB.BBB.....','....BBBBBBBB....','.....BBBBBBwB...','......BBBBBBB...','.......BBBBB....','........BBB.....','.........B......','................','................','................','................','................'],
  ['................','................','BB..............','BwB.............','.BB.............','..BBB....B......','...BBBB.BBB.....','....BBBBBBBB....','.....BBBBBBwB...','......BBBBBBB...','.......BBBBB....','........BBB.....','.........B......','................','................','................']]},
 'YOUJIAN':{pal:{K:'#14162b',G:'#c8d0e8',w:'#f4f7ff',R:'#ff5470'},frames:[
  ['................','.......KK.......','.......KK.......','....KKKKKK......','..KKGGGGGGKK....','.KGGGGGGGGGGK...','.KGGKwwKGGGGK...','.KGGKwwKGGGGK...','.KGGKKKKGGGGK...','.KGGGGGGGGGGK...','.KGGGGGGGGGGK...','.KGGGGGGGGGGK...','..KKGGGGGGKK....','....KKKKKK......','................','................'],
  ['................','.......KK.......','.......KK.......','....KKKKKK......','..KKGGGGGGKK....','.KGGGGGGGGGGK...','.KGGKwwKGGGGK...','.KGGKwwKGGGGK...','.KGGKKKKGGGGK...','.KGGGGGGGGGGK...','.KGGGGGGGGGGK...','.KGGGGGGGGGGK...','..KKGGGGGGKK....','....KKKKKK......','................','................'],
  ['................','.......KK.......','.......KK.......','....KKKKKK......','..KKGGGGGGKK....','.KGGGGGGGGGGK...','.KGGKRRKGGGGK...','.KGGKRRKGGGGK...','.KGGKKKKGGGGK...','.KGGGGGGGGGGK...','.KGGGGGGGGGGK...','.KGGGGGGGGGGK...','..KKGGGGGGKK....','....KKKKKK......','................','................']]},
 COIN:{pal:{K:'#14162b',Y:'#ffd23f',y:'#c8951a',w:'#f4f7ff'},frames:[
  ['................','................','....KKKKKK......','..KYYYYYYYK.....','.KYYKYYKYYYK....','KYYKYYKKYYYK....','KYYKYYYYYYYK....','KYYKKYYKKYYK....','KYYKYYYYYYYK....','KYYKYYKKYYYK....','.KYYKYYKYYYK....','..KYYYYYYYK.....','....KKKKKK......','................','................','................'],
  ['................','................','......KK........','.....KYYK.......','....KYYYK.......','....KYYYK.......','....KYYYK.......','....KYYYK.......','....KYYYK.......','....KYYYK.......','....KYYYK.......','.....KYYK.......','......KK........','................','................','................'],
  ['................','................','....KKKKKK......','..KYYYYYYYK.....','.KYYYYYYYYYK....','KYYYYYYYYYYYK...','KYYYYYYYYYYYK...','KYYYYYYYYYYYK...','KYYYYYYYYYYYK...','KYYYYYYYYYYYK...','.KYYYYYYYYYK....','..KYYYYYYYK.....','....KKKKKK......','................','................','................'],
  ['................','................','........KK......','.......KYYK.....','.......KYYYK....','.......KYYYK....','.......KYYYK....','.......KYYYK....','.......KYYYK....','.......KYYYK....','.......KYYYK....','.......KYYK.....','........KK......','................','................','................']]}
};
// 渲染單幀 SVG。frameIdx 省略時回傳基礎幀。
function pxIcon(name,size,frameIdx){
  const def=PX_ICONS[name]||PX_ICONS.COIN;
  const frames=def.frames||[def];
  const grid=(frames[frameIdx||0]||frames[0]).map(r=>r.padEnd(16,'.'));
  const pal=def.pal||PX_PAL;
  const cell=size/16; let rects='';
  grid.forEach((row,y)=>{for(let x=0;x<16;x++){const col=pal[row[x]];if(col)rects+='<rect x="'+(x*cell).toFixed(2)+'" y="'+(y*cell).toFixed(2)+'" width="'+cell.toFixed(2)+'" height="'+cell.toFixed(2)+'" fill="'+col+'"/>';}});
  return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges" style="image-rendering:pixelated">'+rects+'</svg>';
}
// 動畫版 icon：用 CSS steps() 循環播放所有幀。回傳包一層 span + 內嵌 style。
// 平常只畫靜止的第一幀；被點到、選中的才會動（像舊版寶可夢隊伍選單裡被選中的那隻）。
function pxIconAnim(name,size,active=true){
  if(!active)return '<span style="position:relative;display:inline-flex;width:'+size+'px;height:'+size+'px">'+pxIcon(name,size,0)+'</span>';
  const def=PX_ICONS[name]||PX_ICONS.COIN;
  const n=def.frames.length;
  const dur=(n*0.18).toFixed(2);
  // 多個 absolutely 疊放的 svg + CSS animation 控制顯示哪一幀；delay 用 -(n-i)*0.18 讓幀正向播放
  let layers='';
  def.frames.forEach((_,i)=>{
    const delay=(i===0?0:-(n-i)*0.18).toFixed(2);
    layers+='<span style="position:absolute;inset:0;animation:pxframe'+name+' '+dur+'s steps(1) infinite;animation-delay:'+delay+'s;opacity:'+(i===0?1:0)+'" class="pxlayer">'+pxIcon(name,size,i)+'</span>';
  });
  return '<span style="position:relative;display:inline-flex;width:'+size+'px;height:'+size+'px">'+layers+'</span>';
}
const PX_NAMES={'2330':'台積電 GG 晶圓','2317':'鴻海 紅海','2454':'聯發科 發哥','3711':'日月光投控 日月潭','YZU':'元智大學 元智AI海豚','YOUJIAN':'右鍵 滑鼠'};

// ---- 走勢圖（雙擊股票卡開啟）：折線/K線切換、縮放平移、時間範圍、十字線 ----
let kCandles=[], kHover=-1, kMouseY=null, kLayout=null, kReq=0, kDrag=null;
let kMode='line', kStart=0, kCount=0, kRange='all';
function buildCandles(history,fills){
  const cs=history.map((p,i)=>({t:p.created_at,open:i?Number(history[i-1].price):Number(p.price),close:Number(p.price),high:0,low:0}));
  cs.forEach(c=>{c.high=Math.max(c.open,c.close);c.low=Math.min(c.open,c.close);});
  for(const f of fills||[]){let idx=-1;for(let i=0;i<cs.length;i++){if(cs[i].t<=f.created_at)idx=i;else break;}if(idx>=0){cs[idx].high=Math.max(cs[idx].high,Number(f.price));cs[idx].low=Math.min(cs[idx].low,Number(f.price));}}
  return cs;
}
async function openChart(sym){
  const req=++kReq;
  selected=sym; render();
  const s=(state.stocks||[]).find(x=>x.symbol===sym);
  $('#k-icon').innerHTML=pxIcon(sym,28);
  const kn=s?(s.nickname&&s.nickname!==s.name?s.nickname+' '+s.name:s.name):sym;
  $('#k-title').textContent=kn+' '+sym+' 走勢';
  if($('#chart-modal').classList.contains('hidden'))history.pushState({tab,chart:true},'');
  $('#chart-modal').classList.remove('hidden');
  document.body.style.overflow='hidden';
  $('#k-info').textContent='載入中…';
  const cv0=$('#k-canvas'); const dpr0=window.devicePixelRatio||1; cv0.width=840*dpr0; cv0.height=380*dpr0;
  const h=await api('/api/history?symbol='+encodeURIComponent(sym));
  if(req!==kReq)return;
  if(!h||!h.ok){$('#k-info').textContent='載入失敗';return;}
  kCandles=buildCandles(h.history,h.fills||[]); kHover=-1; kMouseY=null; kDrag=null;
  setRange(kRange);
  $('#k-fills-table tbody').innerHTML=(h.fills||[]).map(f=>'<tr><td>'+fmtTime(f.created_at)+'</td><td>'+f.shares+'</td><td>$'+fmt(f.price)+'</td><td>$'+fmt(f.amount)+'</td><td>'+esc(f.buyer_name)+'</td><td>'+esc(f.seller_name)+'</td></tr>').join('')||'<tr><td colspan="6" style="color:var(--dim)">尚無成交</td></tr>';
  drawChart();
}
function closeChart(fromBack){
  if($('#chart-modal').classList.contains('hidden'))return;
  $('#chart-modal').classList.add('hidden'); document.body.style.overflow='';
  // 用畫面上的關閉鈕關掉時，順便退掉開圖時加的那一步瀏覽紀錄，返回鍵才不會多按一次
  if(!fromBack&&history.state&&history.state.chart)history.back();
}
function fmtTickUTC(ms){return new Date(ms).toISOString().slice(0,19).replace('T',' ');}
function setRange(r){
  kRange=r;
  document.querySelectorAll('#k-ranges button').forEach(b=>b.classList.toggle('active',b.dataset.range===r));
  const n=kCandles.length; if(!n){kStart=0;kCount=0;return;}
  if(r==='all'){kStart=0;kCount=n;clampView();drawChart();return;}
  const hours={'4h':4,'2h':2,'1h':1}[r]; if(hours==null){kStart=0;kCount=n;clampView();drawChart();return;}
  const lastMs=Date.parse(kCandles[n-1].t.replace(' ','T')+'Z');
  const cutoff=fmtTickUTC(lastMs-hours*3600e3);
  let start=0; for(let i=0;i<n;i++){if(kCandles[i].t>=cutoff){start=i;break;}}
  kStart=start; kCount=n-start; clampView(); drawChart();
}
function clampView(){
  const n=kCandles.length; if(!n)return;
  kCount=Math.max(Math.min(8,n),Math.min(kCount,n));
  kStart=Math.max(0,Math.min(kStart,n-kCount));
}
function zoomAt(factor){
  const n=kCandles.length; if(!n)return;
  const center=kStart+kCount/2;
  kCount=Math.round(kCount*factor);
  kStart=Math.round(center-kCount/2);
  clampView(); drawChart();
}
function drawChart(){
  const cv=$('#k-canvas'); const dpr=window.devicePixelRatio||1;
  const W=840,H=380;
  const ctx=cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0);
  const cw=W,ch=H; ctx.clearRect(0,0,cw,ch);
  ctx.fillStyle='#0b0e1a'; ctx.fillRect(0,0,cw,ch);
  const L=8,R=58,T=12,B=22,pw=cw-L-R,ph=ch-T-B;
  const n=kCandles.length;
  if(!n){$('#k-info').textContent='尚無價格資料';kLayout=null;return;}
  clampView();
  const vis=kCandles.slice(kStart,kStart+kCount), m=vis.length;
  let min=Infinity,max=-Infinity;
  vis.forEach(c=>{min=Math.min(min,kMode!=='candle'?c.close:c.low);max=Math.max(max,kMode!=='candle'?c.close:c.high);});
  const pad=(max-min)*0.08||1; min-=pad; max+=pad;
  const y=v=>T+(1-(v-min)/(max-min))*ph;
  const step=pw/m, bw=Math.min(28,Math.max(2,step*0.62));
  kLayout={L,T,step,pw,ph,min,max,cw,ch};
  const X=i=>L+(i-kStart)*step+step/2;
  ctx.strokeStyle='#1c2340'; ctx.fillStyle='#8a90b8'; ctx.font='10px monospace'; ctx.textAlign='left';
  for(let i=0;i<=4;i++){const v=min+(max-min)*i/4,gy=y(v);ctx.beginPath();ctx.moveTo(L,gy);ctx.lineTo(L+pw,gy);ctx.stroke();ctx.fillText('$'+fmt(v),L+pw+6,gy+3);}
  if(kMode==='candle'){
    vis.forEach((c,i)=>{
      const x=X(kStart+i), up=c.close>=c.open, col=up?'#ff5470':'#3ddc78';
      ctx.strokeStyle=col; ctx.fillStyle=col; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(x,y(c.high)); ctx.lineTo(x,y(c.low)); ctx.stroke();
      const y1=y(Math.max(c.open,c.close)), y2=y(Math.min(c.open,c.close));
      ctx.fillRect(x-bw/2,Math.min(y1,y2),bw,Math.max(1,Math.abs(y2-y1)));
    });
  } else {
    const up=vis[m-1].close>=vis[0].close, col=up?'#ff5470':'#3ddc78';
    const pts=vis.map((c,i)=>X(kStart+i)+','+y(c.close));
    ctx.beginPath(); ctx.moveTo(X(kStart),T+ph); ctx.lineTo(X(kStart),y(vis[0].close));
    pts.forEach(p=>{const a=p.split(',');ctx.lineTo(Number(a[0]),Number(a[1]));});
    ctx.lineTo(X(kStart+m-1),T+ph); ctx.closePath();
    ctx.fillStyle=col; ctx.globalAlpha=0.15; ctx.fill(); ctx.globalAlpha=1;
    ctx.beginPath();
    pts.forEach((p,i)=>{const a=p.split(',');if(i===0)ctx.moveTo(Number(a[0]),Number(a[1]));else ctx.lineTo(Number(a[0]),Number(a[1]));});
    ctx.strokeStyle=col; ctx.lineWidth=2; ctx.stroke();
    const last=pts[m-1].split(',');
    ctx.beginPath(); ctx.arc(Number(last[0]),Number(last[1]),3,0,7); ctx.fillStyle=col; ctx.fill();
  }
  // MA5
  ctx.strokeStyle='#ffd23f'; ctx.lineWidth=1.5; ctx.beginPath();
  let started=false;
  vis.forEach((c,i)=>{const gi=kStart+i; if(gi<4)return; const ma=kCandles.slice(gi-4,gi+1).reduce((s,x)=>s+x.close,0)/5; const x=X(gi); if(!started){ctx.moveTo(x,y(ma));started=true;}else ctx.lineTo(x,y(ma));});
  ctx.stroke();
  // 現價虛線
  const last=vis[m-1].close, ly=y(last);
  ctx.strokeStyle='rgba(232,236,245,.5)'; ctx.setLineDash([4,4]); ctx.beginPath(); ctx.moveTo(L,ly); ctx.lineTo(L+pw,ly); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle='#e8ecf5'; ctx.fillText('$'+fmt(last),L+pw+6,ly+3);
  ctx.fillStyle='#8a90b8'; ctx.textAlign='center';
  const every=Math.max(1,Math.floor(m/8));
  for(let i=0;i<m;i+=every){ctx.fillText(localStamp(vis[i].t).slice(11,16),X(kStart+i),ch-6);}
  // 十字線
  if(kHover>=kStart&&kHover<kStart+kCount&&kHover<n){
    const c=kCandles[kHover], x=X(kHover);
    ctx.strokeStyle='rgba(232,236,245,.35)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(x,T); ctx.lineTo(x,T+ph); ctx.stroke();
    if(kMouseY!=null){ctx.beginPath(); ctx.moveTo(L,kMouseY); ctx.lineTo(L+pw,kMouseY); ctx.stroke();
      const pv=min+(1-(kMouseY-T)/ph)*(max-min); ctx.fillStyle='#e8ecf5'; ctx.textAlign='left'; ctx.fillText('$'+fmt(pv),L+pw+6,kMouseY+3);}
    $('#k-info').innerHTML=localStamp(c.t)+'　開 <b>$'+fmt(c.open)+'</b>　高 <b>$'+fmt(c.high)+'</b>　低 <b>$'+fmt(c.low)+'</b>　收 <b style="color:'+(c.close>=c.open?'#ff5470':'#3ddc78')+'">$'+fmt(c.close)+'</b>';
  } else {
    $('#k-info').textContent=(kMode==='candle'?'K 線':'折線')+'｜ 顯示 '+kStart+'~'+(kStart+kCount-1)+' / 共 '+n+' 根（每根 = 15 秒 tick）｜ 滾輪縮放、拖曳平移、移動游標看十字線';
  }
}
function bindChart(){
  const cv=$('#k-canvas');
  document.querySelectorAll('#k-modes button').forEach(b=>b.onclick=()=>{kMode=b.dataset.mode;document.querySelectorAll('#k-modes button').forEach(x=>x.classList.toggle('active',x===b));drawChart();});
  document.querySelectorAll('#k-ranges button').forEach(b=>b.onclick=()=>setRange(b.dataset.range));
  $('#k-zoom-in').onclick=()=>zoomAt(0.75);
  $('#k-zoom-out').onclick=()=>zoomAt(1.33);
  $('#k-reset').onclick=()=>setRange(kRange);
  cv.addEventListener('wheel',e=>{e.preventDefault();zoomAt(e.deltaY<0?0.8:1.25);},{passive:false});
  cv.addEventListener('mousedown',e=>{const r=cv.getBoundingClientRect();kDrag={x:(e.clientX-r.left)*(840/r.width),start:kStart};});
  cv.addEventListener('mousemove',e=>{const r=cv.getBoundingClientRect(); if(!kLayout)return; const x=(e.clientX-r.left)*(840/r.width), yy=(e.clientY-r.top)*(380/r.height); if(kDrag){kStart=kDrag.start-Math.round((x-kDrag.x)/kLayout.step); clampView(); kHover=-1; drawChart(); return;} const i=Math.floor((x-kLayout.L)/kLayout.step)+kStart; kHover=(i>=kStart&&i<kStart+kCount)?i:-1; kMouseY=Math.max(kLayout.T,Math.min(kLayout.T+kLayout.ph,yy)); drawChart();});
  window.addEventListener('mouseup',()=>{kDrag=null;});
  let kTouch=null;
  cv.addEventListener('touchstart',e=>{e.preventDefault();const r=cv.getBoundingClientRect();
    if(e.touches.length===2){kTouch={pinch:Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY)};kDrag=null;return;}
    kTouch={x:(e.touches[0].clientX-r.left)*(840/r.width),moved:false};kDrag={x:kTouch.x,start:kStart};
  },{passive:false});
  cv.addEventListener('touchmove',e=>{e.preventDefault();if(!kLayout)return;const r=cv.getBoundingClientRect();
    if(e.touches.length===2&&kTouch&&kTouch.pinch){const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);if(Math.abs(d-kTouch.pinch)>2){zoomAt(kTouch.pinch/d);kTouch.pinch=d;}return;}
    if(e.touches.length===1&&kDrag&&kTouch){const x=(e.touches[0].clientX-r.left)*(840/r.width);if(Math.abs(x-kTouch.x)>8)kTouch.moved=true;kStart=kDrag.start-Math.round((x-kDrag.x)/kLayout.step);clampView();kHover=-1;drawChart();}
  },{passive:false});
  cv.addEventListener('touchend',e=>{if(kTouch&&!kTouch.moved&&!kTouch.pinch&&kLayout){const t=e.changedTouches[0];const r=cv.getBoundingClientRect();const x=(t.clientX-r.left)*(840/r.width),yy=(t.clientY-r.top)*(380/r.height);const i=Math.floor((x-kLayout.L)/kLayout.step)+kStart;kHover=(i>=kStart&&i<kStart+kCount&&i<kCandles.length)?i:-1;kMouseY=Math.max(kLayout.T,Math.min(kLayout.T+kLayout.ph,yy));drawChart();}kTouch=null;kDrag=null;});
  cv.addEventListener('touchcancel',()=>{kTouch=null;kDrag=null;});
  cv.addEventListener('mouseleave',()=>{kHover=-1;kMouseY=null;kDrag=null;drawChart();});
  $('#k-close').onclick=()=>closeChart();
  $('#chart-modal').addEventListener('click',e=>{if(e.target.id==='chart-modal')closeChart();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeChart();});
}

async function poll(){ clearTimeout(timer);
  try{
    state=await api('/api/live?symbol='+selected+(tab==='market'?'&light=1':''));
    render();
  }catch(e){/* 單次失敗不讓輪詢鏈斷掉 */}
  timer=setTimeout(tick,(state&&state.pollMs)||5000);
}

document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(idlePaused)return;lastActive=Date.now();clearTimeout(timer);poll();}});
let started=false;
function start(){ if(started)return; started=true;
  $('#cash-coin').innerHTML=pxIcon('COIN',16);
  bindChart();
  $('#btn-logout').onclick=async()=>{await api('/api/auth/logout',{method:'POST'});location.reload();};
  $('#btn-recharge').onclick=async()=>{
    if(!confirm('重設資金會直接清空所有持股（不會換成現金）並取消所有委託，現金回到起始金額重新開始。確定要重設嗎？'))return;
    const msg=$('#order-msg');
    try{const r=await api('/api/account/recharge',{method:'POST'});msg.className=r.ok?'ok':'err';msg.textContent=r.ok?r.message:(r.message||'重設失敗');}
    catch(e){msg.className='err';msg.textContent='重設失敗，請稍後再試';}
    poll();
  };
  $('#btn-submit').onclick=()=>place(SIDES[ordSide][0],SIDES[ordSide][1]);
  document.querySelectorAll('.ord-sides button').forEach(b=>b.onclick=()=>setSide(b.dataset.side));
  document.querySelectorAll('#trade-bar [data-open]').forEach(b=>b.onclick=()=>{$('#ord-price').value='';openSheet(b.dataset.open);});
  ['#ord-shares','#ord-price'].forEach(id=>$(id).addEventListener('keydown',e=>{if(e.key==='Enter')e.target.blur();}));
  // Opus S3：下單卡開著時轉橫向變成桌機版面，收起下單卡，不然畫面會鎖住不能捲
  matchMedia('(max-width:720px)').addEventListener('change',e=>{if(!e.matches)closeSheet();});
  $('#sheet-backdrop').onclick=()=>closeSheet();$('#sheet-close').onclick=()=>closeSheet();
  $('#toast').onclick=()=>$('#toast').classList.add('hidden');
  // 1/4、1/2、全部：依目前方向能下的最多股數
  document.querySelectorAll('.ord-quick button').forEach(b=>b.onclick=()=>{const n=Math.floor(ordMax*Number(b.dataset.frac));$('#ord-shares').value=Math.max(ordMax>0?1:0,n)||'';updateEst();});
  // 委託簿：點賣單價格＝用這個價格買進，點買單價格＝用這個價格賣出
  ['#asks-rows','#bids-rows'].forEach(id=>$(id).addEventListener('click',e=>{const r=e.target.closest('.book-row');if(!r)return;
    setSide(r.dataset.side);$('#ord-price').value=r.dataset.price;updateEst();openSheet();}));
  document.body.classList.add('has-bar');
  setSide('BUY');
  $('#ord-shares').addEventListener('input',updateEst);
  $('#ord-price').addEventListener('input',updateEst);
  // 分頁像手機 App：從「市場」切到其他分頁會留一步紀錄，按返回回到市場；在市場再按返回才離開網站。
  const st0=history.state;
  document.querySelectorAll('nav.tabs button').forEach(b=>b.onclick=()=>{
    const t=b.dataset.tab;if(t===tab)return;
    if(t==='market'&&history.state&&history.state.tab!=='market'){history.back();return;}
    if(tab==='market')history.pushState({tab:t},'');else history.replaceState({tab:t},'');
    showTab(t);
  });
  addEventListener('popstate',e=>{
    const st=e.state||{tab:'market'};
    if(!st.chart)closeChart(true);
    if(!st.sheet)closeSheet(true);
    if(st.tab&&st.tab!==tab)showTab(st.tab);
  });
  // 重新整理：沿用原本的分頁（下面已有「市場」那筆紀錄，按一次返回就回市場）。
  // K 線開著時重新整理，圖已關閉，直接退回下面那筆紀錄，返回鍵才不會要按兩次。
  if(st0&&(st0.chart||st0.sheet))history.back();
  else if(st0&&st0.tab){if(st0.tab!=='market')showTab(st0.tab,true);}
  else history.replaceState({tab:'market'},'');
  poll();
}

function showTab(t,noPoll){
  tab=t;
  document.querySelectorAll('nav.tabs button').forEach(x=>x.classList.toggle('active',x.dataset.tab===t));
  ['market','portfolio','orders','fills','leaderboard','bots'].forEach(x=>$('#tab-'+x).classList.toggle('hidden',x!==t));
  render();
  if(!noPoll)poll(); // 切換分頁立刻抓一次完整資料，避免空白一個週期
}
function render(){
  if(!state)return;
  $('#user-chip').textContent=state.username||'';
  $('#cash-val').textContent=fmt(state.account?state.account.cash:0);
  const fv=$('#frozen-val');
  const fz=state.account?Number(state.account.frozen_cash||0):0;
  fv.textContent=fz>0?('（凍結 $'+fmt(fz)+'）'):'';
  if(state.index!=null){
    $('#index-val').textContent=fmt(state.index);
    const h=state.indexHistory;
    const chgEl=$('#index-chg');
    if(h&&h.length>1){
      const c=pct(state.index,state.indexBase??h[0].price);
      chgEl.textContent=(c>=0?'+':'')+c.toFixed(2)+'%';
      chgEl.className=c>=0?'up':'down';
    }
  }
  renderMarket();
  if(state.trades!==undefined)renderPortfolio();
  if(state.orders!==undefined)renderOrders();
  if(state.fills!==undefined)renderFills();
  if(tab==='leaderboard')renderLeaderboard();
  if(tab==='bots')renderBots();
}

function renderMarket(){
  const ev=$('#events-bar');
  if(ev){
    ev.innerHTML=(state.events||[]).map((e,i)=>{const up=Number(e.impact)>=0;return '<button type="button" class="news-item'+(i?' old':'')+'" data-sym="'+esc(e.symbol)+'"><span class="tag '+(up?'up':'down')+'">'+(up?'利多 +':'利空 ')+Math.round(Number(e.impact)*100)+'%</span><span><b>'+esc(e.nickname||e.name||e.symbol)+'</b> '+esc(e.title)+'</span><span class="when">'+fmtTime(e.created_at)+'</span></button>';}).join('')||'<span style="color:var(--dim); font-size:12px">還沒有快訊。市場推進一陣子後就會出現第一則。</span>';
    ev.querySelectorAll('.news-item').forEach(b=>b.onclick=()=>{selected=b.dataset.sym;render();poll();});
  }
  const grid=$('#stock-grid');
  grid.innerHTML=state.stocks.map(s=>{
    const hist=state.histories[s.symbol]||[];
    const vals=hist.map(p=>Number(p.price));
    const chg=pct(s.price,s.ref_price);
    const cls=chg>=0?'up':'down';
    const color=chg>=0?'var(--red)':'var(--green)';
    const prev=prevPrices[s.symbol]; let flash='';
    if(prev!=null&&prev!==s.price)flash=s.price>prev?' flash-up':' flash-down';
    prevPrices[s.symbol]=s.price;
    return '<div class="stock-card panel'+(s.symbol===selected?' sel':'')+flash+'" data-sym="'+esc(s.symbol)+'" title="單擊選擇下單 · 點迷你走勢開圖">'
      +'<div class="stock-head" title="'+esc(PX_NAMES[s.symbol]||s.name)+'">'+pxIconAnim(s.symbol,30,s.symbol===selected)+'<span class="nick">'+esc(s.nickname||s.name)+'</span><span class="sym">'+esc(s.symbol)+'</span></div>'
      +'<div class="price">$'+fmt(s.price)+'</div>'
      +'<div class="chg-pill '+cls+'">'+(chg>=0?'▲ +':'▼ ')+fmt(Math.abs(s.price-s.ref_price))+' ('+(chg>=0?'+':'')+chg.toFixed(2)+'%)</div>'
      +'<span class="spark-btn" title="點開 K 線圖">'+sparkline(hist,200,48,color)+'</span>'
      +'</div>';
  }).join('');
  grid.querySelectorAll('.stock-card').forEach(c=>{c.onclick=()=>{selected=c.dataset.sym;render();poll();};c.ondblclick=()=>openChart(c.dataset.sym);const sb=c.querySelector('.spark-btn');if(sb)sb.onclick=e=>{e.stopPropagation();openChart(c.dataset.sym);};}); // 單擊選擇下單，點迷你走勢或雙擊開圖
  // 底部跑馬燈：顯示所有股票價格（紅漲綠跌）
  const tk=$('#ticker-inner');
  if(tk)tk.innerHTML=state.stocks.map(s=>{const chg=pct(s.price,s.ref_price);const cls=chg>=0?'color:var(--red)':'color:var(--green)';return '<span style="margin:0 18px"><b>'+esc(s.symbol)+'</b> <span style="'+cls+'">$'+fmt(s.price)+'</span> <span style="'+cls+'">'+(chg>=0?'+':'')+chg.toFixed(2)+'%</span></span>';}).join('');
  renderDetail();
}

function renderDetail(){
  const s=state.stocks.find(x=>x.symbol===selected);
  const d=$('#stock-detail');
  if(!s){d.classList.add('hidden');return;}
  d.classList.remove('hidden');
  const hist=state.histories[selected]||[];
  const chg=pct(s.price,s.ref_price);
  const color=chg>=0?'var(--red)':'var(--green)';
  // 只更新標題、走勢圖與盤口；下單表單維持不動，避免輪詢時搶走輸入框焦點
  const dn=s.nickname||s.name;
  $('#detail-title').innerHTML=esc(dn)+' <span style="color:var(--dim); font-size:12px; font-weight:400">'+(dn!==s.name?esc(s.name)+' · ':'')+esc(s.symbol)+'</span> $'+fmt(s.price)+' <span class="'+(chg>=0?'up':'down')+'">'+(chg>=0?'+':'')+chg.toFixed(2)+'%</span>';
  $('#ord-sym').innerHTML=pxIconAnim(s.symbol,16)+esc(dn)+' $'+fmt(s.price);
  $('#tb-info').innerHTML=pxIcon(s.symbol,20)+'<b>'+esc(dn)+'</b> $'+fmt(s.price)+' <span class="'+(chg>=0?'up':'down')+'">'+(chg>=0?'+':'')+chg.toFixed(2)+'%</span>';
  const vals=hist.map(p=>Number(p.price));
  const hi=vals.length?Math.max(...vals):s.price, lo=vals.length?Math.min(...vals):s.price;
  const dChg=s.price-s.ref_price, dChgPct=pct(s.price,s.ref_price);
  const bookOk=state.bookSymbol===selected; const bid=bookOk&&state.bids&&state.bids[0], ask=bookOk&&state.asks&&state.asks[0];
  $('#detail-stats').innerHTML=[
    ['漲跌',(dChg>=0?'+':'')+fmt(dChg)+' ('+(dChgPct>=0?'+':'')+dChgPct.toFixed(2)+'%)',dChg>=0?'var(--red)':'var(--green)'],
    ['最高','$'+fmt(hi)],['最低','$'+fmt(lo)],
    ['買一',bid?'$'+fmt(bid.price)+' × '+bid.quantity:'-'],
    ['賣一',ask?'$'+fmt(ask.price)+' × '+ask.quantity:'-']
  ].map(x=>'<div><div style="color:var(--dim); font-size:10px">'+x[0]+'</div><div style="color:'+(x[2]||'var(--txt)')+'">'+x[1]+'</div></div>').join('');
  // 走勢圖加上價格單位：最高/最低標籤 + 現價虛線標籤
  $('#detail-chart').onclick=()=>openChart(selected);
  $('#detail-chart').style.cursor='pointer';
  $('#detail-chart').innerHTML=hist.length>1?(()=>{const vals=hist.map(p=>Number(p.price));const min=Math.min(...vals),max=Math.max(...vals),span=(max-min)||1;
    const pts=vals.map((v,i)=>(i*(540/(vals.length-1))).toFixed(1)+','+(170-((v-min)/span)*160).toFixed(1)).join(' ');
    const cy=(170-((s.price-min)/span)*160).toFixed(1);
    return '<text x="4" y="16" fill="#8a90b8" font-size="12">$'+fmt(max)+'</text>'
      +'<text x="4" y="176" fill="#8a90b8" font-size="12">$'+fmt(min)+'</text>'
      +'<line x1="0" y1="'+cy+'" x2="600" y2="'+cy+'" stroke="'+color+'" stroke-width="1" stroke-dasharray="6 4" opacity="0.7"/>'
      +'<text x="596" y="'+(Number(cy)-5).toFixed(1)+'" fill="'+color+'" font-size="13" text-anchor="end">$'+fmt(s.price)+'</text>'
      +'<polyline points="'+pts+'" fill="none" stroke="'+color+'" stroke-width="3"/>';})()
    :'<text x="300" y="95" fill="#8a90b8" font-size="12" text-anchor="middle">尚無成交資料</text>';
  updateEst();
  if(state.bookSymbol!==selected){$('#asks-rows').innerHTML='';$('#bids-rows').innerHTML='';return;} // 盤口還是上一檔的資料，先清空
  const maxQ=Math.max(1,...[...state.bids,...state.asks].map(b=>b.quantity));
  const row=(b,side)=>'<button type="button" class="book-row" data-side="'+(side==='ask'?'BUY':'SELL')+'" data-price="'+b.price+'"><span class="'+side+'">$'+fmt(b.price)+'</span><span>'+b.quantity+'</span></button>'
    +'<div class="bar '+side+'" style="width:'+Math.round(b.quantity/maxQ*100)+'%"></div>';
  $('#asks-rows').innerHTML=state.asks.slice().reverse().map(b=>row(b,'ask')).join('');
  $('#bids-rows').innerHTML=state.bids.map(b=>row(b,'bid')).join('');
}

// 即時預估成交金額與手續費（大樹證券 0.1425% 打 2.8 折 = 0.0399%，向上取到 0.01）
// 下單區上方：可用現金、這檔持有幾股、最多可買幾股（點一下自動填入股數）。
function updateOrderInfo(){
  const s=state&&state.stocks.find(x=>x.symbol===selected);
  if(!s||!state.account)return;
  const a=state.account, avail=Number(a.available_cash!=null?a.available_cash:a.cash||0);
  const h=(state.holdings||[]).find(x=>x.symbol===selected), sh=(state.shorts||[]).find(x=>x.symbol===selected);
  const held=h?Number(h.shares)-Number(h.frozen_shares||0):0;
  const limit=Number($('#ord-price').value);
  // 和伺服器同一套算法：金額用「分」、每一檔成交的手續費各自無條件進位。
  // 市價單預算只用 98%：輪詢之間別人可能先吃掉便宜的賣單，整張單會因現金不足被退回。限價單只留 0.5%。
  const fee=c=>Math.ceil(c*399/1000000);
  const fit=(priceCents,cap,budget)=>{if(!(priceCents>0))return 0;let k=Math.min(cap,Math.floor(budget/(priceCents*1.000399)));while(k>0&&k*priceCents+fee(k*priceCents)>budget)k--;return Math.max(0,k);};
  let budget=Math.floor(Math.round(avail*100)*(limit>0?0.995:0.98)),maxBuy=0;
  if(limit>0)maxBuy=fit(Math.round(limit*100),Infinity,budget);
  else if(state.bookSymbol===selected&&(state.asks||[]).length){
    // 市價買會一路往上吃賣單：照委託簿一檔一檔算錢夠買幾股
    for(const ask of state.asks){const pc=Math.round(ask.price*100),k=fit(pc,ask.quantity,budget);maxBuy+=k;budget-=k*pc+fee(k*pc);if(k<ask.quantity)break;}
  }else maxBuy=fit(Math.round(s.price*102),Infinity,budget);
  $('#ord-avail').innerHTML='可用現金 <b>$'+fmt(avail)+'</b> · 持有 '+held+' 股'+(sh?' · 空單 '+sh.shares+' 股':'');
  // 放空要押成交金額 90% 當保證金，市價放空會一路往下吃買單
  let maxShort=0;
  const ownsLong=h&&Number(h.shares)>0;
  if(!ownsLong&&state.bookSymbol===selected){let b2=Math.floor(Math.round(avail*100)*0.98);for(const bid of state.bids||[]){const pc=Math.round(bid.price*100),k=Math.min(bid.quantity,Math.floor(b2/Math.ceil(pc*SHORT_MARGIN)));maxShort+=k;b2-=Math.ceil(k*pc*SHORT_MARGIN);if(k<bid.quantity)break;}}
  const short=sh?Number(sh.shares):0;
  const info={BUY:[Math.max(0,maxBuy),'最多可買 '+Math.max(0,maxBuy)+' 股'],SELL:[held,held?'可賣 '+held+' 股':(ownsLong?'持股都在賣出掛單中':'這檔沒有持股可賣')],
    SHORT:[maxShort,ownsLong?'有持股，要先賣掉才能放空':'最多可空 '+maxShort+' 股'],COVER:[short,short?'空單 '+short+' 股':'這檔沒有空單']}[ordSide];
  $('#btn-submit').textContent=SIDES[ordSide][2]+' '+(s.nickname||s.name);
  ordMax=info[0];$('#ord-max-hint').textContent=info[1];
  document.querySelectorAll('.ord-quick button').forEach(b=>b.disabled=!(ordMax>0));
}
const SHORT_MARGIN=0.9;
const SIDES={BUY:['BUY',null,'買進','buy'],SELL:['SELL',null,'賣出','sell'],SHORT:['SELL','SHORT','放空','short'],COVER:['BUY','COVER','回補','cover']};
let ordSide='BUY', ordMax=0;
function setSide(side){
  ordSide=side;
  document.querySelectorAll('.ord-sides button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.side===side)));
  const intent=SIDES[side][1], pr=$('#ord-price');
  // 放空、回補只能市價
  pr.disabled=!!intent;if(intent)pr.value='';pr.placeholder=intent?'只能市價':'不填＝市價';
  const btn=$('#btn-submit');btn.className=SIDES[side][3];btn.textContent=SIDES[side][2];
  updateEst();
}
// 手機的下單卡：開著時多一步瀏覽紀錄，按返回先收起下單卡
const isPhone=()=>matchMedia('(max-width:720px)').matches;
function openSheet(side){
  if(side)setSide(side);
  if(!isPhone())return;
  $('#order-msg').textContent='';
  if(!$('#order-form').classList.contains('open'))history.pushState({tab,sheet:true},'');
  $('#order-form').classList.add('open');$('#sheet-backdrop').style.display='block';
  document.body.style.overflow='hidden';
}
function closeSheet(fromBack){
  if(!$('#order-form').classList.contains('open'))return;
  $('#order-form').classList.remove('open');$('#sheet-backdrop').style.display='';
  document.body.style.overflow='';
  if(!fromBack&&history.state&&history.state.sheet)history.back();
}
let toastTimer=null;
function toast(text,isErr){
  const t=$('#toast');t.textContent=text;t.className='panel'+(isErr?' err':'');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.add('hidden'),isErr?5000:3500);
}
function updateEst(){
  updateOrderInfo();
  const el=$('#ord-est');
  const s=state&&state.stocks.find(x=>x.symbol===selected);
  const shares=Math.floor(Number($('#ord-shares').value));
  if(!s||!Number.isInteger(shares)||shares<1){el.textContent='';return;}
  const price=$('#ord-price').value?Number($('#ord-price').value):s.price;
  const amt=shares*price;
  const fee=Math.max(0.01,Math.ceil(amt*0.000399*100)/100);
  el.textContent='預計 $'+fmt(amt)+'（手續費 $'+fee.toFixed(2)+'）';
}

const INTENT_LABEL={SHORT:'放空',COVER:'回補',MARGIN_CALL:'強制回補'};
async function place(side,intent){
  const shares=Math.floor(Number($('#ord-shares').value));
  const price=$('#ord-price').value?Number($('#ord-price').value):null;
  const msg=$('#order-msg');
  if(!Number.isInteger(shares)||shares<1){msg.className='err';msg.textContent='請輸入股數';return;}
  const body={symbol:selected,side,shares,request_id:'web-'+Date.now()+'-'+Math.random().toString(16).slice(2,10)};
  if(intent){if(price){msg.className='err';msg.textContent='放空、回補只能用市價，請把限價留空';return;}body.intent=intent;}
  else if(price){body.type='LIMIT';body.price=price;}
  // 人多時伺服器可能回「市場正在更新」：用同一個 request_id 自動重送（不會重複下單）。
  const btns=[$('#btn-submit')];btns.forEach(b=>b.disabled=true);
  let r;
  try{
    for(let attempt=0;attempt<8;attempt++){
      if(attempt){msg.className='';msg.textContent='下單的人很多，自動排隊重試中…';await new Promise(res=>setTimeout(res,200+Math.random()*300*Math.min(attempt,4)));}
      try{r=await api('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
      catch(e){r={ok:false,code:'NETWORK',message:'連線不穩，請再試一次'};}
      if(r.ok||!['CONFLICT','NETWORK','INTERNAL'].includes(r.code))break;
    }
  }finally{btns.forEach(b=>b.disabled=false);}
  if(r.ok){
    msg.className='ok';
    const st=state&&state.stocks.find(x=>x.symbol===selected), nm=st?(st.nickname||st.name):selected;
    const verb=intent?INTENT_LABEL[intent]:(side==='BUY'?'買進':'賣出');
    toast(r.status==='OPEN'?('📋 已掛單：'+verb+' '+nm+' '+r.remaining+' 股 @ $'+fmt(price)):r.filledShares>0?('✓ '+verb+' '+nm+' '+r.filledShares+' 股 @ $'+fmt(r.avgPrice)+(r.remaining>0?(r.status==='PARTIAL'?'，剩 '+r.remaining+' 股掛單中':'，其餘 '+r.remaining+' 股沒有對手盤已取消'):'')):('沒有成交：目前沒有對手盤'),!(r.status==='OPEN'||r.filledShares>0));
    if(r.status!=='CANCELLED'||r.filledShares>0){closeSheet();$('#ord-shares').value='';updateEst();}
    msg.textContent=(intent?INTENT_LABEL[intent]+'：':'')+(r.status==='OPEN'?('委託已掛單，股數 '+r.remaining+' 股'):(r.status==='PARTIAL'?('部分成交 '+r.filledShares+' 股，剩餘 '+r.remaining+' 股繼續掛單'):(r.status==='CANCELLED'?('無對手盤，委託已取消（'+(r.cancelReason||'IOC_NO_LIQUIDITY')+'），成交 '+r.filledShares+' 股'):('成交 '+r.filledShares+' 股 @ $'+fmt(r.avgPrice)+'，手續費 $'+fmt(r.fee)))));
    poll();
  }else{msg.className='err';msg.textContent=r.message||'下單失敗';toast(r.message||'下單失敗',true);}
}

function renderPortfolio(){
  const a=state.account;
  const mv=(state.holdings||[]).reduce((s,h)=>s+h.market_value,0);
  const fz=a?Number(a.frozen_cash||0):0;
  const sv=(state.shorts||[]).reduce((s,h)=>s+h.market_value,0);
  $('#portfolio-summary').innerHTML=a?[
    ['可用現金','$'+fmt(a.available_cash!=null?a.available_cash:a.cash)+(fz>0?' <span style="color:var(--dim); font-size:11px">（凍結 $'+fmt(fz)+'）</span>':'')],
    ['持股市值','$'+fmt(mv)],
    ...(sv>0?[['空單市值','-$'+fmt(sv)]]:[]),
    ['總資產','$'+fmt((a.cash||0)+mv-sv)],
    ['總損益',pnlText((a.cash||0)+mv-sv-Number(a.initial_cash||0),Number(a.initial_cash||0))]
  ].map(p=>'<div><div style="color:var(--dim); font-size:11px">'+p[0]+'</div><div style="color:var(--green); font-size:16px">'+p[1]+'</div></div>').join(''):'請先登入';
  const hb=$('#holdings-table tbody');
  hb.innerHTML=(state.holdings||[]).map(h=>'<tr><td>'+esc(h.symbol)+' '+esc(h.nickname||h.name)+'</td><td>'+h.shares+(h.frozen_shares>0?' <span style="color:var(--dim); font-size:11px">（凍 '+h.frozen_shares+'）</span>':'')+'</td><td>'+(h.avg_cost!=null?'$'+fmt(h.avg_cost):'—')+'</td><td>$'+fmt(h.market_value)+'</td><td>'+(h.unrealized!=null?pnlText(h.unrealized,h.cost):'—')+'</td></tr>').join('')||'<tr><td colspan="5" style="color:var(--dim)">無持股</td></tr>';
  $('#shorts-table tbody').innerHTML=(state.shorts||[]).map(h=>'<tr><td>'+esc(h.symbol)+' '+esc(h.nickname||h.name)+'</td><td>'+h.shares+'</td><td>$'+fmt(h.avg_price)+'</td><td>$'+fmt(h.price)+'</td><td>'+pnlText(h.unrealized,h.proceeds)+'</td><td'+(h.maintenance!=null&&h.maintenance<150?' class="up" title="低於 130% 會被強制回補"':'')+'>'+(h.maintenance!=null?h.maintenance.toFixed(0)+'%':'—')+'</td></tr>').join('')||'<tr><td colspan="6" style="color:var(--dim)">沒有空單</td></tr>';
  const tb=$('#trades-table tbody');
  tb.innerHTML=(state.trades||[]).map(t=>'<tr><td>'+fmtTime(t.created_at)+'</td><td>'+esc(t.symbol)+'</td><td class="'+(t.side==='BUY'?'up':'down')+'">'+(t.side==='BUY'?'買':'賣')+'</td><td>'+t.shares+'</td><td>$'+fmt(t.price)+'</td><td>$'+fmt(t.amount)+'</td></tr>').join('')||'<tr><td colspan="6" style="color:var(--dim)">無交易紀錄</td></tr>';
}

// 損益：台股習慣紅漲綠跌
function pnlText(v,base){v=Math.round(Number(v||0)*100)/100;const pct=base>0?v/base*100:0;const cls=Math.abs(v)<0.005?'':(v>0?'up':'down');return '<span class="'+cls+'">'+(v>0?'+':v<0?'-':'')+'$'+fmt(Math.abs(v))+(base>0?' ('+(pct>0?'+':pct<0?'-':'')+Math.abs(pct).toFixed(2)+'%)':'')+'</span>';}
const ORDER_TYPE={LIMIT:'限價',MARKET:'市價'},ORDER_STATUS={OPEN:'等待成交',PARTIAL:'部分成交',FILLED:'已成交',CANCELLED:'已取消'};
function renderOrders(){
  const ob=$('#orders-table tbody');
  const open=(state.orders||[]).filter(o=>o.status==='OPEN'||o.status==='PARTIAL');
  ob.innerHTML=open.map(o=>'<tr><td>'+esc(o.symbol)+'</td><td class="'+(o.side==='BUY'?'up':'down')+'">'+(o.side==='BUY'?'買':'賣')+'</td><td>'+esc(ORDER_TYPE[o.type]||o.type)+'</td><td>'+(o.price?('$'+fmt(o.price)):'市價')+'</td><td>'+o.shares+'</td><td>'+o.filled_shares+'</td><td>'+esc(ORDER_STATUS[o.status]||o.status)+'</td><td class="row-actions"><button class="ghost" data-cancel="'+o.id+'">取消</button></td></tr>').join('')||'<tr><td colspan="8" style="color:var(--dim)">無進行中委託</td></tr>';
  ob.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=async()=>{const msg=$('#order-msg');try{const r=await api('/api/orders/'+b.dataset.cancel,{method:'DELETE'});msg.className=r&&r.ok===false?'err':'ok';msg.textContent=r&&r.ok===false?(r.message||'取消失敗'):'委託已取消';}catch(e){msg.className='err';msg.textContent=e.message||'取消失敗';}poll();});
}

function renderFills(){
  const fb=$('#fills-table tbody');
  fb.innerHTML=(state.fills||[]).slice(0,30).map(f=>'<tr><td>'+fmtTime(f.created_at)+'</td><td>'+esc(f.symbol)+'</td><td>'+f.shares+'</td><td>$'+fmt(f.price)+'</td><td>'+esc(f.buyer_name)+(f.buyer_is_bot?' 🤖':'')+'</td><td>'+esc(f.seller_name)+(f.seller_is_bot?' 🤖':'')+'</td></tr>').join('')||'<tr><td colspan="6" style="color:var(--dim)">無成交</td></tr>';
}

async function renderLeaderboard(){
  const r=await api('/api/leaderboard');
  const me=state.account&&state.account.name;
  $('#lb-table tbody').innerHTML=(r.players||[]).map((p,i)=>{
    const rank=i<3?'<span class="rank r'+(i+1)+'">'+(i+1)+'</span>':'<span class="rank">'+(i+1)+'</span>';
    const mine=me&&p.username===me?' style="background:rgba(255,210,63,.12)"':'';
    return '<tr'+mine+'><td>'+rank+'</td><td>'+esc(p.username)+'</td><td>$'+fmt(p.total_assets)+'</td></tr>';
  }).join('');
  const myIdx=(r.players||[]).findIndex(p=>p.username===me);
  const bar=$('#my-rank');
  if(bar){bar.style.display=myIdx>=0?'':'none';bar.innerHTML=myIdx>=0?('我的排名 <b>#'+(myIdx+1)+'</b> ｜ '+esc(me)+' ｜ 總資產 <b>$'+fmt(r.players[myIdx].total_assets)+'</b>'):'';}
}

async function renderBots(){
  const r=await api('/api/bots');
  $('#bots-wrap').innerHTML=(r.bots||[]).map(b=>{
    const hs=(r.holdings||[]).filter(h=>h.account_id===b.id);
    return '<div class="panel" style="padding:12px; margin-bottom:10px"><b style="color:var(--blue)">'+esc(b.name)+'</b> ('+esc(b.bot_kind)+') 現金 $'+fmt(b.cash)
      +'<div style="color:var(--dim); font-size:10px; margin-top:6px">'
      +(hs.map(h=>esc(h.symbol)+' '+h.shares+' 股').join('｜')||'無持股')+'</div></div>';
  }).join('');
}

// 瀏覽器記得登入狀態（session cookie 有效）時，重新整理直接進入同一帳號
// 登入畫面的金幣：點一下開始轉，再點一下停。
let coinSpin=false;
const drawCoin=()=>{$('#login-coin').innerHTML=pxIconAnim('COIN',22,coinSpin);};
drawCoin();
$('#login-coin').style.cursor='pointer';
$('#login-coin').onclick=()=>{coinSpin=!coinSpin;drawCoin();};
api('/api/auth/session').then(r=>{if(r.ok){$('#login-screen').classList.add('hidden');$('#app').classList.remove('hidden');start();}});
</script>
</body>
</html>`;
