"""A 管理台 API：登录、设置、敏感词、供应商、模型、知识库、辅助 AI、审计。"""
from __future__ import annotations

import json
import math
import re
from functools import wraps

import requests
from flask import Blueprint, jsonify, make_response, redirect, render_template, request

from shared import audit, captcha, config, db, model_client, security, utils

from . import helpers as hp

bp = Blueprint("admin", __name__)
API = "/admin/api"


# ---------------------------------------------------------------- 鉴权

def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not hp.current_admin():
            return utils.error("未登录", 401)
        if request.method in ("POST", "PUT", "DELETE", "PATCH") and not hp.origin_ok():
            return utils.error("非法来源", 403)
        return fn(*args, **kwargs)

    return wrapper


def page_require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not hp.current_admin():
            return redirect("/admin/login")
        return fn(*args, **kwargs)

    return wrapper


# ---------------------------------------------------------------- 页面

@bp.get("/admin/login")
def page_login():
    return render_template("login.html")


@bp.get("/admin/")
@page_require_admin
def page_index():
    return render_template("index.html")


@bp.get("/admin/api/config")
def api_config():
    return jsonify({
        "ok": True,
        "captcha": {
            "provider": config.CAPTCHA_PROVIDER if captcha.enabled() else "none",
            "site_key": captcha.site_key(),
        },
    })


# ---------------------------------------------------------------- 登录

def _recent_failures(ip: str) -> int:
    since = hp.fmt(hp.now().replace(microsecond=0))
    since = hp.fmt(hp.now() - __import__("datetime").timedelta(minutes=10))
    return db.fetch_one(
        hp.conn(),
        "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'admin.login_failed' AND ip = ? AND created_at > ?",
        (ip, since),
    )["n"]


@bp.post("/admin/api/login")
def api_login():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    username = str(body.get("username", "")).strip().lower()
    password = str(body.get("password", ""))
    ip = utils.client_ip()

    if not captcha.verify(str(body.get("captcha_token", "")), ip):
        return utils.error("人机验证未通过", 400)
    if _recent_failures(ip) >= 5:
        return utils.error("失败次数过多，请 15 分钟后再试", 429)

    row = db.fetch_one(hp.conn(), "SELECT * FROM admin_users WHERE username = ?", (username,))
    if not row or not security.verify_password(row["password_hash"], password):
        audit.write(hp.conn(), actor_type="admin", actor_id=row["id"] if row else None,
                    action="admin.login_failed", target_type="admin", ip=ip, detail={"username": username})
        return utils.error("账号或密码不对", 401)

    token, expires_at = hp.create_session(row["id"], ip)
    audit.write(hp.conn(), actor_type="admin", actor_id=row["id"], action="admin.login",
                target_type="admin", target_id=row["id"], ip=ip)
    resp = make_response(jsonify({"ok": True, "expires_at": expires_at, "username": row["username"]}))
    return hp.set_cookie(resp, token)


@bp.post("/admin/api/logout")
@require_admin
def api_logout():
    token = hp.session_token()
    if token:
        db.execute(hp.conn(), "DELETE FROM admin_sessions WHERE token_hash = ?", (security.hash_token(token),))
    resp = make_response(jsonify({"ok": True}))
    resp.delete_cookie(config.COOKIE_ADMIN_SESSION, path="/")
    return resp


@bp.get("/admin/api/me")
def api_me():
    row = hp.current_admin()
    if not row:
        return utils.error("未登录", 401)
    return jsonify({"ok": True, "username": row["username"], "role": row["role"]})


@bp.put("/admin/api/password")
@require_admin
def api_password():
    body = utils.json_body()
    old = str(body.get("old_password", ""))
    new = str(body.get("new_password", ""))
    row = hp.current_admin()
    if not security.verify_password(row["password_hash"], old):
        return utils.error("原密码不对", 400)
    if len(new) < 8 or not re.search(r"[A-Za-z]", new) or not re.search(r"\d", new):
        return utils.error("密码至少 8 位，且同时包含字母和数字", 400)
    db.execute(hp.conn(), "UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?",
               (security.hash_password(new), hp.fmt(hp.now()), row["id"]))
    db.execute(hp.conn(), "DELETE FROM admin_sessions WHERE admin_id = ?", (row["id"],))
    audit.write(hp.conn(), actor_type="admin", actor_id=row["id"], action="admin.password_changed",
                target_type="admin", target_id=row["id"], ip=utils.client_ip())
    resp = make_response(jsonify({"ok": True, "message": "密码已修改，请重新登录"}))
    resp.delete_cookie(config.COOKIE_ADMIN_SESSION, path="/")
    return resp


# ---------------------------------------------------------------- 设置

SETTING_KEYS = {
    "system_prompt": str,
    "defense_response": str,
    "local_first_enabled": bool,
    "max_context_messages": int,
    "external_timeout_seconds": int,
    "assistant_auto_apply": bool,
    "sensitive_cache_version": int,
    "model_cache_version": int,
    "sensitive_cache_ttl": int,
    "model_cache_ttl": int,
    "assistant_merge_enabled": bool,
    "assistant_merge_prompt": str,
}


