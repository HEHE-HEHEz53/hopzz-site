#!/bin/bash
set -u
DB=/opt/kagae/data/admin.db
echo "=== 供应商 ==="
sqlite3 "$DB" "SELECT id, provider_name, base_url, enabled, length(api_key_encrypted) FROM provider_configs;"
echo "=== 模型 ==="
sqlite3 "$DB" "SELECT id, name, display_name, provider_config_id, model_identifier, status, visible_b, visible_c FROM models;"
echo "=== 辅助 AI 配置 ==="
sqlite3 "$DB" "SELECT id, name, enabled, auto_learn_enabled, auto_apply, allowed_actions_json, search_provider, length(coalesce(search_api_key_encrypted,'')) FROM assistant_configs;"
echo "=== 相关 settings ==="
sqlite3 "$DB" "SELECT key, substr(value,1,120) FROM settings WHERE key LIKE '%assistant%' OR key LIKE '%provider%' OR key LIKE '%model%';"
