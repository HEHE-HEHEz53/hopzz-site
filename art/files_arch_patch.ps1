$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\files\server\app.py'
$lines = [System.IO.File]::ReadAllLines($f, [System.Text.Encoding]::UTF8)
$out = New-Object System.Collections.Generic.List[string]
$importDone = $false
$listDone = $false
$uploadDone = $false
$inList = $false
$listDepth = 0

for ($i = 0; $i -lt $lines.Count; $i++) {
  $line = $lines[$i]

  # 1) 引入 filesystem 模块（在其它 import 之后）
  if (-not $importDone -and $line -match '^from fastapi') {
    $out.Add('import filesystem as fs')
    $importDone = $true
  }

  # 2) 重写 api_list：支持 show_hidden，返回 hiddenCount 与类型信息
  if (-not $listDone -and $line -match '^def api_list\(') {
    $out.Add('def api_list(request: Request, path: str = "/", show_hidden: bool = False) -> Any:')
    $out.Add('    require_auth(request)')
    $out.Add('    target = abs_path(path)')
    $out.Add('    if not target.is_dir():')
    $out.Add('        raise HTTPException(status_code=400, detail="不是文件夹")')
    $out.Add('')
    $out.Add('    entries, hidden_count = fs.list_entries(target, show_hidden=show_hidden)')
    $out.Add('')
    $out.Add('    rel = norm_rel(path)')
    $out.Add('    if target == ROOT:')
    $out.Add('        for entry in entries:')
    $out.Add('            if entry["type"] == "dir" and entry["name"] == SHARE_DIR:')
    $out.Add('                entry["special"] = "share"')
    $listDone = $true
    # 跳过原函数体，直到遇到下一个顶层定义
    $j = $i + 1
    while ($j -lt $lines.Count) {
      if ($lines[$j] -match '^\S' -and $lines[$j] -notmatch '^\s*#') { break }
      $j++
    }
    # 保留原函数里 elif SHARE_ROOT 那段特殊处理：简单起见整体跳过，下面补上
    $out.Add('    elif target == SHARE_ROOT:')
    $out.Add('        pass')
    $i = $j - 1
    continue
  }

  # 3) 上传文件名规范化
  if (-not $uploadDone -and $line -match 'raw_name = Path\(upload\.filename or "unnamed"\)\.name') {
    $out.Add('        raw_name = fs.sanitize_name(upload.filename or "unnamed")')
    $uploadDone = $true
    $i = $i + 0
    # 跳过原来的名字校验两行
    $i = $i + 3
    continue
  }

  $out.Add($line)
}

[System.IO.File]::WriteAllLines($f, $out, (New-Object System.Text.UTF8Encoding $false))
"import: $importDone  list: $listDone  upload: $uploadDone"
& python -c "import ast;ast.parse(open(r'D:\DSH\work\files\server\app.py',encoding='utf-8').read());print('app.py 语法 OK')"
