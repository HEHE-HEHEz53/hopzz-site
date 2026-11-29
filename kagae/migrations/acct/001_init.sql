-- HOPZZ 账户中心（acct.db）初始结构
PRAGMA foreign_keys = ON;

CREATE TABLE accounts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  username        TEXT UNIQUE NOT NULL,
  username_display TEXT NOT NULL,
  email           TEXT NOT NULL,
  email_normalized TEXT UNIQUE NOT NULL,
  password_hash   TEXT NOT NULL,
  display_name    TEXT,
  avatar_path     TEXT,
  status          TEXT NOT NULL DEFAULT 'active',   -- active/banned/deleted
  email_verified  INTEGER NOT NULL DEFAULT 0,
  ban_reason      TEXT,
  ban_until       DATETIME,
  deleted_at      DATETIME,
  delete_reason   TEXT,
  last_login_at   DATETIME,
  created_at      DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at      DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_accounts_username ON accounts(username);
CREATE INDEX idx_accounts_email ON accounts(email_normalized);

CREATE TABLE deleted_usernames (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT UNIQUE NOT NULL,
  account_id  INTEGER,
  reason      TEXT,
  deleted_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_deleted_usernames_username ON deleted_usernames(username);

CREATE TABLE email_verifications (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id      INTEGER,
  email_normalized TEXT NOT NULL,
  purpose         TEXT NOT NULL,                    -- register/change_email/reset_password
  code_hash       TEXT,
  token_hash      TEXT,
  expires_at      DATETIME NOT NULL,
  used_at         DATETIME,
  ip              TEXT,
  created_at      DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_email_verifications_email ON email_verifications(email_normalized, purpose, created_at);

CREATE TABLE sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  expires_at  DATETIME NOT NULL,
  revoked_at  DATETIME,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessions_token ON sessions(token_hash, expires_at);

CREATE TABLE sso_clients (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id     TEXT UNIQUE NOT NULL,
  client_name   TEXT NOT NULL,
  redirect_uri  TEXT NOT NULL,
  secret_hash   TEXT,
  enabled       INTEGER NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sso_auth_codes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash     TEXT UNIQUE NOT NULL,
  client_id     TEXT NOT NULL,
  account_id    INTEGER NOT NULL,
  redirect_uri  TEXT NOT NULL,
  expires_at    DATETIME NOT NULL,
  used_at       DATETIME,
  created_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sso_codes ON sso_auth_codes(code_hash, expires_at);

CREATE TABLE acct_admins (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE acct_admin_sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id    INTEGER NOT NULL REFERENCES acct_admins(id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,
  expires_at  DATETIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE announcements (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  content       TEXT NOT NULL,
  level         TEXT NOT NULL DEFAULT 'info',
  published     INTEGER NOT NULL DEFAULT 1,
  published_at  DATETIME,
  created_at    DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE private_messages (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  from_admin_id  INTEGER,
  to_account_id  INTEGER NOT NULL,
  title          TEXT NOT NULL,
  content        TEXT NOT NULL,
  read_at        DATETIME,
  created_at     DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_pm_to ON private_messages(to_account_id, read_at);

CREATE TABLE login_attempts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  identifier  TEXT,
  ip          TEXT NOT NULL,
  success     INTEGER NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_login_attempts_ident ON login_attempts(identifier, created_at);
CREATE INDEX idx_login_attempts_ip ON login_attempts(ip, created_at);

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
CREATE INDEX idx_acct_audit_action ON audit_logs(action, created_at);

-- 默认 SSO 客户端（B 开放平台 / C 聊天站）
INSERT INTO sso_clients(client_id, client_name, redirect_uri, enabled) VALUES
  ('kagae-b', 'Kagae 开放平台', 'https://kagae.hopzz.top/sso/callback', 1),
  ('kagae-c', 'Kagae 聊天站', 'https://kagae.hopzz.top/chat/sso/callback', 1);
