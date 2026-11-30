-- 0018：讓「幾個人能把一檔股票買到漲停」可以設定，並加上放空（融券）。

-- push_players：從平盤（參考價）一路買到漲停（+10%），大約要幾位玩家的「全部起始資金」。
-- 造市商依這個數字決定委託簿有多厚：數字小 = 盤子小、容易拉抬或摜壓。
ALTER TABLE stocks ADD COLUMN push_players REAL NOT NULL DEFAULT 5 CHECK (push_players > 0);
UPDATE stocks SET push_players = CASE symbol
  WHEN 'YOUJIAN' THEN 2   -- 右鍵：最小，兩個人就能買到漲停
  WHEN 'YZU'     THEN 3
  WHEN '0050'    THEN 4
  WHEN '2603'    THEN 5
  WHEN '3711'    THEN 7
  WHEN '2317'    THEN 9
  WHEN '2454'    THEN 12
  WHEN '2330'    THEN 15  -- 台積電：最大，要十五個人
  ELSE push_players END;

-- 放空部位：向券商借股票先賣，之後再買回來還（回補）。
-- 一個帳戶的同一檔股票只會有一筆空單（主鍵是 帳戶 + 股票）。
--   shares      目前借了幾股還沒還
--   proceeds    當初賣出拿到的總金額（算平均放空價與損益用）
--   collateral  被凍結的擔保品 = 保證金（賣出金額的 90%）+ 賣出所得
--               這筆錢也同時記在 accounts.frozen_cash，放空期間不能拿去用。
CREATE TABLE IF NOT EXISTS short_positions (
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  symbol     TEXT    NOT NULL REFERENCES stocks(symbol),
  shares     INTEGER NOT NULL CHECK (shares > 0),
  proceeds   REAL    NOT NULL CHECK (proceeds >= 0),
  collateral REAL    NOT NULL CHECK (collateral >= 0),
  opened_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, symbol)
);

-- 委託單記下用途：SHORT（放空賣出）、COVER（回補買進）、MARGIN_CALL（維持率不足被強制回補）。
-- 一般買賣是 NULL。
ALTER TABLE orders ADD COLUMN intent TEXT CHECK (intent IN ('SHORT', 'COVER', 'MARGIN_CALL'));