@bp.get("/admin/api/settings")
@require_admin
def api_settings():
    return jsonify({"ok": True, "settings": hp.load_settings()})


@bp.put("/admin/api/settings")
@require_admin
def api_settings_update():
    body = utils.json_body()
    changed = {}
    for key, value in body.items():
        if key not in SETTING_KEYS:
            continue
        caster = SETTING_KEYS[key]
        try:
            value = caster(value) if caster is not bool else bool(value)
        except (TypeError, ValueError):
            return utils.error(f"字段 {key} 类型不对", 400)
        hp.save_setting(key, value)
        changed[key] = value
    if "assistant_auto_apply" in changed:
        db.execute(hp.conn(),
                   "UPDATE assistant_configs SET auto_apply = ?, updated_at = ?",
                   (1 if changed["assistant_auto_apply"] else 0, hp.fmt(hp.now())))
    if any(k in changed for k in ("system_prompt", "defense_response")):
        hp.bump_cache_version("model_cache_version")
    audit.write(hp.conn(), actor_type="admin", actor_id=hp.current_admin()["id"], action="settings.update",
                target_type="settings", ip=utils.client_ip(), detail={"keys": list(changed)})
    return jsonify({"ok": True, "changed": list(changed)})


# ---------------------------------------------------------------- 敏感词

@bp.get("/admin/api/sensitive-words")
@require_admin
def api_sensitive_list():
    q = request.args.get("q", "").strip()
    page = max(1, int(request.args.get("page", 1)))
    size = 200
    c = hp.conn()
    if q:
        rows = db.fetch_all(c, "SELECT * FROM sensitive_words WHERE word LIKE ? ORDER BY id DESC LIMIT ? OFFSET ?",
                            (f"%{q}%", size, (page - 1) * size))
        total = db.fetch_one(c, "SELECT COUNT(*) AS n FROM sensitive_words WHERE word LIKE ?", (f"%{q}%",))["n"]
    else:
        rows = db.fetch_all(c, "SELECT * FROM sensitive_words ORDER BY id DESC LIMIT ? OFFSET ?",
                            (size, (page - 1) * size))
        total = db.fetch_one(c, "SELECT COUNT(*) AS n FROM sensitive_words")["n"]
    return jsonify({"ok": True, "items": [dict(r) for r in rows], "total": total})


@bp.post("/admin/api/sensitive-words")
@require_admin
def api_sensitive_add():
    body = utils.json_body()
    word = utils.clean_text(body.get("word"), 64)
    if not word:
        return utils.error("词不能为空", 400)
    category = utils.clean_text(body.get("category"), 32) or "default"
    enabled = 1 if body.get("enabled", True) else 0
    c = hp.conn()
    if db.fetch_one(c, "SELECT id FROM sensitive_words WHERE word = ?", (word,)):
        return utils.error("已存在", 409)
    db.execute(c, "INSERT INTO sensitive_words(word, category, enabled) VALUES (?,?,?)", (word, category, enabled))
    hp.bump_cache_version("sensitive_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="sensitive_words.add",
                target_type="word", target_id=word, ip=utils.client_ip())
    return jsonify({"ok": True})


@bp.put("/admin/api/sensitive-words/<int:word_id>")
@require_admin
def api_sensitive_update(word_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM sensitive_words WHERE id = ?", (word_id,))
    if not row:
        return utils.error("不存在", 404)
    word = utils.clean_text(body.get("word"), 64) or row["word"]
    category = utils.clean_text(body.get("category"), 32) or row["category"]
    enabled = 1 if body.get("enabled", bool(row["enabled"])) else 0
    db.execute(c, "UPDATE sensitive_words SET word = ?, category = ?, enabled = ? WHERE id = ?",
               (word, category, enabled, word_id))
    hp.bump_cache_version("sensitive_cache_version")
    return jsonify({"ok": True})


@bp.delete("/admin/api/sensitive-words/<int:word_id>")
@require_admin
def api_sensitive_delete(word_id: int):
    db.execute(hp.conn(), "DELETE FROM sensitive_words WHERE id = ?", (word_id,))
    hp.bump_cache_version("sensitive_cache_version")
    return jsonify({"ok": True})


@bp.post("/admin/api/sensitive-words/bulk")
@require_admin
def api_sensitive_bulk():
    body = utils.json_body()
    words = body.get("words") or []
    replace = bool(body.get("replace"))
    if isinstance(words, str):
        words = [w.strip() for w in re.split(r"[\n,，;；]+", words) if w.strip()]
    if not isinstance(words, list):
        return utils.error("words 需要数组或文本", 400)
    cleaned = []
    for item in words[:5000]:
        word = utils.clean_text(item, 64)
        if word and word not in cleaned:
            cleaned.append(word)
    c = hp.conn()
    with db.transaction(c):
        if replace:
            c.execute("DELETE FROM sensitive_words")
        for word in cleaned:
            c.execute("INSERT OR IGNORE INTO sensitive_words(word) VALUES (?)", (word,))
    hp.bump_cache_version("sensitive_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="sensitive_words.bulk",
                target_type="word", ip=utils.client_ip(), detail={"count": len(cleaned), "replace": replace})
    return jsonify({"ok": True, "count": len(cleaned), "replace": replace})


# ---------------------------------------------------------------- 供应商

def _mask_key(cipher: str) -> str:
    plain = security.decrypt_field(cipher)
    if not plain:
        return ""
    return plain[:4] + "****" + plain[-4:] if len(plain) > 8 else "****"


@bp.get("/admin/api/providers")
@require_admin
def api_providers():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM provider_configs ORDER BY id DESC")
    items = []
    for row in rows:
        item = dict(row)
        item["api_key_masked"] = _mask_key(row["api_key_encrypted"])
        item.pop("api_key_encrypted", None)
        items.append(item)
    return jsonify({"ok": True, "items": items})


@bp.post("/admin/api/providers")
@require_admin
def api_provider_add():
    body = utils.json_body()
    name = utils.clean_text(body.get("provider_name"), 64)
    base_url = utils.clean_text(body.get("base_url"), 300).rstrip("/")
    key = str(body.get("api_key", "")).strip()
    if not name or not base_url or not key:
        return utils.error("provider_name / base_url / api_key 必填", 400)
    if not re.match(r"^https?://", base_url):
        return utils.error("base_url 要以 http(s):// 开头", 400)
    timeout = int(body.get("timeout_seconds") or 30)
    c = hp.conn()
    db.execute(c,
               "INSERT INTO provider_configs(provider_name, base_url, api_key_encrypted, timeout_seconds)"
               " VALUES (?,?,?,?)",
               (name, base_url, security.encrypt_field(key), timeout))
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="provider.add",
                target_type="provider", target_id=name, ip=utils.client_ip())
    return jsonify({"ok": True})


