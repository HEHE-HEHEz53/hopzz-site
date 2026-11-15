"""多项目合并：把选中的多个项目整合成一个新项目，原项目保持不变。

- 结构合并（始终执行）：汇总模块、字段、片段、文件清单，写进新项目
- AI 报告（可选）：有可用模型时，让模型输出一份合并建议/结构规划
"""

from __future__ import annotations

import json
import os
import secrets
import shutil
import sqlite3
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, HTTPException

import core
import projects as projects_mod

router = APIRouter()


def _read(project_id: str) -> dict[str, Any]:
    return core.read_project(project_id)


def _files_of(project_id: str) -> list[dict[str, Any]]:
    base = core.safe_project_path(project_id)
    items: list[dict[str, Any]] = []
    for root, _dirs, files in os.walk(base):
        for name in files:
            if name == "project.json":
                continue
            full = Path(root) / name
            try:
                rel = full.relative_to(base).as_posix()
            except ValueError:
                continue
            items.append({"path": rel, "size": full.stat().st_size})
    return items


def _active_provider() -> dict[str, Any] | None:
    """读取当前默认 AI 服务商（凭据只在服务端）。"""
    try:
        conn = sqlite3.connect(core.DB_PATH)
        conn.row_factory = sqlite3.Row
    except sqlite3.Error:
        return None
    try:
        row = conn.execute(
            "SELECT * FROM ai_providers WHERE api_key <> '' ORDER BY is_default DESC, rowid LIMIT 1"
        ).fetchone()
        if row is None:
            row = conn.execute(
                "SELECT * FROM ai_providers WHERE is_default = 1 LIMIT 1"
            ).fetchone()
        if row is None:
            return None
        data = dict(row)
        data["api_key"] = data.get("api_key") or os.getenv("studio_ai_key", "")
        return data if data.get("api_key") else None
    finally:
        conn.close()


def _ai_report(provider: dict[str, Any], prompt: str) -> str:
    base_url = str(provider.get("base_url") or "").rstrip("/")
    model = str(provider.get("model") or "")
    if not base_url or not model:
        return ""
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "你是一个创作项目整理助手，输出简洁的中文 Markdown 报告。"},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
        "max_tokens": 1200,
    }
    req = urllib.request.Request(
        base_url + "/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + str(provider.get("api_key")),
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        choices = data.get("choices") or []
        if choices:
            return str((choices[0].get("message") or {}).get("content") or "").strip()
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, OSError):
        return ""
    return ""


