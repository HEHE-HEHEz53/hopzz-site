$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\admin\routes_admin.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

# 1) 导入 model_client / security 已在顶部导入 security；补 model_client
Rep "from shared import audit, captcha, config, db, security, utils" "from shared import audit, captcha, config, db, model_client, security, utils" '导入 model_client'

# 2) assistant/run
$runCode = @'

@bp.post("/admin/api/assistant/run")
@require_admin
def api_assistant_run():
    body = utils.json_body()
    task_type = str(body.get("task_type") or "learn")
    c = hp.conn()
    cfg_row = db.fetch_one(c, "SELECT * FROM assistant_configs LIMIT 1")
    if not cfg_row or not cfg_row["enabled"]:
        return utils.error("辅助 AI 未启用", 409)

    if task_type == "learn":
        doc_id = int(body.get("doc_id") or 0)
        doc = db.fetch_one(c, "SELECT * FROM knowledge_docs WHERE id = ?", (doc_id,))
        if not doc:
            return utils.error("文档不存在", 404)
        chunk_size = int(body.get("chunk_size") or 2000)
        total = max(1, math.ceil(doc["char_count"] / max(1, chunk_size)))
        db.execute(c, "INSERT INTO learning_jobs(doc_id, mode, status, total_chunks) VALUES (?,?, 'pending', ?)",
                   (doc_id, str(body.get("mode") or "auto"), total))
        job_id = db.fetch_one(c, "SELECT id FROM learning_jobs WHERE doc_id = ? ORDER BY id DESC LIMIT 1", (doc_id,))["id"]
        audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.learn",
                    target_type="doc", target_id=str(doc_id), ip=utils.client_ip())
        return jsonify({"ok": True, "job_id": job_id, "total_chunks": total})

    if task_type == "generate":
        query = utils.clean_text(body.get("query"), 4000)
        if not query:
            return utils.error("query 不能为空", 400)
        model_row = None
        if body.get("model_id"):
            model_row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (int(body["model_id"]),))
        if not model_row:
            model_row = db.fetch_one(c, "SELECT * FROM models ORDER BY (provider_config_id IS NULL), id LIMIT 1")
        provider = None
        if model_row and model_row["provider_config_id"]:
            prow = db.fetch_one(c, "SELECT * FROM provider_configs WHERE id = ? AND enabled = 1",
                                (model_row["provider_config_id"],))
            if prow:
                provider = {"base_url": prow["base_url"],
                            "api_key": security.decrypt_field(prow["api_key_encrypted"]),
                            "timeout_seconds": prow["timeout_seconds"]}
        architectures = body.get("architectures") or ["default"]
        created = []
        for arch in architectures[:3]:
            prompt = f"请以「{arch}」架构给出一个实现方案，需求：{query}"
            text = ""
            if provider and model_row and model_row["model_identifier"]:
                try:
                    text = model_client.chat(provider, model_row["model_identifier"],
                                             [{"role": "user", "content": prompt}], temperature=0.6, max_tokens=1200)
                except Exception as err:
                    text = ""
            if not text:
                text = "（未配置上游模型，草稿为空）\n需求：" + query
            db.execute(c, "INSERT INTO drafts(source, model_id, title, content, meta_json) VALUES ('assistant',?,?,?,?)",
                       (model_row["id"] if model_row else None, f"{query[:30]} · {arch}", text,
                        json.dumps({"arch": arch, "query": query}, ensure_ascii=False)))
            created.append(arch)
        audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.generate",
                    target_type="draft", ip=utils.client_ip(), detail={"count": len(created)})
        return jsonify({"ok": True, "drafts": created})

    if task_type == "search":
        return utils.error("搜索供应商未配置（管理台设置 search_provider 后再试）", 409)

    return utils.error("未知任务类型", 400)

'@
Rep @'
@bp.get("/admin/api/assistant/actions")
'@, ($runCode + @'
@bp.get("/admin/api/assistant/actions")
'@) 'assistant/run 路由'

# 3) rollback 真正生效
$oldRollback = @'
@bp.post("/admin/api/assistant/actions/<int:action_id>/rollback")
@require_admin
def api_assistant_rollback(action_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM assistant_actions WHERE id = ?", (action_id,))
    if not row:
        return utils.error("操作不存在", 404)
    if not row["before_json"]:
        return utils.error("该操作没有可回滚的快照", 409)
    db.execute(c,
               "INSERT INTO assistant_actions(assistant_config_id, action_type, target_type, target_id, before_json,"
               " after_json, applied, rollback_of) VALUES (?,?,?,?,?,?,0,?)",
               (row["assistant_config_id"], row["action_type"] + "_rollback", row["target_type"], row["target_id"],
                row["after_json"], row["before_json"], action_id))
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.rollback",
                target_type="action", target_id=str(action_id), ip=utils.client_ip())
    return jsonify({"ok": True, "message": "已生成回滚记录（P5 阶段由 worker 应用）"})
'@
$newRollback = @'
@bp.post("/admin/api/assistant/actions/<int:action_id>/rollback")
@require_admin
def api_assistant_rollback(action_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM assistant_actions WHERE id = ?", (action_id,))
    if not row:
        return utils.error("操作不存在", 404)
    if not row["before_json"]:
        return utils.error("该操作没有可回滚的快照", 409)
    if row["applied"] and row["action_type"] == "knowledge_update":
        try:
            after = json.loads(row["after_json"] or "{}")
        except ValueError:
            after = {}
        ids = [int(i) for i in (after.get("created_items") or []) if str(i).isdigit()]
        removed = 0
        for item_id in ids:
            db.execute(c, "DELETE FROM knowledge_items WHERE id = ?", (item_id,))
            removed += 1
        db.execute(c, "UPDATE assistant_actions SET applied = 0 WHERE id = ?", (action_id,))
        db.execute(c,
                   "INSERT INTO assistant_actions(assistant_config_id, action_type, target_type, target_id,"
                   " before_json, after_json, applied, rollback_of) VALUES (?,?,?,?,?,?,1,?)",
                   (row["assistant_config_id"], "knowledge_rollback", row["target_type"], row["target_id"],
                    row["after_json"], row["before_json"], action_id))
        hp.bump_cache_version("model_cache_version")
        audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.rollback",
                    target_type="action", target_id=str(action_id), ip=utils.client_ip(),
                    detail={"removed_items": removed})
        return jsonify({"ok": True, "removed_items": removed, "message": f"已回滚，删除 {removed} 条知识"})

    db.execute(c,
               "INSERT INTO assistant_actions(assistant_config_id, action_type, target_type, target_id, before_json,"
               " after_json, applied, rollback_of) VALUES (?,?,?,?,?,?,0,?)",
               (row["assistant_config_id"], row["action_type"] + "_rollback", row["target_type"], row["target_id"],
                row["after_json"], row["before_json"], action_id))
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.rollback",
                target_type="action", target_id=str(action_id), ip=utils.client_ip())
    return jsonify({"ok": True, "message": "已生成回滚记录"})
'@
Rep $oldRollback $newRollback '回滚真正删除条目'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --version | Out-Null
"routes_admin.py 已更新"
