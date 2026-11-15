$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\server\plugins.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$addition = @'


# ---------------------------------------------------------------- 编曲：片段池 + 歌曲轨

UNIT_PER_BEAT = 4.0  # 钢琴卷帘 1 格 = 1/4 拍

ARRANGE_KEY = "__arrangement"


def _merged_source_ids(data: dict[str, Any]) -> list[str]:
    """合并项目在模块数据里记录了 __merge.from，编曲时要把来源项目的片段也算进来。"""
    merge = (data.get("modulesData") or {}).get("__merge") or {}
    ids = merge.get("from") or []
    return [str(item) for item in ids if isinstance(item, str)]


def _notes_of(pr: dict[str, Any], part_id: str) -> list[dict[str, Any]]:
    for part in (pr.get("parts") or []):
        if isinstance(part, dict) and str(part.get("id") or "") == part_id:
            return [n for n in (part.get("notes") or []) if isinstance(n, dict)]
    return []


def _part_duration(notes: list[dict[str, Any]], bpm: float) -> float:
    if not notes:
        return 0.0
    end = 0.0
    for note in notes:
        try:
            end = max(end, float(note.get("start") or 0) + float(note.get("len") or 1))
        except (TypeError, ValueError):
            continue
    return round(end / UNIT_PER_BEAT * (60.0 / (bpm or 120.0)), 3)


def _clips_from_modules(data: dict[str, Any], source_id: str, source_name: str) -> list[dict[str, Any]]:
    """把一个项目里各插件能编排的片段抽成统一结构。"""
    modules_data = data.get("modulesData") or {}
    modules = data.get("modules") or []
    bpm = float(((modules_data.get("piano-roll") or {}).get("bpm")) or 120)
    clips: list[dict[str, Any]] = []

    def add(module_id: str, clip_id: str, label: str, duration: float, kind: str,
            extra: Optional[dict[str, Any]] = None) -> None:
        clips.append({
            "key": f"{source_id}:{module_id}:{clip_id}",
            "source": {"id": source_id, "name": source_name},
            "module": module_id,
            "id": clip_id,
            "label": label or "未命名",
            "duration": round(max(0.0, duration), 3),
            "kind": kind,
            "bpm": bpm,
            **(extra or {}),
        })

    if "piano-roll" in modules:
        pr = modules_data.get("piano-roll") or {}
        parts = [p for p in (pr.get("parts") or []) if isinstance(p, dict)]
        for part in parts:
            notes = [n for n in (part.get("notes") or []) if isinstance(n, dict)]
            add("piano-roll", str(part.get("id") or ""), str(part.get("name") or "片段"),
                _part_duration(notes, bpm), "midi",
                {"notes": notes, "grid": int(pr.get("grid") or 32)})

    if "sections" in modules:
        for index, block in enumerate((modules_data.get("sections") or {}).get("blocks") or []):
            if not isinstance(block, dict):
                continue
            start = float(block.get("start") or 0)
            length = float(block.get("len") or block.get("end") or 0)
            add("sections", str(block.get("id") or f"sections{index}"),
                str(block.get("name") or "段落"), length, "section",
                {"offset": start})

    if "audio" in modules:
        for index, item in enumerate((modules_data.get("audio") or {}).get("files") or []):
            if not isinstance(item, dict) or not item.get("path"):
                continue
            add("audio", str(item.get("path")), str(item.get("name") or f"音频{index + 1}"),
                0.0, "audio", {"path": str(item.get("path"))})

    finish = modules_data.get("finish") or {}
    if "finish" in modules and finish.get("audio"):
        add("finish", "delivery", "成品", float(finish.get("duration") or 0), "delivery",
            {"path": str(finish.get("audio"))})

    return clips