@router.post("/api/ai/merge-projects")
async def merge_projects(body: dict = Body(default={})) -> Any:
    """把多个项目合并成一个新项目；原项目不动。"""
    raw_ids = body.get("projectIds") or []
    if not isinstance(raw_ids, list):
        raise HTTPException(status_code=400, detail="projectIds 必须是数组")
    ids: list[str] = []
    for item in raw_ids[:20]:
        value = str(item or "").strip()
        if value and value not in ids:
            ids.append(value)
    if not ids:
        raise HTTPException(status_code=400, detail="至少选择一个项目")

    sources = []
    for project_id in ids:
        try:
            sources.append(_read(project_id))
        except HTTPException:
            raise HTTPException(status_code=404, detail=f"项目不存在：{project_id}")
        except Exception:
            raise HTTPException(status_code=500, detail=f"项目读取失败：{project_id}")

    name = str(body.get("name") or "").strip()[:80]
    if not name:
        stem = sources[0].get("name") or "合并"
        name = f"{stem} 合集" if len(sources) == 1 else f"{stem} 等 {len(sources)} 个项目"

    # 类型：取多数
    types = [str(item.get("type") or "other") for item in sources]
    project_type = max(set(types), key=types.count) if types else "other"
    if project_type not in projects_mod.TYPES:
        project_type = "other"

    # 模块：并集（现在任何项目都能装任何插件）
    modules: list[str] = []
    for item in sources:
        for module_id in item.get("modules") or []:
            if module_id in projects_mod.MODULES and module_id not in modules:
                modules.append(module_id)
    if "meta" in projects_mod.MODULES and "meta" not in modules:
        modules.insert(0, "meta")

    new_id = projects_mod._new_project_id()
    base = core.safe_project_path(new_id)
    base.mkdir(parents=True, exist_ok=True)

    merged_modules_data: dict[str, Any] = {}
    merged_fields: dict[str, Any] = {}
    snapshot_dir = base / "sources"
    snapshot_dir.mkdir(exist_ok=True)

    summary_lines = []
    for item in sources:
        pid = str(item.get("id"))
        (snapshot_dir / f"{pid}.json").write_text(
            json.dumps(item, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        merged_fields[f"merge.{pid}"] = {
            "name": item.get("name") or pid,
            "type": item.get("type") or "other",
            "summary": item.get("summary") or "",
            "fields": item.get("fields") or {},
        }
        files = _files_of(pid)
        summary_lines.append(
            f"- **{item.get('name') or pid}**（{item.get('type') or 'other'}，"
            f"{len(item.get('modules') or [])} 个插件，{len(files)} 个文件）"
        )
        # 逐插件汇总数据
        for module_id, value in (item.get("modulesData") or {}).items():
            if module_id.startswith("__"):
                continue
            bucket = merged_modules_data.setdefault(module_id, {})
            if isinstance(bucket, dict):
                bucket[pid] = value

    merged_modules_data["__merge"] = {
        "from": ids,
        "at": core.now_iso(),
        "sources": [
            {"id": item.get("id"), "name": item.get("name"), "type": item.get("type")}
            for item in sources
        ],
    }

    data: dict[str, Any] = {
        "id": new_id,
        "name": name,
        "type": project_type,
        "createdAt": core.now_iso(),
        "updatedAt": core.now_iso(),
        "tags": ["合并"],
        "summary": body.get("summary") or f"由 {len(sources)} 个项目合并",
        "modules": modules,
        "fields": merged_fields,
        "modulesData": merged_modules_data,
        "cover": "",
        "sections": [],
    }
    core.write_project(new_id, data)

    # 报告
    report_used_ai = False
    report = [
        f"# 合并报告 · {name}",
        "",
        f"- 新项目：`{new_id}`",
        f"- 来源：{len(sources)} 个（原项目全部保留，未做任何修改）",
        f"- 时间：{core.now_iso()}",
        "",
        "## 来源项目",
        *summary_lines,
        "",
        "## 可用插件（并集）",
        "、".join(
            (projects_mod.MODULES.get(module_id) or {}).get("label") or module_id
            for module_id in modules
        ),
        "",
        "## 说明",
        "各来源项目的数据按 `merge.<项目ID>` 归类保存在本项目的字段里；",
        "原始项目快照保存在 `sources/<项目ID>.json`。",
    ]

    if body.get("useAi", True):
        provider = _active_provider()
        if provider:
            prompt = (
                "下面是要合并的创作项目：\n"
                + "\n".join(
                    f"- {item.get('name')}（{item.get('type')}），插件："
                    + "、".join(str(m) for m in (item.get("modules") or []))
                    + f"，摘要：{item.get('summary') or '无'}"
                    for item in sources
                )
                + "\n\n请输出：1) 这些项目可以怎么整合成一个新项目；2) 建议保留/合并哪些内容；"
                  "3) 需要补充什么。用中文 Markdown，尽量短。"
            )
            ai_text = _ai_report(provider, prompt)
            if ai_text:
                report += ["", "## AI 建议", "", ai_text]
                report_used_ai = True

    report_text = "\n".join(report) + "\n"
    (base / "report.md").write_text(report_text, encoding="utf-8")

    return {
        "ok": True,
        "project": core.read_project(new_id),
        "report": report_text,
        "aiUsed": report_used_ai,
        "sourceCount": len(sources),
    }
