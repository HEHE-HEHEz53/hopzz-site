"""插件宿主层：插件注册表、消息总线、控制台聚合、发布、系统信息。

设计目标（对应「像 FL Studio 的 VST 插件」）：
- 插件（模块）与项目类型解耦：任何项目都能装任何插件，创建时按类型给推荐
- 插件通过「能力（provides）」声明自己能提供什么，宿主据此做聚合
- 插件之间通过消息总线通信：POST /bus {from,to,type,payload}
- 控制台把所有插件提供的片段聚合成一条时间线，可排序、可跳转、可试听
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import time
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Body, HTTPException, Request
from fastapi import File, UploadFile
from fastapi.responses import FileResponse, JSONResponse

import core
import projects as projects_mod

router = APIRouter()

BUS_KEY = "__bus"
CONSOLE_KEY = "__console"
BUS_LIMIT = 300

# 能力名 → 中文说明
CAPABILITY_LABELS = {
    "clips": "提供可编排片段",
    "audio": "提供可试听音频",
    "midi": "MIDI / 音符",
    "lyrics": "歌词",
    "timeline": "时间线事件",
    "delivery": "成品交付",
    "notes": "笔记 / 素材",
}

# 模块 → 能力（按 ui 与模块语义推导）
_MODULE_CAPABILITIES = {
    "piano-roll": ["clips", "midi", "audio"],
    "chords": ["clips"],
    "sections": ["clips", "timeline"],
    "shots": ["clips", "timeline"],
    "timeline": ["clips", "timeline"],
    "audio": ["audio", "delivery"],
    "finish": ["delivery"],
    "lyrics": ["lyrics"],
    "outline": ["notes"],
    "palette": ["notes"],
    "characters": ["notes"],
    "worldbuilding": ["notes"],
    "script": ["notes"],
    "code": ["notes"],
    "references": ["notes"],
    "notes": ["notes"],
    "meta": ["notes"],
}


# ---------------------------------------------------------------- 插件注册表

@router.get("/api/plugins")
def list_plugins() -> Any:
    """所有可用插件（模块），不区分项目类型。

    - 任何项目都能安装任何插件
    - `recommended` 表示某类型新建时的推荐插件（仅推荐，不是限制）
    """
    plugins = []
    for module_id, spec in projects_mod.MODULES.items():
        caps = _MODULE_CAPABILITIES.get(module_id, ["notes"])
        plugins.append({
            "id": module_id,
            "label": spec.get("label") or module_id,
            "ui": spec.get("ui") or "",
            "fields": list(spec.get("fields") or []),
            "capabilities": caps,
            "capabilityLabels": [CAPABILITY_LABELS.get(c, c) for c in caps],
            "recommendedFor": [t for t in (spec.get("types") or []) if t != "*"],
        })
    plugins.sort(key=lambda item: (len(item["capabilities"]) == 0, item["label"]))
    return {
        "ok": True,
        "plugins": plugins,
        "capabilities": CAPABILITY_LABELS,
        "count": len(plugins),
    }


# ---------------------------------------------------------------- 消息总线（虚拟接口）

def _project(project_id: str) -> dict[str, Any]:
    return core.read_project(project_id)


def _save(project_id: str, data: dict[str, Any]) -> None:
    core.write_project(project_id, data)


def _bus(data: dict[str, Any]) -> list[dict[str, Any]]:
    modules_data = data.get("modulesData") or {}
    bus = modules_data.get(BUS_KEY)
    return bus if isinstance(bus, list) else []


@router.get("/api/projects/{project_id}/bus")
def read_bus(project_id: str, since: str = "", limit: int = 50) -> Any:
    data = _project(project_id)
    messages = _bus(data)
    if since:
        index = next((i for i, m in enumerate(messages) if m.get("id") == since), -1)
        if index >= 0:
            messages = messages[index + 1:]
    limit = max(1, min(int(limit or 50), BUS_LIMIT))
    return {"ok": True, "messages": messages[-limit:], "total": len(_bus(data))}


@router.post("/api/projects/{project_id}/bus")
async def post_bus(project_id: str, request: Request) -> Any:
    data = _project(project_id)
    body = await request.json()
    sender = str(body.get("from") or "").strip()
    target = str(body.get("to") or "*").strip()
    kind = str(body.get("type") or "event").strip()[:40]
    payload = body.get("payload")
    if sender and sender not in (data.get("modules") or []):
        raise HTTPException(status_code=400, detail="发送方插件没有安装在这个项目里")
    if target not in ("*", "") and target not in (data.get("modules") or []):
        raise HTTPException(status_code=400, detail="目标插件没有安装在这个项目里")
    if payload is not None:
        try:
            size = len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="payload 不是合法 JSON")
        if size > 256 * 1024:
            raise HTTPException(status_code=400, detail="payload 超过 256KB")

    messages = _bus(data)
    message = {
        "id": "m-" + secrets.token_hex(6),
        "at": core.now_iso(),
        "ts": int(time.time() * 1000),
        "from": sender or "host",
        "to": target or "*",
        "type": kind,
        "payload": payload,
    }
    messages.append(message)
    if len(messages) > BUS_LIMIT:
        messages = messages[-BUS_LIMIT:]
    data.setdefault("modulesData", {})[BUS_KEY] = messages
    _save(project_id, data)
    return {"ok": True, "message": message}


# ---------------------------------------------------------------- 控制台聚合

def _beats_to_seconds(beats: float, bpm: float) -> float:
    if bpm <= 0:
        bpm = 120.0
    return round(beats * 60.0 / bpm, 3)


def _hms_to_seconds(text: str) -> float:
    m = re.match(r"^\s*(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?\s*$", str(text or ""))
    if not m:
        try:
            return float(text)
        except (TypeError, ValueError):
            return 0.0
    a, b, c = m.group(1), m.group(2), m.group(3)
    if c is None:
        return int(a) * 60 + int(b)
    return int(a) * 3600 + int(b) * 60 + int(c)


def _midi_length(data: dict[str, Any]) -> float:
    """把音符长度换算成秒（按 bpm 与 16 分音符网格）。"""
    bpm = float(data.get("bpm") or 120)
    grid = int(data.get("grid") or 32)
    notes = data.get("notes") or []
    if not isinstance(notes, list) or not notes:
        return 0.0
    max_end = 0.0
    for note in notes:
        try:
            start = float(note.get("start") or 0)
            length = float(note.get("len") or 1)
        except (TypeError, ValueError):
            continue
        max_end = max(max_end, start + length)
    # 一个网格 = 1/4 拍，按 bpm 换算
    beats = max_end / 4.0
    return _beats_to_seconds(beats, bpm)


def _clip(module_id: str, clip_id: str, label: str, start: float, end: float,
          kind: str, extra: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    return {
        "module": module_id,
        "id": clip_id,
        "label": label or "未命名",
        "start": round(max(0.0, start), 3),
        "end": round(max(start, end), 3),
        "kind": kind,
        "meta": extra or {},
    }


def _collect_tracks(data: dict[str, Any]) -> list[dict[str, Any]]:
    modules_data = data.get("modulesData") or {}
    modules = data.get("modules") or []
    bpm = float(((modules_data.get("piano-roll") or {}).get("bpm")) or
                ((modules_data.get("audio") or {}).get("bpm")) or 120)

    tracks: list[dict[str, Any]] = []

    def add(module_id: str, kind: str, clips: list[dict[str, Any]], extra: Optional[dict[str, Any]] = None) -> None:
        if not clips:
            return
        spec = projects_mod.MODULES.get(module_id) or {}
        tracks.append({
            "module": module_id,
            "label": spec.get("label") or module_id,
            "kind": kind,
            "clips": clips,
            **(extra or {}),
        })

    # 钢琴卷帘：pieces → 片段
    if "piano-roll" in modules:
        pr = modules_data.get("piano-roll") or {}
        parts = pr.get("parts") or []
        clips = []
        if isinstance(parts, list) and parts:
            cursor = 0.0
            for index, part in enumerate(parts):
                if not isinstance(part, dict):
                    continue
                notes = part.get("notes") or []
                duration = _midi_length({"bpm": pr.get("bpm") or bpm, "notes": notes})
                clips.append(_clip(
                    "piano-roll",
                    str(part.get("id") or f"part{index}"),
                    str(part.get("name") or f"片段 {index + 1}"),
                    cursor,
                    cursor + duration,
                    "midi",
                    {"notes": len(notes), "bpm": pr.get("bpm") or bpm},
                ))
                cursor += duration
        if not clips:
            duration = _midi_length(pr)
            if duration > 0:
                clips.append(_clip("piano-roll", "main", "主旋律", 0.0, duration, "midi",
                                   {"notes": len(pr.get("notes") or []), "bpm": pr.get("bpm") or bpm}))
        add("piano-roll", "midi", clips)

    # 段落 / 时间线 / 镜头
    for module_id, key, kind in (("sections", "blocks", "section"),
                                 ("timeline", "events", "event"),
                                 ("shots", "shots", "shot")):
        if module_id not in modules:
            continue
        payload = modules_data.get(module_id) or {}
        items = payload.get(key) or []
        clips = []
        if isinstance(items, list):
            for index, item in enumerate(items):
                if not isinstance(item, dict):
                    continue
                if module_id == "sections":
                    start = float(item.get("start") or 0)
                    end = start + float(item.get("len") or item.get("end") or 0)
                    label = item.get("name")
                elif module_id == "timeline":
                    start = float(item.get("start") or 0)
                    end = float(item.get("end") or start)
                    label = item.get("label")
                else:
                    start = _hms_to_seconds(item.get("start"))
                    end = _hms_to_seconds(item.get("end")) or start
                    label = item.get("shot")
                clips.append(_clip(module_id, str(item.get("id") or f"{module_id}{index}"),
                                   str(label or ""), start, end, kind))
        add(module_id, kind, clips)

    # 音频轨：每条音频一个片段
    if "audio" in modules:
        payload = modules_data.get("audio") or {}
        files = payload.get("files") or []
        duration = float(((modules_data.get("finish") or {}).get("duration")) or 0)
        clips = []
        if isinstance(files, list):
            for index, item in enumerate(files):
                if not isinstance(item, dict):
                    continue
                clips.append(_clip("audio", str(item.get("path") or f"audio{index}"),
                                   str(item.get("name") or f"音频 {index + 1}"),
                                   0.0, duration, "audio",
                                   {"path": item.get("path")}))
        add("audio", "audio", clips)

    # 成品交付
    finish = modules_data.get("finish") or {}
    if "finish" in modules and finish.get("audio"):
        duration = float(finish.get("duration") or 0)
        add("finish", "delivery", [_clip("finish", "delivery", "成品",
                                         0.0, duration, "delivery",
                                         {"path": finish.get("audio"),
                                          "cover": finish.get("cover")})])

    return tracks


@router.get("/api/projects/{project_id}/console")
def get_console(project_id: str) -> Any:
    """控制台视图：所有插件提供的片段聚合成时间线。"""
    data = _project(project_id)
    modules_data = data.get("modulesData") or {}
    console_cfg = modules_data.get(CONSOLE_KEY) or {}
    tracks = _collect_tracks(data)

    if isinstance(console_cfg.get("order"), list):
        order = [str(m) for m in console_cfg["order"]]
        tracks.sort(key=lambda t: order.index(t["module"]) if t["module"] in order else 999)

    duration = 0.0
    clips_flat = []
    for track in tracks:
        for clip in track["clips"]:
            duration = max(duration, float(clip.get("end") or 0))
            clips_flat.append(clip)

    return {
        "ok": True,
        "project": {"id": data.get("id"), "name": data.get("name"), "type": data.get("type")},
        "transport": {
            "bpm": ((modules_data.get("piano-roll") or {}).get("bpm") or
                    (modules_data.get("audio") or {}).get("bpm") or 120),
            "duration": round(duration, 3),
            "clips": len(clips_flat),
        },
        "tracks": tracks,
        "order": [t["module"] for t in tracks],
        "notes": console_cfg.get("notes", ""),
    }


@router.post("/api/projects/{project_id}/console")
async def save_console(project_id: str, request: Request) -> Any:
    """保存控制台的轨道顺序与备注（不改插件数据本身）。"""
    data = _project(project_id)
    body = await request.json()
    modules_data = data.setdefault("modulesData", {})
    console_cfg = modules_data.get(CONSOLE_KEY) or {}
    if "order" in body and isinstance(body.get("order"), list):
        order = [str(item) for item in body["order"]][:64]
        installed = set(data.get("modules") or [])
        console_cfg["order"] = [item for item in order if item in installed]
    if "notes" in body:
        console_cfg["notes"] = str(body.get("notes") or "")[:4000]
    console_cfg["updatedAt"] = core.now_iso()
    modules_data[CONSOLE_KEY] = console_cfg
    _save(project_id, data)
    return {"ok": True, "console": console_cfg}


# ---------------------------------------------------------------- 系统信息

_SERVICES = [
    ("studio", "工作站", 8103, "hopzz-studio", "https://studio.hopzz.top"),
    ("chat", "鲸鱼娘在线", 8100, "hopzz-chat", "https://ai.hopzz.top"),
    ("files", "鲸鱼娘网盘", 8200, "hopzz-files", "https://f.hopzz.top"),
    ("api", "主站接口", 8000, "hopzz-api", "https://hopzz.top"),
    ("music", "音乐播放器", 8104, "hopzz-music", "https://music.hopzz.top"),
    ("opcpay", "支付桥", 8102, "opcpay-bridge", "(仅本机)"),
]


def _disk_usage() -> dict[str, Any]:
    try:
        stat = os.statvfs("/")
        total = stat.f_blocks * stat.f_frsize
        free = stat.f_bavail * stat.f_frsize
        return {
            "totalGB": round(total / 1024 ** 3, 1),
            "freeGB": round(free / 1024 ** 3, 1),
            "usedPercent": round((1 - free / total) * 100, 1) if total else 0,
        }
    except OSError:
        return {}


def _loadavg() -> list[float]:
    try:
        return [round(float(x), 2) for x in Path("/proc/loadavg").read_text().split()[:3]]
    except OSError:
        return []


@router.get("/api/system")
def system_info() -> Any:
    """工作站「系统」面板：服务、端口、磁盘、运行状态（只读）。"""
    services = []
    for key, label, port, unit, url in _SERVICES:
        active = False
        try:
            state = Path(f"/run/systemd/system/{unit}.service").exists()
            # 更可靠：读取 /proc 里该端口的监听情况
            active = state or _port_listening(port)
        except OSError:
            active = False
        services.append({
            "key": key,
            "label": label,
            "port": port,
            "unit": unit,
            "url": url,
            "listening": _port_listening(port),
        })
    return {
        "ok": True,
        "version": "2.0.0",
        "services": services,
        "disk": _disk_usage(),
        "loadavg": _loadavg(),
        "musicRoot": str(core.ROOT),
    }


def _port_listening(port: int) -> bool:
    """扫描 /proc/net/tcp{,6} 判断端口是否在监听（无需 root）。"""
    target = f"{port:04X}"
    for name in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            lines = Path(name).read_text().splitlines()[1:]
        except OSError:
            continue
        for line in lines:
            parts = line.split()
            if len(parts) < 4:
                continue
            local = parts[1]
            if local.endswith(":" + target) and parts[3] == "0A":  # 0A = LISTEN
                return True
    return False


# ---------------------------------------------------------------- 发布（可发布任意内容）

PUBLISH_ROOT = core.ROOT.parent / "发布"


def _publish_dir(entry_id: str) -> Path:
    if not re.match(r"^pub-[A-Za-z0-9_-]{6,40}$", entry_id or ""):
        raise HTTPException(status_code=404, detail="not found")
    return PUBLISH_ROOT / entry_id


def _entry_meta(directory: Path) -> dict[str, Any]:
    meta_file = directory / "entry.json"
    if not meta_file.is_file():
        raise HTTPException(status_code=404, detail="not found")
    try:
        return json.loads(meta_file.read_text(encoding="utf-8"))
    except Exception:
        raise HTTPException(status_code=500, detail="entry.json 读取失败")


def _list_files(directory: Path) -> list[dict[str, Any]]:
    files = []
    for item in sorted(directory.rglob("*")):
        if item.is_file() and item.name != "entry.json":
            files.append({
                "path": item.relative_to(directory).as_posix(),
                "name": item.name,
                "size": item.stat().st_size,
            })
    return files


@router.get("/api/publish")
def list_publish() -> Any:
    entries = []
    if PUBLISH_ROOT.is_dir():
        for directory in sorted(PUBLISH_ROOT.iterdir()):
            if not directory.is_dir() or not (directory / "entry.json").is_file():
                continue
            try:
                meta = _entry_meta(directory)
            except HTTPException:
                continue
            entries.append({**meta, "files": _list_files(directory)})
    entries.sort(key=lambda item: item.get("updatedAt") or "", reverse=True)
    return {"ok": True, "entries": entries, "count": len(entries)}


@router.post("/api/publish")
async def create_publish(request: Request) -> Any:
    """新建发布。没有必填项：标题、类型、正文、链接、文件都可以留空。"""
    body = await request.json()
    entry_id = "pub-" + secrets.token_hex(5)
    directory = PUBLISH_ROOT / entry_id
    directory.mkdir(parents=True, exist_ok=True)
    title = str(body.get("title") or "").strip()[:120] or "未命名"
    links = []
    for item in (body.get("links") or [])[:20]:
        if isinstance(item, dict) and item.get("url"):
            links.append({"label": str(item.get("label") or "")[:80], "url": str(item["url"])[:500]})
        elif isinstance(item, str) and item.strip():
            links.append({"label": "", "url": item.strip()[:500]})
    meta = {
        "id": entry_id,
        "title": title,
        "kind": str(body.get("kind") or "mixed")[:24],
        "summary": str(body.get("summary") or "")[:2000],
        "body": str(body.get("body") or "")[:20000],
        "tags": [str(t)[:24] for t in (body.get("tags") or [])][:20],
        "links": links,
        "visible": bool(body.get("visible", True)),
        "createdAt": core.now_iso(),
        "updatedAt": core.now_iso(),
    }
    (directory / "entry.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chown(directory / "entry.json", 33, 33)
    except OSError:
        pass
    try:
        os.chown(directory, 33, 33)  # www-data
    except OSError:
        pass
    return {"ok": True, "entry": {**meta, "files": []}}


@router.patch("/api/publish/{entry_id}")
async def patch_publish(entry_id: str, request: Request) -> Any:
    directory = _publish_dir(entry_id)
    meta = _entry_meta(directory)
    body = await request.json()
    allowed = {"title", "kind", "summary", "body", "tags", "links", "visible"}
    for key in allowed:
        if key in body:
            meta[key] = body[key]
    meta["title"] = str(meta.get("title") or "").strip()[:120] or "未命名"
    meta["updatedAt"] = core.now_iso()
    (directory / "entry.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chown(directory / "entry.json", 33, 33)
    except OSError:
        pass
    return {"ok": True, "entry": {**meta, "files": _list_files(directory)}}


@router.delete("/api/publish/{entry_id}")
def delete_publish(entry_id: str) -> Any:
    directory = _publish_dir(entry_id)
    if not directory.is_dir():
        raise HTTPException(status_code=404, detail="not found")
    shutil.rmtree(directory, ignore_errors=True)
    return {"ok": True, "id": entry_id}


@router.get("/api/publish/{entry_id}/file")
def publish_file(entry_id: str, path: str = "") -> Any:
    directory = _publish_dir(entry_id)
    target = (directory / path).resolve()
    if directory.resolve() not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="file not found")
    return {"ok": True, "path": target.relative_to(directory).as_posix(), "size": target.stat().st_size}

# ---------------------------------------------------------------- 发布：文件上传与预览

SAFE_NAME = re.compile(r"[^0-9A-Za-z\u4e00-\u9fff._-]+")


def _safe_name(name: str) -> str:
    base = Path(str(name or "")).name
    cleaned = SAFE_NAME.sub("_", base).strip("._") or "file"
    return cleaned[:120]


@router.post("/api/publish/{entry_id}/upload")
async def upload_publish_files(entry_id: str, files: list[UploadFile] = File(default=[])) -> Any:
    """给某个发布追加文件；没有类型限制，同名自动加序号。"""
    directory = _publish_dir(entry_id)
    if not directory.is_dir():
        raise HTTPException(status_code=404, detail="not found")
    saved: list[dict[str, Any]] = []
    for upload in files[:20]:
        name = _safe_name(upload.filename or "file")
        target = directory / name
        index = 1
        while target.exists():
            target = directory / f"{Path(name).stem}-{index}{Path(name).suffix}"
            index += 1
        data = await upload.read()
        if len(data) > 200 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="单个文件不能超过 200MB")
        target.write_bytes(data)
        try:
            os.chown(target, 33, 33)
        except OSError:
            pass
        saved.append({
            "path": target.relative_to(directory).as_posix(),
            "name": target.name,
            "size": target.stat().st_size,
        })
    return {"ok": True, "files": saved, "entry": {**_entry_meta(directory), "files": _list_files(directory)}}


@router.delete("/api/publish/{entry_id}/file")
def delete_publish_file(entry_id: str, path: str = "") -> Any:
    directory = _publish_dir(entry_id)
    target = (directory / path).resolve()
    if directory.resolve() not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="file not found")
    target.unlink()
    return {"ok": True, "entry": {**_entry_meta(directory), "files": _list_files(directory)}}


@router.get("/api/publish/{entry_id}/raw")
def raw_publish_file(entry_id: str, path: str = "") -> Any:
    """预览/下载发布里的文件（图片、音频、视频、文本都能直接用）。"""
    directory = _publish_dir(entry_id)
    target = (directory / path).resolve()
    if directory.resolve() not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="file not found")
    return FileResponse(str(target))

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
            "lane": int(max(0, min(int(item.get("lane") or 0), 7))),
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
