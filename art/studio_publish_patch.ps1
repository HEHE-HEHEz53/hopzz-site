$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\server\plugins.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$addition = @'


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
'@

if ($c -notmatch 'api/publish/\{entry_id\}/upload') {
  $c = $c.TrimEnd() + $addition + "`n"
  # 补充依赖导入
  $c = $c.Replace('from fastapi.responses import JSONResponse', "from fastapi import File, UploadFile`nfrom fastapi.responses import FileResponse, JSONResponse")
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 发布上传/预览接口已追加"
} else {
  "  [SKIP] 已存在"
}
& python -c "import ast;ast.parse(open(r'D:\DSH\work\studio\server\plugins.py',encoding='utf-8').read());print('plugins.py OK')"
Select-String -Path $f -Pattern 'from fastapi import|from fastapi.responses import' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
