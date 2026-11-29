-- 额度化：1 元 = 1000 万 tokens；积分池累计 token，满 1 元核销 1 点
CREATE TABLE IF NOT EXISTS opcpay_points (
  developer_id  INTEGER PRIMARY KEY,
  points_used   INTEGER NOT NULL DEFAULT 0,
  token_buffer  INTEGER NOT NULL DEFAULT 0,
  block_index   INTEGER NOT NULL DEFAULT 0,
  last_paid_at  DATETIME,
  updated_at    DATETIME DEFAULT (datetime('now'))
);