@router.get("/api/projects/{project_id}/clips")
def clip_pool(project_id: str) -> Any:
    """编曲素材池：本项目 + 合并进来的来源项目的所有片段。"""
    data = _project(project_id)
    pool: list[dict[str, Any]] = []
    pool.extend(_clips_from_modules(data, project_id, data.get("name") or project_id))

    for source_id in _merged_source_ids(data):
        try:
            source = core.read_project(source_id)
        except Exception:
            continue
        pool.extend(_clips_from_modules(source, source_id, source.get("name") or source_id))

    modules_data = data.get("modulesData") or {}
    arrangement = (modules_data.get(CONSOLE_KEY) or {}).get(ARRANGE_KEY) or []
    bpm = float(((modules_data.get("piano-roll") or {}).get("bpm")) or 120)
    return {
        "ok": True,
        "project": {"id": data.get("id"), "name": data.get("name")},
        "bpm": bpm,
        "sources": [{"id": project_id, "name": data.get("name") or project_id}]
        + [{"id": sid, "name": s} for sid, s in _source_names(data)],
        "clips": pool,
        "arrangement": arrangement,
    }


def _source_names(data: dict[str, Any]) -> list[tuple[str, str]]:
    merge = (data.get("modulesData") or {}).get("__merge") or {}
    names = []
    for item in merge.get("sources") or []:
        if isinstance(item, dict) and item.get("id"):
            names.append((str(item["id"]), str(item.get("name") or item.get("id"))))
    return names


@router.get("/api/projects/{project_id}/arrangement")
def get_arrangement(project_id: str) -> Any:
    data = _project(project_id)
    console_cfg = (data.get("modulesData") or {}).get(CONSOLE_KEY) or {}
    return {
        "ok": True,
        "items": console_cfg.get(ARRANGE_KEY) or [],
        "bpm": ((data.get("modulesData") or {}).get("piano-roll") or {}).get("bpm") or 120,
    }


@router.post("/api/projects/{project_id}/arrangement")
async def save_arrangement(project_id: str, request: Request) -> Any:
    """保存歌曲轨：把片段摆到时间轴上的位置。"""
    data = _project(project_id)
    body = await request.json()
    raw_items = body.get("items")
    if not isinstance(raw_items, list):
        raise HTTPException(status_code=400, detail="items 必须是数组")
    if len(raw_items) > 500:
        raise HTTPException(status_code=400, detail="歌曲轨最多 500 个片段")

    items: list[dict[str, Any]] = []
    for index, item in enumerate(raw_items):
        if not isinstance(item, dict):
            continue
        try:
            start = float(item.get("start") or 0)
            duration = float(item.get("duration") or 0)
        except (TypeError, ValueError):
            continue
        module_id = str(item.get("module") or "")[:40]
        if module_id not in projects_mod.MODULES:
            continue
        items.append({
            "id": str(item.get("id") or f"a{index}")[:40],
            "key": str(item.get("key") or "")[:200],
            "sourceId": str(item.get("sourceId") or project_id)[:64],
            "module": module_id,
            "clipId": str(item.get("clipId") or "")[:120],
            "label": str(item.get("label") or "片段")[:80],
            "kind": str(item.get("kind") or "midi")[:20],
            "start": round(max(0.0, min(start, 36000.0)), 3),
            "duration": round(max(0.05, min(duration, 3600.0)), 3),
        })

    modules_data = data.setdefault("modulesData", {})
    console_cfg = modules_data.get(CONSOLE_KEY) or {}
    console_cfg[ARRANGE_KEY] = items
    console_cfg["arrangedAt"] = core.now_iso()
    if "bpm" in body:
        try:
            bpm = float(body["bpm"])
            if 20 <= bpm <= 300:
                modules_data.setdefault("piano-roll", {})["bpm"] = bpm
        except (TypeError, ValueError):
            pass
    modules_data[CONSOLE_KEY] = console_cfg
    _save(project_id, data)
    return {"ok": True, "items": items, "count": len(items)}
'@

if ($c -notmatch 'arrangement') {
  $c = $c.TrimEnd() + $addition + "`n"
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 编曲接口已追加"
} else {
  "  [SKIP] 已存在"
}

& python -c "import ast;ast.parse(open(r'D:\DSH\work\studio\server\plugins.py',encoding='utf-8').read());print('plugins.py OK')"
