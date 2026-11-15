$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\deploy\api\main.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

if ($c -notmatch 'PUBLISH_ROOT') {
  $addition = @'


# =====================================================================
# 首页发布：工作站「发布」面板里的任意内容（文件 / 链接 / 文本 / 合集）
# =====================================================================
PUBLISH_ROOT = Path(os.getenv("PUBLISH_ROOT", "/srv/files/发布"))

_PUBLISH_IMAGE = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp"}


def _publish_entry(directory: Path) -> dict[str, Any] | None:
    meta_file = directory / "entry.json"
    if not meta_file.is_file():
        return None
    try:
        meta = json.loads(meta_file.read_text(encoding="utf-8"))
    except Exception:
        return None
    if not meta.get("visible", True):
        return None
    files = []
    for item in sorted(directory.rglob("*")):
        if item.is_file() and item.name != "entry.json":
            rel = item.relative_to(directory).as_posix()
            files.append({
                "name": item.name,
                "path": rel,
                "size": item.stat().st_size,
                "kind": "image" if item.suffix.lower() in _PUBLISH_IMAGE else "file",
            })
    cover_file = next((f for f in files if f["kind"] == "image"), None)
    entry_id = meta.get("id") or directory.name
    first_link = ""
    for link in meta.get("links") or []:
        if isinstance(link, dict) and link.get("url"):
            first_link = str(link["url"])
            break
    if not first_link and files:
        first_link = f"/api/publish-file/{entry_id}?path={urllib.parse.quote(files[0]['path'])}"
    return {
        "id": entry_id,
        "name": meta.get("title") or "未命名",
        "type": meta.get("kind") or "mixed",
        "summary": meta.get("summary") or "",
        "body": meta.get("body") or "",
        "tags": meta.get("tags") or [],
        "links": meta.get("links") or [],
        "files": files,
        "updatedAt": meta.get("updatedAt") or meta.get("createdAt") or "",
        "publishedAt": meta.get("createdAt") or "",
        "hasAudio": False,
        "url": first_link,
        "cover": (f"/api/publish-file/{entry_id}?path={urllib.parse.quote(cover_file['path'])}"
                  if cover_file else ""),
        "kind": "publish",
    }


@app.get("/api/publish-file/{entry_id}")
def publish_file_route(entry_id: str, path: str = Query("")) -> Any:
    """首页发布里的文件（图片/音频/视频/文档都能直接打开）。"""
    if not re.fullmatch(r"pub-[A-Za-z0-9_-]{6,40}", entry_id or ""):
        raise HTTPException(status_code=404, detail="not found")
    base = (PUBLISH_ROOT / entry_id).resolve()
    target = (base / path).resolve()
    if base not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="not found")
    return FileResponse(str(target))


@app.get("/api/publications")
def publications_route() -> dict[str, Any]:
    """只列发布内容（不含工作站作品）。"""
    items: list[dict[str, Any]] = []
    if PUBLISH_ROOT.is_dir():
        for directory in sorted(PUBLISH_ROOT.iterdir()):
            if not directory.is_dir():
                continue
            entry = _publish_entry(directory)
            if entry:
                items.append(entry)
    items.sort(key=lambda item: item.get("updatedAt") or "", reverse=True)
    return {"ok": True, "publications": items}
'@
  $c = $c.TrimEnd() + $addition + "`n"
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 主站新增发布接口"
} else {
  "  [SKIP] 已存在"
}

# /api/works 里合并发布内容
$old = '    items.sort(key=lambda item: item.get("updatedAt") or "", reverse=True)' + "`r`n" + '    return {"ok": True, "works": items}'
$new = @'
    # 追加工作台「发布」面板里发布的内容（文件 / 链接 / 文本 / 合集）
    if PUBLISH_ROOT.is_dir():
        for directory in sorted(PUBLISH_ROOT.iterdir()):
            if not directory.is_dir():
                continue
            entry = _publish_entry(directory)
            if entry:
                items.append(entry)
    items.sort(key=lambda item: item.get("updatedAt") or "", reverse=True)
    return {"ok": True, "works": items}
'@
if ($c.Contains($old)) {
  $c = $c.Replace($old, $new)
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] /api/works 合并发布内容"
} else {
  "  [SKIP] works 返回行未匹配（可能需要手动处理）"
}

& python -c "import ast;ast.parse(open(r'D:\DSH\work\deploy\api\main.py',encoding='utf-8').read());print('main.py OK')"