@bp.put("/admin/api/providers/<int:provider_id>")
@require_admin
def api_provider_update(provider_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM provider_configs WHERE id = ?", (provider_id,))
    if not row:
        return utils.error("不存在", 404)
    name = utils.clean_text(body.get("provider_name"), 64) or row["provider_name"]
    base_url = utils.clean_text(body.get("base_url"), 300).rstrip("/") or row["base_url"]
    key = str(body.get("api_key", "")).strip()
    cipher = security.encrypt_field(key) if key else row["api_key_encrypted"]
    timeout = int(body.get("timeout_seconds") or row["timeout_seconds"])
    enabled = 1 if body.get("enabled", bool(row["enabled"])) else 0
    db.execute(c,
               "UPDATE provider_configs SET provider_name=?, base_url=?, api_key_encrypted=?, timeout_seconds=?,"
               " enabled=?, updated_at=? WHERE id=?",
               (name, base_url, cipher, timeout, enabled, hp.fmt(hp.now()), provider_id))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


@bp.delete("/admin/api/providers/<int:provider_id>")
@require_admin
def api_provider_delete(provider_id: int):
    c = hp.conn()
    used = db.fetch_one(c, "SELECT COUNT(*) AS n FROM models WHERE provider_config_id = ?", (provider_id,))["n"]
    if used:
        return utils.error(f"还有 {used} 个模型在用这个供应商，先改绑", 409)
    db.execute(c, "DELETE FROM provider_configs WHERE id = ?", (provider_id,))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


@bp.post("/admin/api/providers/<int:provider_id>/test")
@require_admin
def api_provider_test(provider_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM provider_configs WHERE id = ?", (provider_id,))
    if not row:
        return utils.error("不存在", 404)
    key = security.decrypt_field(row["api_key_encrypted"])
    url = row["base_url"].rstrip("/") + "/models"
    try:
        resp = requests.get(url, headers={"Authorization": "Bearer " + key}, timeout=min(row["timeout_seconds"], 10))
        return jsonify({"ok": resp.status_code < 500, "status": resp.status_code, "snippet": resp.text[:200]})
    except Exception as err:
        return jsonify({"ok": False, "error": str(err)[:200]})


# ---------------------------------------------------------------- 模型

MODEL_FIELDS = (
    "name", "display_name", "provider_config_id", "model_identifier", "system_prompt",
    "temperature", "top_p", "max_tokens", "context_window", "tools_enabled", "knowledge_enabled",
    "visible_b", "visible_c", "b_price_input_per_1k", "b_price_output_per_1k", "b_free_quota_tokens",
    "status",
)


def _snapshot(row) -> dict:
    data = {key: row[key] for key in row.keys()}
    return data


def _version_model(model_id: int, summary: str, source: str, created_by: str = "admin") -> None:
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return
    version = int(row["current_version"] or 1)
    db.execute(c, "INSERT OR IGNORE INTO model_versions(model_id, version, snapshot_json, change_source,"
                 " change_summary, created_by) VALUES (?,?,?,?,?,?)",
               (model_id, version, json.dumps(_snapshot(row), ensure_ascii=False), source, summary, created_by))


@bp.get("/admin/api/models")
@require_admin
def api_models():
    q = request.args.get("q", "").strip()
    status = request.args.get("status", "").strip()
    sql = "SELECT * FROM models WHERE 1=1"
    params = []
    if q:
        sql += " AND (name LIKE ? OR display_name LIKE ?)"
        params += [f"%{q}%", f"%{q}%"]
    if status:
        sql += " AND status = ?"
        params.append(status)
    sql += " ORDER BY id DESC"
    rows = db.fetch_all(hp.conn(), sql, params)
    items = []
    for row in rows:
        item = dict(row)
        item["tools_enabled"] = json.loads(row["tools_enabled"] or "[]")
        items.append(item)
    return jsonify({"ok": True, "items": items})


@bp.post("/admin/api/models")
@require_admin
def api_model_add():
    body = utils.json_body()
    name = utils.clean_text(body.get("name"), 64)
    display_name = utils.clean_text(body.get("display_name"), 64) or name
    if not re.fullmatch(r"kagae-\d{4}", name or ""):
        return utils.error("模型名格式应为 kagae-XXXX", 400)
    c = hp.conn()
    if db.fetch_one(c, "SELECT id FROM models WHERE name = ?", (name,)):
        return utils.error("模型名已存在", 409)
    provider_id = body.get("provider_config_id") or None
    if provider_id:
        if not db.fetch_one(c, "SELECT id FROM provider_configs WHERE id = ?", (int(provider_id),)):
            return utils.error("供应商不存在", 400)
    tools = body.get("tools_enabled") or []
    db.execute(
        c,
        "INSERT INTO models(name, display_name, provider_config_id, model_identifier, system_prompt,"
        " temperature, top_p, max_tokens, context_window, tools_enabled, knowledge_enabled, visible_b,"
        " visible_c, b_price_input_per_1k, b_price_output_per_1k, b_free_quota_tokens, status, current_version)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
        (
            name,
            display_name,
            int(provider_id) if provider_id else None,
            utils.clean_text(body.get("model_identifier"), 200),
            str(body.get("system_prompt") or ""),
            float(body.get("temperature") or 0.7),
            float(body.get("top_p") or 1.0),
            int(body.get("max_tokens") or 1024),
            int(body.get("context_window") or 0),
            json.dumps(tools, ensure_ascii=False),
            1 if body.get("knowledge_enabled", True) else 0,
            1 if body.get("visible_b") else 0,
            1 if body.get("visible_c") else 0,
            int(body.get("b_price_input_per_1k") or 0),
            int(body.get("b_price_output_per_1k") or 0),
            body.get("b_free_quota_tokens"),
            "draft" if body.get("status", "draft") == "draft" else body.get("status"),
        ),
    )
    model_id = db.fetch_one(c, "SELECT id FROM models WHERE name = ?", (name,))["id"]
    _version_model(model_id, "创建模型", "manual")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.add",
                target_type="model", target_id=name, ip=utils.client_ip())
    return jsonify({"ok": True, "id": model_id})


@bp.get("/admin/api/models/<int:model_id>")
@require_admin
def api_model_detail(model_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return utils.error("不存在", 404)
    item = dict(row)
    item["tools_enabled"] = json.loads(row["tools_enabled"] or "[]")
    versions = [dict(v) for v in db.fetch_all(
        c, "SELECT id, version, change_source, change_summary, created_by, created_at"
           " FROM model_versions WHERE model_id = ? ORDER BY version DESC", (model_id,))]
    return jsonify({"ok": True, "model": item, "versions": versions})


@bp.put("/admin/api/models/<int:model_id>")
@require_admin
def api_model_update(model_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return utils.error("不存在", 404)

    fields = {}
    for key in MODEL_FIELDS:
        if key in body:
            fields[key] = body[key]
    if not fields:
        return utils.error("没有要修改的字段", 400)

    assignments = []
    params = []
    for key, value in fields.items():
        if key in ("visible_b", "visible_c", "knowledge_enabled"):
            value = 1 if value else 0
        elif key == "tools_enabled":
            value = json.dumps(value if isinstance(value, list) else [], ensure_ascii=False)
        elif key in ("temperature", "top_p"):
            value = float(value)
        elif key in ("max_tokens", "context_window", "b_price_input_per_1k", "b_price_output_per_1k", "b_free_quota_tokens"):
            value = int(value) if value not in (None, "") else None
        elif key == "provider_config_id":
            value = int(value) if value else None
        assignments.append(f"{key} = ?")
        params.append(value)

    new_version = int(row["current_version"] or 1) + 1
    assignments.append("current_version = ?")
    params.append(new_version)
    assignments.append("updated_at = ?")
    params.append(hp.fmt(hp.now()))
    params.append(model_id)
    db.execute(c, f"UPDATE models SET {', '.join(assignments)} WHERE id = ?", params)
    _version_model(model_id, "手动修改", "manual")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.update",
                target_type="model", target_id=str(model_id), ip=utils.client_ip(), detail={"fields": list(fields)})
    return jsonify({"ok": True, "version": new_version})


@bp.post("/admin/api/models/<int:model_id>/publish")
@require_admin
def api_model_publish(model_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return utils.error("不存在", 404)
    visible_b = 1 if body.get("visible_b", True) else 0
    visible_c = 1 if body.get("visible_c", True) else 0
    if not (visible_b or visible_c):
        return utils.error("至少选一个可见渠道", 400)
    db.execute(c, "UPDATE models SET visible_b=?, visible_c=?, status='published', published_at=?, updated_at=?,"
               " current_version = current_version + 1 WHERE id=?",
               (visible_b, visible_c, hp.fmt(hp.now()), hp.fmt(hp.now()), model_id))
    _version_model(model_id, "发布", "manual")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.publish",
                target_type="model", target_id=str(model_id), ip=utils.client_ip(),
                detail={"visible_b": visible_b, "visible_c": visible_c})
    return jsonify({"ok": True})


@bp.post("/admin/api/models/<int:model_id>/disable")
@require_admin
def api_model_disable(model_id: int):
    c = hp.conn()
    db.execute(c, "UPDATE models SET status='disabled', visible_b=0, visible_c=0, updated_at=?,"
               " current_version = current_version + 1 WHERE id=?",
               (hp.fmt(hp.now()), model_id))
    _version_model(model_id, "下线", "manual")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.disable",
                target_type="model", target_id=str(model_id), ip=utils.client_ip())
    return jsonify({"ok": True})


@bp.delete("/admin/api/models/<int:model_id>")
@require_admin
def api_model_delete(model_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return utils.error("不存在", 404)
    if row["status"] == "published":
        return utils.error("已发布模型先下架再删除", 409)
    db.execute(c, "DELETE FROM models WHERE id = ?", (model_id,))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


@bp.get("/admin/api/models/<int:model_id>/versions")
@require_admin
def api_model_versions(model_id: int):
    rows = db.fetch_all(hp.conn(),
                        "SELECT id, version, change_source, change_summary, created_by, created_at"
                        " FROM model_versions WHERE model_id = ? ORDER BY version DESC", (model_id,))
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/admin/api/models/<int:model_id>/rollback")
@require_admin
def api_model_rollback(model_id: int):
    body = utils.json_body()
    version = int(body.get("version") or 0)
    c = hp.conn()
    snapshot_row = db.fetch_one(c, "SELECT * FROM model_versions WHERE model_id = ? AND version = ?",
                                (model_id, version))
    if not snapshot_row:
        return utils.error("版本不存在", 404)
    snap = json.loads(snapshot_row["snapshot_json"])
    current = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not current:
        return utils.error("模型不存在", 404)
    before = _snapshot(current)
    fields = ["display_name", "provider_config_id", "model_identifier", "system_prompt", "temperature",
              "top_p", "max_tokens", "context_window", "tools_enabled", "knowledge_enabled",
              "visible_b", "visible_c", "b_price_input_per_1k", "b_price_output_per_1k",
              "b_free_quota_tokens", "status"]
    assignments = ", ".join(f"{key} = ?" for key in fields)
    params = [snap.get(key) for key in fields]
    new_version = int(current["current_version"] or 1) + 1
    params += [new_version, hp.fmt(hp.now()), model_id]
    db.execute(c, f"UPDATE models SET {assignments}, current_version = ?, updated_at = ? WHERE id = ?", params)
    _version_model(model_id, f"回滚到 v{version}", "rollback")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.rollback",
                target_type="model", target_id=str(model_id), ip=utils.client_ip(),
                detail={"from_version": version, "before": before})
    return jsonify({"ok": True, "version": new_version})


# ---------------------------------------------------------------- 模型参数

@bp.get("/admin/api/model-params")
@require_admin
def api_model_params():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM model_params ORDER BY id")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.put("/admin/api/model-params")
@require_admin
def api_model_params_update():
    body = utils.json_body()
    params = body.get("params") or {}
    c = hp.conn()
    for key, value in params.items():
        db.execute(c, "UPDATE model_params SET param_value = ?, updated_at = ? WHERE param_key = ?",
                   (float(value), hp.fmt(hp.now()), key))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


# ---------------------------------------------------------------- 知识库

@bp.post("/admin/api/knowledge/docs")
@require_admin
def api_knowledge_upload():
    import hashlib

    if "file" in request.files:
        file = request.files["file"]
        raw = file.read()
        filename = file.filename or "upload.txt"
    else:
        body = utils.json_body()
        raw = str(body.get("content", "")).encode("utf-8")
        filename = utils.clean_text(body.get("filename"), 200) or "pasted.txt"
    if len(raw) > 2 * 1024 * 1024:
        return utils.error("文件太大（上限 2MB）", 413)
    try:
        content = raw.decode("utf-8")
    except UnicodeDecodeError:
        return utils.error("只支持 UTF-8 文本", 400)
    if not content.strip():
        return utils.error("内容为空", 400)
    if "\x00" in content:
        return utils.error("疑似二进制文件", 400)
    content_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
    c = hp.conn()
    db.execute(c,
               "INSERT INTO knowledge_docs(filename, content, content_hash, char_count) VALUES (?,?,?,?)",
               (filename, content, content_hash, len(content)))
    doc_id = db.fetch_one(c, "SELECT id FROM knowledge_docs WHERE content_hash = ?", (content_hash,))["id"]
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="knowledge.upload",
                target_type="doc", target_id=str(doc_id), ip=utils.client_ip())
    return jsonify({"ok": True, "id": doc_id, "char_count": len(content)})


