"""文件系统层：目录列举、命名规范化、类型识别。

从 app.py 抽出来的独立模块，路由只负责鉴权与参数，实际文件逻辑都在这里。
好处：
- 列表逻辑只有一份，上传/预览/分享都复用同一套类型判断
- 隐藏文件（以 . 开头）默认过滤，但可以显式要求列出，不再「上传了看不见」
- 文件名统一规范化，避免前端传上来带点/斜杠/控制字符的名字
"""

from __future__ import annotations

import os
import re
import secrets
from pathlib import Path
from typing import Any

# 这些是系统垃圾文件，无论是否显示隐藏都不列
IGNORE_NAMES = {".DS_Store", "Thumbs.db", "desktop.ini", ".localized"}

# 扩展名 → 前端要用的类型标签
EXT_KIND: dict[str, str] = {}
for _ext in "png jpg jpeg gif webp svg avif bmp ico heic".split():
    EXT_KIND[_ext] = "image"
for _ext in "mp3 wav flac m4a ogg opus aac wma mid midi".split():
    EXT_KIND[_ext] = "audio"
for _ext in "mp4 mov mkv webm avi flv m4v mpg mpeg".split():
    EXT_KIND[_ext] = "video"
for _ext in "pdf doc docx xls xlsx ppt pptx txt md csv rtf odt".split():
    EXT_KIND[_ext] = "doc"
for _ext in "zip rar 7z tar gz bz2 xz tgz".split():
    EXT_KIND[_ext] = "archive"
for _ext in "js ts jsx tsx py go rs java c cpp h hpp cs php rb sh json yml yaml toml ini".split():
    EXT_KIND[_ext] = "code"

CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")


def extension_of(name: str) -> str:
    suffix = Path(str(name)).suffix.lower()
    return suffix[1:] if suffix.startswith(".") else suffix


def kind_of(name: str, is_dir: bool = False) -> str:
    if is_dir:
        return "dir"
    return EXT_KIND.get(extension_of(name), "file")


def is_archive(name: str) -> bool:
    return kind_of(name) == "archive"


def sanitize_name(raw: str) -> str:
    """把用户/客户端传来的文件名收拾干净。

    - 去掉目录部分，只留文件名
    - 去掉控制字符
    - 去掉开头的点（避免上传后变成隐藏文件，用户就看不见了）
    - 压缩连续空白
    - 兜底 unnamed
    """
    name = Path(str(raw or "")).name
    name = CONTROL_RE.sub("", name).strip()
    name = re.sub(r"\s+", " ", name)
    while name.startswith("."):
        name = name[1:].lstrip()
    if name in ("", ".", "..") or name in IGNORE_NAMES:
        return "unnamed"
    if len(name) > 180:
        stem, suffix = Path(name).stem[:120], Path(name).suffix[:20]
        name = stem + suffix
    return name


def unique_path(dest: Path) -> Path:
    """同名文件自动加 (1)(2)…"""
    if not dest.exists():
        return dest
    stem, suffix = dest.stem, dest.suffix
    for index in range(1, 1000):
        candidate = dest.with_name(f"{stem} ({index}){suffix}")
        if not candidate.exists():
            return candidate
    return dest.with_name(f"{stem} ({secrets.token_hex(3)}){suffix}")


def visible_name(name: str) -> bool:
    return not name.startswith(".")


def list_entries(target: Path, show_hidden: bool = False) -> tuple[list[dict[str, Any]], int]:
    """列出目录。

    返回 (entries, hidden_count)。
    即使 show_hidden=False，也会把被过滤的数量返回给前端，界面上可以提示
    「还有 N 个隐藏文件」，用户不会以为文件丢了。
    """
    entries: list[dict[str, Any]] = []
    hidden_count = 0

    with os.scandir(target) as iterator:
        for entry in iterator:
            name = entry.name
            if name in IGNORE_NAMES:
                continue
            hidden = not visible_name(name)
            if hidden and not show_hidden:
                hidden_count += 1
                continue
            try:
                stat = entry.stat(follow_symlinks=False)
            except OSError:
                continue
            is_dir = entry.is_dir(follow_symlinks=False)
            item: dict[str, Any] = {
                "name": name,
                "type": "dir" if is_dir else "file",
                "hidden": hidden,
                "mtime": int(stat.st_mtime),
            }
            if is_dir:
                item["kind"] = "dir"
            else:
                item.update({
                    "size": stat.st_size,
                    "ext": extension_of(name),
                    "kind": kind_of(name),
                })
            entries.append(item)

    entries.sort(key=lambda item: (0 if item["type"] == "dir" else 1, item["name"].lower()))
    return entries, hidden_count
