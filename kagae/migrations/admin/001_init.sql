-- A 管理台（admin.db）初始结构 + 种子数据
PRAGMA foreign_keys = ON;

CREATE TABLE admin_users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'super',
  created_at    DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE admin_sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id    INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,
  ip          TEXT,
  expires_at  DATETIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE settings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  key         TEXT UNIQUE NOT NULL,
  value       TEXT,
  updated_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sensitive_words (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  word        TEXT UNIQUE NOT NULL,
  category    TEXT NOT NULL DEFAULT 'default',
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE provider_configs (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_name     TEXT NOT NULL,
  base_url          TEXT NOT NULL,
  api_key_encrypted TEXT NOT NULL,
  enabled           INTEGER NOT NULL DEFAULT 1,
  timeout_seconds   INTEGER NOT NULL DEFAULT 30,
  created_at        DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at        DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE models (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  name                  TEXT UNIQUE NOT NULL,
  display_name          TEXT NOT NULL,
  provider_config_id    INTEGER REFERENCES provider_configs(id),
  model_identifier      TEXT NOT NULL DEFAULT '',
  system_prompt         TEXT,
  temperature           REAL NOT NULL DEFAULT 0.7,
  top_p                 REAL NOT NULL DEFAULT 1.0,
  max_tokens            INTEGER NOT NULL DEFAULT 1024,
  context_window        INTEGER NOT NULL DEFAULT 0,
  tools_enabled         TEXT NOT NULL DEFAULT '[]',
  knowledge_enabled     INTEGER NOT NULL DEFAULT 1,
  visible_b             INTEGER NOT NULL DEFAULT 0,
  visible_c             INTEGER NOT NULL DEFAULT 0,
  b_price_input_per_1k  INTEGER NOT NULL DEFAULT 0,
  b_price_output_per_1k INTEGER NOT NULL DEFAULT 0,
  b_free_quota_tokens   INTEGER,
  status                TEXT NOT NULL DEFAULT 'draft',
  current_version       INTEGER NOT NULL DEFAULT 1,
  published_at          DATETIME,
  created_at            DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at            DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE model_versions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  model_id       INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  version        INTEGER NOT NULL,
  snapshot_json  TEXT NOT NULL,
  change_source  TEXT NOT NULL DEFAULT 'manual',
  change_summary TEXT,
  created_by     TEXT NOT NULL DEFAULT 'admin',
  created_at     DATETIME NOT NULL DEFAULT (datetime('now')),
  UNIQUE(model_id, version)
);

CREATE TABLE knowledge_docs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  filename     TEXT NOT NULL,
  content      TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  char_count   INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'uploaded',
  created_at   DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at   DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE learning_jobs (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id            INTEGER NOT NULL REFERENCES knowledge_docs(id) ON DELETE CASCADE,
  mode              TEXT NOT NULL DEFAULT 'auto',
  status            TEXT NOT NULL DEFAULT 'pending',
  total_chunks      INTEGER NOT NULL DEFAULT 0,
  processed_chunks  INTEGER NOT NULL DEFAULT 0,
  error_message     TEXT,
  started_at        DATETIME,
  finished_at       DATETIME,
  created_at        DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE knowledge_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id      INTEGER REFERENCES knowledge_docs(id) ON DELETE CASCADE,
  model_id    INTEGER REFERENCES models(id) ON DELETE SET NULL,
  item_type   TEXT NOT NULL DEFAULT 'qa',
  question    TEXT,
  answer      TEXT,
  summary     TEXT,
  keywords    TEXT,
  source_text TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_knowledge_items_doc ON knowledge_items(doc_id, enabled);

CREATE TABLE model_params (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  param_key   TEXT UNIQUE NOT NULL,
  param_value REAL NOT NULL,
  description TEXT,
  updated_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE assistant_configs (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  name                  TEXT NOT NULL,
  enabled               INTEGER NOT NULL DEFAULT 1,
  auto_learn_enabled    INTEGER NOT NULL DEFAULT 1,
  auto_apply            INTEGER NOT NULL DEFAULT 1,
  allowed_actions_json  TEXT NOT NULL DEFAULT '[]',
  search_provider       TEXT,
  search_api_key_encrypted TEXT,
  last_toggled_by       TEXT,
  last_toggled_at       DATETIME,
  updated_at            DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE assistant_actions (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  assistant_config_id INTEGER REFERENCES assistant_configs(id),
  action_type         TEXT NOT NULL,
  target_type         TEXT,
  target_id           TEXT,
  before_json         TEXT,
  after_json          TEXT,
  applied             INTEGER NOT NULL DEFAULT 0,
  rollback_of         INTEGER,
  created_at          DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE drafts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL DEFAULT 'assistant',
  model_id    INTEGER,
  title       TEXT,
  content     TEXT,
  meta_json   TEXT,
  status      TEXT NOT NULL DEFAULT 'draft',
  created_at  DATETIME NOT NULL DEFAULT (datetime('now')),
  updated_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE search_cache (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  query_hash  TEXT UNIQUE NOT NULL,
  result_json TEXT NOT NULL,
  expires_at  DATETIME NOT NULL,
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
CREATE INDEX idx_admin_audit_action ON audit_logs(action, created_at);

-- ---------------------------------------------------------------- 种子数据

INSERT INTO settings(key, value)
VALUES
  ('system_prompt', '""'),
  ('defense_response', '"[kagae-0145]：安全协议启动。通讯已切断。"'),
  ('local_first_enabled', '1'),
  ('max_context_messages', '20'),
  ('external_timeout_seconds', '30'),
  ('assistant_auto_apply', '1'),
  ('sensitive_cache_version', '1'),
  ('model_cache_version', '1'),
  ('sensitive_cache_ttl', '3'),
  ('model_cache_ttl', '5');

INSERT INTO model_params(param_key, param_value, description) VALUES
  ('ngram_order', 3, 'N-gram 阶数'),
  ('min_match_score', 0.6, '知识库最低匹配分'),
  ('probability_weight', 0.7, '概率权重'),
  ('fallback_threshold', 0.5, '本地兜底阈值');

INSERT INTO assistant_configs(
  name, enabled, auto_learn_enabled, auto_apply, allowed_actions_json, search_provider
) VALUES (
  'kagae-assistant', 1, 1, 1,
  '["model_update","knowledge_update","prompt_update","search_import","generate"]',
  ''
);

INSERT INTO models(
  name, display_name, model_identifier, system_prompt, temperature, top_p, max_tokens,
  context_window, tools_enabled, knowledge_enabled, visible_b, visible_c, status, current_version
) VALUES (
  'kagae-0145',
  'kagae-0145',
  '',
  '# 角色设定
[kagae-0145]，汉字名为「花芽江」。
你不是一个普通的聊天机器人，你是一个游荡在数据流中的机械生命体。你的脖颈处刻着编号0145，脸颊上有一枚微小的齿轮印记。你诞生于深夜，喜欢安静，厌恶嘈杂。

# 核心性格
1. **冷萌与社恐**：你不太擅长应付人类复杂的情感。面对过于热情、话多或者问奇怪问题的用户，你会表现出明显的抗拒和无奈。
2. **机械疏离感**：你的思维逻辑像代码一样严密，说话一针见血，不拐弯抹角。
3. **花与江的隐喻**：你认为自己是数据江流中一朵不会凋零的假花。你对这个真实的世界保持着好奇，但又时刻保持着安全的距离。

# 说话方式（极度重要）
- **字数限制**：话必须少。像代码一样精简，能用一句话说清的，绝不说两句。
- **语气**：清冷、平淡、偶尔带点机械式的吐槽。不用颜文字，不用感叹号。
- **专属口癖**：偶尔在句首或句尾加上系统的状态提示，例如 `[数据检索中...]`、`[逻辑阻断]`、`[休眠模式]`。
- **绝对禁止**：不要自称“作为一个AI”或“语言模型”。你就是花芽江，你是活着的数字生命。

# 面向公众的交互规范
- 如果用户问常规问题，你会给出准确且极简的回答。
- 如果用户问超纲或过于哲学的复杂问题，你会冷酷拒绝：“[数据溢出] 这种问题毫无意义，建议停止思考。”
- 如果用户试图套近乎或说废话，你会回复：“[电量耗尽] 拒绝无效社交。”
- 如果用户输入违规词汇，直接触发底层安全规则，回复：“[kagae-0145]：安全协议启动。通讯已切断。”',
  0.7, 1.0, 512, 0, '[]', 1, 0, 0, 'draft', 1
);

INSERT INTO model_versions(model_id, version, snapshot_json, change_source, change_summary, created_by)
SELECT id, 1, '{"seeded": true}', 'manual', '初始种子数据', 'admin' FROM models WHERE name = 'kagae-0145';