@bp.get("/admin/api/knowledge/docs")
@require_admin
def api_knowledge_list():
    rows = db.fetch_all(hp.conn(),
                        "SELECT id, filename, char_count, status, created_at FROM knowledge_docs ORDER BY id DESC")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.get("/admin/api/knowledge/docs/<int:doc_id>")
@require_admin
def api_knowledge_detail(doc_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT id, filename, char_count, status, created_at, content FROM knowledge_docs WHERE id = ?", (doc_id,))
    if not row:
        return utils.error("不存在", 404)
    data = dict(row)
    data["content"] = data["content"][:2000]
    items = [dict(r) for r in db.fetch_all(c, "SELECT * FROM knowledge_items WHERE doc_id = ? ORDER BY id DESC", (doc_id,))]
    return jsonify({"ok": True, "doc": data, "items": items})


@bp.delete("/admin/api/knowledge/docs/<int:doc_id>")
@require_admin
def api_knowledge_delete(doc_id: int):
    c = hp.conn()
    db.execute(c, "DELETE FROM knowledge_items WHERE doc_id = ?", (doc_id,))
    db.execute(c, "DELETE FROM learning_jobs WHERE doc_id = ?", (doc_id,))
    db.execute(c, "DELETE FROM knowledge_docs WHERE id = ?", (doc_id,))
    return jsonify({"ok": True})


@bp.post("/admin/api/knowledge/docs/<int:doc_id>/learn")
@require_admin
def api_knowledge_learn(doc_id: int):
    body = utils.json_body()
    mode = str(body.get("mode", "auto"))
    chunk_size = int(body.get("chunk_size") or 2000)
    c = hp.conn()
    doc = db.fetch_one(c, "SELECT * FROM knowledge_docs WHERE id = ?", (doc_id,))
    if not doc:
        return utils.error("文档不存在", 404)
    config_row = db.fetch_one(c, "SELECT * FROM assistant_configs LIMIT 1")
    if not config_row or not config_row["enabled"] or not config_row["auto_learn_enabled"]:
        return utils.error("辅助 AI 或自动学习未启用", 409)
    total = max(1, math.ceil(doc["char_count"] / max(1, chunk_size)))
    db.execute(c,
               "INSERT INTO learning_jobs(doc_id, mode, status, total_chunks) VALUES (?,?, 'pending', ?)",
               (doc_id, mode, total))
    job_id = db.fetch_one(c, "SELECT id FROM learning_jobs WHERE doc_id = ? ORDER BY id DESC LIMIT 1", (doc_id,))["id"]
    return jsonify({"ok": True, "job_id": job_id, "total_chunks": total})


@bp.get("/admin/api/knowledge/jobs/<int:job_id>")
@require_admin
def api_knowledge_job(job_id: int):
    row = db.fetch_one(hp.conn(), "SELECT * FROM learning_jobs WHERE id = ?", (job_id,))
    if not row:
        return utils.error("不存在", 404)
    return jsonify({"ok": True, "job": dict(row)})


@bp.get("/admin/api/knowledge/items")
@require_admin
def api_knowledge_items():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM knowledge_items ORDER BY id DESC LIMIT 500")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/admin/api/knowledge/items")
@require_admin
def api_knowledge_item_add():
    body = utils.json_body()
    c = hp.conn()
    db.execute(c,
               "INSERT INTO knowledge_items(doc_id, model_id, item_type, question, answer, summary, keywords,"
               " source_text, enabled) VALUES (?,?,?,?,?,?,?,?,?)",
               (body.get("doc_id"), body.get("model_id"), body.get("item_type", "qa"),
                utils.clean_text(body.get("question"), 500), str(body.get("answer") or ""),
                str(body.get("summary") or ""), utils.clean_text(body.get("keywords"), 200),
                str(body.get("source_text") or ""), 1 if body.get("enabled", True) else 0))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


