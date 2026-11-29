-- 一人付（opcpay）接入
CREATE TABLE IF NOT EXISTS opcpay_orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id    INTEGER NOT NULL,
  sku_id          TEXT NOT NULL,
  display_name    TEXT,
  amount_cents    INTEGER NOT NULL DEFAULT 0,
  currency        TEXT NOT NULL DEFAULT 'CNY',
  idempotency_key TEXT UNIQUE,
  pay_url         TEXT,
  qr_url          TEXT,
  status          TEXT NOT NULL DEFAULT 'CREATED',
  provider        TEXT NOT NULL DEFAULT 'opcpay',
  created_at      DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at      DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_opcpay_orders_dev ON opcpay_orders(developer_id, created_at);

CREATE TABLE IF NOT EXISTS opcpay_consumes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id    INTEGER NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  amount          INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'PENDING',
  reason          TEXT,
  request_id      TEXT,
  confirmed_at    DATETIME,
  created_at      DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_opcpay_consumes_dev ON opcpay_consumes(developer_id, status);
