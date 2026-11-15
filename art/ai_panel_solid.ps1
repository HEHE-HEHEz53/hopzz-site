$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\app.css'
$lines = [System.IO.File]::ReadAllLines($f, [System.Text.Encoding]::UTF8)
$out = New-Object System.Collections.Generic.List[string]
$lightDone = $false
$darkDone = $false
$modalDone = $false
$headDone = $false

for ($i = 0; $i -lt $lines.Count; $i++) {
  $line = $lines[$i]

  # 亮色：玻璃变量后补一个不透明面板色
  if (-not $lightDone -and $line.Trim() -eq '--glass-blur: 18px;') {
    $out.Add($line)
    $out.Add('  /* 不透明面板色：弹窗/设置页用它，避免底层内容透上来 */')
    $out.Add('  --panel-solid: #fbfaf7;')
    $lightDone = $true
    continue
  }

  # 暗色：同样补一个
  if (-not $darkDone -and $line.Trim() -eq '--glass-line: rgba(230, 236, 239, 0.12);') {
    $out.Add($line)
    $out.Add('  --panel-solid: #131a21;')
    $darkDone = $true
    continue
  }

  # modal 用不透明底
  if (-not $modalDone -and $line.Trim() -eq 'background: var(--glass-strong);' -and $i -gt 2000) {
    $out.Add('  background: var(--panel-solid, #fbfaf7);')
    $modalDone = $true
    continue
  }

  $out.Add($line)
}

[System.IO.File]::WriteAllLines($f, $out, (New-Object System.Text.UTF8Encoding $false))
"亮色变量: $lightDone  暗色变量: $darkDone  弹窗不透明: $modalDone"

# 弹窗头部固定 + 不透明
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
if ($c -notmatch '\.modal-head \{[^}]*position: sticky') {
  $c = $c.Replace(@'
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--line);
}
'@, @'
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--line);
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--panel-solid, #fbfaf7);
}
'@)
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 弹窗头固定"
}
Select-String -Path $f -Pattern '--panel-solid|position: sticky' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