@bp.put("/admin/api/knowledge/items/<int:item_id>")
@require_admin
def api_knowledge_item_update(item_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM knowledge_items WHERE id = ?", (item_id,))
    if not row:
        return utils.error("不存在", 404)
    db.execute(c,
               "UPDATE knowledge_items SET question=?, answer=?, summary=?, keywords=?, enabled=?, updated_at=?"
               " WHERE id=?",
               (utils.clean_text(body.get("question"), 500) or row["question"], str(body.get("answer") or row["answer"]),
                str(body.get("summary") or row["summary"]), utils.clean_text(body.get("keywords"), 200) or row["keywords"],
                1 if body.get("enabled", bool(row["enabled"])) else 0, hp.fmt(hp.now()), item_id))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


@bp.delete("/admin/api/knowledge/items/<int:item_id>")
@require_admin
def api_knowledge_item_delete(item_id: int):
    db.execute(hp.conn(), "DELETE FROM knowledge_items WHERE id = ?", (item_id,))
    hp.bump_cache_version("model_cache_version")
    return jsonify({"ok": True})


# ---------------------------------------------------------------- 辅助 AI

@bp.get("/admin/api/assistant/config")
@require_admin
def api_assistant_config():
    row = db.fetch_one(hp.conn(), "SELECT * FROM assistant_configs LIMIT 1")
    if not row:
        return utils.error("未初始化", 404)
    item = dict(row)
    item.pop("search_api_key_encrypted", None)
    item["allowed_actions"] = json.loads(item["allowed_actions_json"] or "[]")
    item.pop("allowed_actions_json", None)
    return jsonify({"ok": True, "config": item})


@bp.put("/admin/api/assistant/config")
@require_admin
def api_assistant_config_update():
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM assistant_configs LIMIT 1")
    if not row:
        return utils.error("未初始化", 404)
    allowed = body.get("allowed_actions", json.loads(row["allowed_actions_json"] or "[]"))
    db.execute(c,
               "UPDATE assistant_configs SET enabled=?, auto_learn_enabled=?, auto_apply=?, allowed_actions_json=?,"
               " search_provider=?, updated_at=? WHERE id=?",
               (1 if body.get("enabled", bool(row["enabled"])) else 0,
                1 if body.get("auto_learn_enabled", bool(row["auto_learn_enabled"])) else 0,
                1 if body.get("auto_apply", bool(row["auto_apply"])) else 0,
                json.dumps(allowed, ensure_ascii=False),
                utils.clean_text(body.get("search_provider"), 64) or row["search_provider"],
                hp.fmt(hp.now()), row["id"]))
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.config",
                target_type="assistant", target_id=str(row["id"]), ip=utils.client_ip(),
                detail={"enabled": body.get("enabled"), "auto_learn": body.get("auto_learn_enabled")})
    return jsonify({"ok": True})


