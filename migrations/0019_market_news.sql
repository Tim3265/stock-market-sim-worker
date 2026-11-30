-- 0019：市場快訊真的會影響股價（見 src/domain/events.js）。
-- 每則快訊記一筆：哪一輪發布（tick，同一輪只會有一則）、哪檔股票、利多或利空、影響幅度。
CREATE TABLE IF NOT EXISTS market_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tick       INTEGER NOT NULL UNIQUE,
  symbol     TEXT    NOT NULL REFERENCES stocks(symbol),
  kind       TEXT    NOT NULL CHECK (kind IN ('BULL', 'BEAR')),
  title      TEXT    NOT NULL,
  impact     REAL    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
