$ErrorActionPreference = 'Stop'

# ---------- 后端：支持 lane（轨道行号） ----------
$pf = 'D:\DSH\work\studio\server\plugins.py'
$pc = [System.IO.File]::ReadAllText($pf, [System.Text.Encoding]::UTF8)
$old = @'
            "start": round(max(0.0, min(start, 36000.0)), 3),
            "duration": round(max(0.05, min(duration, 3600.0)), 3),
        })
'@
$new = @'
            "start": round(max(0.0, min(start, 36000.0)), 3),
            "duration": round(max(0.05, min(duration, 3600.0)), 3),
            "lane": int(max(0, min(int(item.get("lane") or 0), 7))),
        })
'@
if ($pc -match '"duration": round\(max\(0\.05') {
  if ($pc.Contains($old)) {
    $pc = $pc.Replace($old, $new)
    [System.IO.File]::WriteAllText($pf, $pc, (New-Object System.Text.UTF8Encoding $false))
    "  [OK] 后端支持 lane"
  } else {
    # 已经加过 lane 就跳过
    if ($pc.Contains('"lane": int(max(0, min(int(item.get("lane") or 0), 7)))')) {
      "  [SKIP] lane 已存在"
    } else {
      "  [WARN] 结构不匹配，改用正则插入"
      $pc = [regex]::Replace($pc, '("duration": round\(max\(0\.05, min\(duration, 3600\.0\)\), 3\),)', '$1' + "`n            " + '"lane": int(max(0, min(int(item.get("lane") or 0), 7))),', 1)
      [System.IO.File]::WriteAllText($pf, $pc, (New-Object System.Text.UTF8Encoding $false))
    }
  }
}
& python -c "import ast;ast.parse(open(r'D:\DSH\work\studio\server\plugins.py',encoding='utf-8').read());print('  plugins.py OK')"
Select-String -Path $pf -Pattern '"lane":' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