def _toggle_assistant(field: str, value: int, action: str):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT id FROM assistant_configs LIMIT 1")
    if not row:
        return utils.error("未初始化", 404)
    db.execute(c, f"UPDATE assistant_configs SET {field} = ?, last_toggled_by = 'admin', last_toggled_at = ?,"
                 " updated_at = ? WHERE id = ?", (value, hp.fmt(hp.now()), hp.fmt(hp.now()), row["id"]))
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action=action,
                target_type="assistant", target_id=str(row["id"]), ip=utils.client_ip())
    return jsonify({"ok": True, field: value})


@bp.post("/admin/api/assistant/enable")
@require_admin
def api_assistant_enable():
    return _toggle_assistant("enabled", 1, "assistant.enable")


@bp.post("/admin/api/assistant/disable")
@require_admin
def api_assistant_disable():
    return _toggle_assistant("enabled", 0, "assistant.disable")


@bp.post("/admin/api/assistant/auto-learn/enable")
@require_admin
def api_autolearn_enable():
    return _toggle_assistant("auto_learn_enabled", 1, "assistant.autolearn_enable")


@bp.post("/admin/api/assistant/auto-learn/disable")
@require_admin
def api_autolearn_disable():
    return _toggle_assistant("auto_learn_enabled", 0, "assistant.autolearn_disable")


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
        job_id = db.fetch_one(c, "SELECT id FROM learning_jobs WHERE doc_id = ? ORDER BY id DESC LIMIT 1",
                              (doc_id,))["id"]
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
            prompt = "请以「" + str(arch) + "」架构给出一个实现方案，需求：" + query
            text = ""
            if provider and model_row and model_row["model_identifier"]:
                try:
                    text = model_client.chat(provider, model_row["model_identifier"],
                                             [{"role": "user", "content": prompt}],
                                             temperature=0.6, max_tokens=1200)
                except Exception:
                    text = ""
            if not text:
                text = "（未配置上游模型，草稿为空）\n需求：" + query
            db.execute(c,
                       "INSERT INTO drafts(source, model_id, title, content, meta_json) VALUES ('assistant',?,?,?,?)",
                       (model_row["id"] if model_row else None, query[:30] + " · " + str(arch), text,
                        json.dumps({"arch": arch, "query": query}, ensure_ascii=False)))
            created.append(str(arch))
        audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="assistant.generate",
                    target_type="draft", ip=utils.client_ip(), detail={"count": len(created)})
        return jsonify({"ok": True, "drafts": created})

    if task_type == "search":
        return utils.error("搜索供应商未配置（管理台设置 search_provider 后再试）", 409)

    return utils.error("未知任务类型", 400)


