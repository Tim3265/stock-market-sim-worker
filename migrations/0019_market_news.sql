-- 0019：市場快訊真的會影響股價（見 src/domain/events.js）。
-- 每則快訊記一筆：哪一輪發布（tick）、哪檔股票、利多或利空、影響幅度。
-- 同一輪只寫一次由市場推進的版本號守衛保證；tick 不設 UNIQUE，老師把輪數歸零重開時才不會撞到舊快訊。
CREATE TABLE IF NOT EXISTS market_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tick       INTEGER NOT NULL,
  symbol     TEXT    NOT NULL REFERENCES stocks(symbol),
  kind       TEXT    NOT NULL CHECK (kind IN ('BULL', 'BEAR')),
  title      TEXT    NOT NULL,
  impact     REAL    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
