-- B 开放平台 / C 网关（gateway.db）初始结构
PRAGMA foreign_keys = ON;

CREATE TABLE developers (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id       INTEGER UNIQUE NOT NULL,   -- 对应 acct.db accounts.id
  email_normalized TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'active',  -- active/suspended/closed
  created_at       DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at       DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE api_keys (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
  account_id   INTEGER NOT NULL,
  name         TEXT NOT NULL DEFAULT 'default',
  key_prefix   TEXT NOT NULL,
  key_hash     TEXT UNIQUE NOT NULL,
  status       TEXT NOT NULL DEFAULT 'active',      -- active/revoked
  expires_at   DATETIME,
  last_used_at DATETIME,
  revoked_at   DATETIME,
  created_at   DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_api_keys_hash ON api_keys(key_hash, status);

CREATE TABLE plans (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  name                  TEXT NOT NULL,
  price_cents           INTEGER NOT NULL DEFAULT 0,
  currency              TEXT NOT NULL DEFAULT 'CNY',
  quota_requests_per_day INTEGER NOT NULL DEFAULT 0,
  quota_tokens_per_month INTEGER NOT NULL DEFAULT 0,
  rate_limit_per_min    INTEGER NOT NULL DEFAULT 60,
  features_json         TEXT NOT NULL DEFAULT '{}',
  enabled               INTEGER NOT NULL DEFAULT 1,
  created_at            DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at            DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subscriptions (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id       INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
  plan_id            INTEGER NOT NULL REFERENCES plans(id),
  status             TEXT NOT NULL DEFAULT 'active',
  started_at         DATETIME NOT NULL DEFAULT (datetime('now')),
  current_period_end DATETIME,
  created_at         DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at         DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE balances (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id   INTEGER UNIQUE NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
  balance_cents  INTEGER NOT NULL DEFAULT 0,
  updated_at     DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE balance_transactions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id   INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
  type           TEXT NOT NULL,                   -- recharge/charge/refund
  amount_cents   INTEGER NOT NULL,
  balance_after  INTEGER NOT NULL,
  ref_type       TEXT,
  ref_id         TEXT,
  created_at     DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_balance_tx_dev ON balance_transactions(developer_id, created_at);

CREATE TABLE orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
  plan_id      INTEGER NOT NULL REFERENCES plans(id),
  amount_cents INTEGER NOT NULL,
  currency     TEXT NOT NULL DEFAULT 'CNY',
  status       TEXT NOT NULL DEFAULT 'pending',
  paid_at      DATETIME,
  created_at   DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider       TEXT NOT NULL,
  provider_txn_id TEXT,
  amount_cents   INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',
  created_at     DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE usage_daily (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id   INTEGER NOT NULL,
  api_key_id     INTEGER,
  model_name     TEXT NOT NULL,
  date           TEXT NOT NULL,                   -- YYYY-MM-DD
  request_count  INTEGER NOT NULL DEFAULT 0,
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0,
  error_count    INTEGER NOT NULL DEFAULT 0,
  blocked_count  INTEGER NOT NULL DEFAULT 0,
  UNIQUE(developer_id, api_key_id, model_name, date)
);

CREATE TABLE request_meta (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id    TEXT UNIQUE NOT NULL,
  developer_id  INTEGER,
  account_id    INTEGER,
  api_key_id    INTEGER,
  model_name    TEXT,
  source        TEXT NOT NULL DEFAULT 'b',
  status        TEXT NOT NULL DEFAULT 'ok',       -- ok/blocked/error
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms    INTEGER NOT NULL DEFAULT 0,
  ip_hash       TEXT,
  created_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_request_meta_created ON request_meta(created_at);

CREATE TABLE request_blocks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL DEFAULT 'b',
  account_id  INTEGER,
  model_name  TEXT,
  reason      TEXT,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE audit_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_type   TEXT,
  actor_id     INTEGER,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  ip           TEXT,
  detail_json  TEXT,
  created_at   DATETIME NOT NULL DEFAULT (datetime('now'))
);

-- 默认套餐
INSERT INTO plans(name, price_cents, quota_requests_per_day, quota_tokens_per_month, rate_limit_per_min, features_json)
VALUES
  ('Free', 0, 200, 200000, 20, '{"models":["kagae-0145"]}'),
  ('Basic', 1900, 2000, 2000000, 60, '{"models":["kagae-0145"]}');