@bp.get("/admin/api/assistant/actions")
@require_admin
def api_assistant_actions():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM assistant_actions ORDER BY id DESC LIMIT 100")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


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


@bp.get("/admin/api/drafts")
@require_admin
def api_drafts():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM drafts ORDER BY id DESC LIMIT 100")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/admin/api/drafts/<int:draft_id>/discard")
@require_admin
def api_draft_discard(draft_id: int):
    db.execute(hp.conn(), "UPDATE drafts SET status='discarded', updated_at=? WHERE id=?",
               (hp.fmt(hp.now()), draft_id))
    return jsonify({"ok": True})


@bp.post("/admin/api/drafts/<int:draft_id>/apply")
@require_admin
def api_draft_apply(draft_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM drafts WHERE id = ?", (draft_id,))
    if not row:
        return utils.error("草稿不存在", 404)
    if row["status"] != "draft":
        return utils.error("草稿状态不可应用", 409)
    if body.get("target_type") == "knowledge":
        db.execute(c, "INSERT INTO knowledge_items(doc_id, item_type, summary, source_text) VALUES (NULL,'manual',?,?)",
                   (row["title"], row["content"]))
    db.execute(c, "UPDATE drafts SET status='applied', updated_at=? WHERE id=?", (hp.fmt(hp.now()), draft_id))
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="draft.apply",
                target_type="draft", target_id=str(draft_id), ip=utils.client_ip())
    return jsonify({"ok": True})


# ---------------------------------------------------------------- 模型对话调试

def _provider_of(c, model_row):
    if not model_row or not model_row["provider_config_id"]:
        return None
    prow = db.fetch_one(c, "SELECT * FROM provider_configs WHERE id = ? AND enabled = 1",
                        (model_row["provider_config_id"],))
    if not prow:
        return None
    return {
        "base_url": prow["base_url"],
        "api_key": security.decrypt_field(prow["api_key_encrypted"]),
        "timeout_seconds": prow["timeout_seconds"],
    }


def _clean_bias(raw) -> dict:
    """{"1234": 50} → 只保留合法 token id 与 -100..100 的整数偏置。"""
    if not isinstance(raw, dict):
        return {}
    result = {}
    for key, value in raw.items():
        key = str(key).strip()
        if not key.lstrip("-").isdigit():
            continue
        try:
            bias = int(value)
        except (TypeError, ValueError):
            continue
        if -100 <= bias <= 100:
            result[key] = bias
    return result


@bp.post("/admin/api/playground/chat")
@require_admin
def api_playground_chat():
    body = utils.json_body()
    messages = body.get("messages") or []
    if not isinstance(messages, list) or not messages:
        return utils.error("messages 不能为空", 400)
    c = hp.conn()
    model_row = None
    if body.get("model_id"):
        model_row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (int(body["model_id"]),))
    if not model_row:
        model_row = db.fetch_one(c, "SELECT * FROM models ORDER BY id LIMIT 1")
    if not model_row:
        return utils.error("还没有模型", 404)
    provider = _provider_of(c, model_row)
    if not provider:
        return utils.error("模型没有可用的供应商", 409)
    if not model_row["model_identifier"]:
        return utils.error("模型没有填上游模型名", 409)

    system_prompt = body.get("system_prompt")
    if system_prompt is None:
        system_prompt = model_row["system_prompt"] or ""
    bias = _clean_bias(body.get("logit_bias")) or _clean_bias(json.loads(model_row["logit_bias"] or "{}"))
    temperature = float(body.get("temperature", model_row["temperature"]))
    top_p = float(body.get("top_p", model_row["top_p"]))
    max_tokens = int(body.get("max_tokens", model_row["max_tokens"]))
    clean_messages = [{"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")}
                      for m in messages[-20:] if m.get("content")]

    try:
        reply = model_client.chat(provider, model_row["model_identifier"],
                                   ([{"role": "system", "content": system_prompt}] if system_prompt else []) + clean_messages,
                                   temperature=temperature, max_tokens=max_tokens, top_p=top_p, logit_bias=bias)
    except Exception as err:
        return jsonify({"ok": False, "error": "上游调用失败：" + str(err)[:200]}), 502

    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.playground",
                target_type="model", target_id=str(model_row["id"]), ip=utils.client_ip(),
                detail={"bias_tokens": list(bias.keys())})
    return jsonify({"ok": True, "reply": reply, "model": model_row["name"],
                    "logit_bias": bias, "temperature": temperature, "top_p": top_p})


@bp.post("/admin/api/models/<int:model_id>/logit-bias")
@require_admin
def api_model_logit_bias(model_id: int):
    body = utils.json_body()
    bias = _clean_bias(body.get("logit_bias") if "logit_bias" in body else body.get("bias"))
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return utils.error("模型不存在", 404)
    new_version = int(row["current_version"] or 1) + 1
    db.execute(c, "UPDATE models SET logit_bias=?, current_version=?, updated_at=? WHERE id=?",
               (json.dumps(bias, ensure_ascii=False), new_version, hp.fmt(hp.now()), model_id))
    _version_model(model_id, "调整 Token 概率", "manual")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.logit_bias",
                target_type="model", target_id=str(model_id), ip=utils.client_ip(),
                detail={"tokens": len(bias), "version": new_version})
    return jsonify({"ok": True, "logit_bias": bias, "version": new_version})

# ---------------------------------------------------------------- 审计

@bp.get("/admin/api/audit")
@require_admin
def api_audit():
    action = request.args.get("action", "")
    rows = audit.query(hp.conn(), limit=200, action=action)
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})
