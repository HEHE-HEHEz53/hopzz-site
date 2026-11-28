$ErrorActionPreference = 'Stop'

# ================= index.html =================
$hf = 'D:\DSH\work\files\static\index.html'
$h = [System.IO.File]::ReadAllText($hf, [System.Text.Encoding]::UTF8)
$h = $h.Replace('<meta name="theme-color" content="#f7f6f3" media="(prefers-color-scheme: light)">',
                '<meta name="theme-color" content="#e0e5ec">')
$h = $h.Replace('  <meta name="theme-color" content="#14181c" media="(prefers-color-scheme: dark)">' + "`r`n", '')
$h = $h.Replace('  <meta name="theme-color" content="#14181c" media="(prefers-color-scheme: dark)">' + "`n", '')
$h = $h.Replace('<meta name="color-scheme" content="light dark">', '<meta name="color-scheme" content="light">')
$h = $h.Replace('app.css?v=4', 'app.css?v=5').Replace('app.js?v=4', 'app.js?v=5')

# 顶栏加「显示隐藏文件」开关
if ($h -notmatch 'hiddenToggle') {
  $lines = [System.IO.File]::ReadAllLines($hf, [System.Text.Encoding]::UTF8)
  $fixed = [System.IO.File]::ReadAllText($hf, [System.Text.Encoding]::UTF8)
  $h = $fixed
  # 用行插入：在「共享管理」按钮之后插入开关
  $hLines = [System.IO.File]::ReadAllLines($hf, [System.Text.Encoding]::UTF8)
  $out = New-Object System.Collections.Generic.List[string]
  $inserted = $false
  foreach ($line in $hLines) {
    $out.Add($line)
    if (-not $inserted -and $line -match 'id="sharesBtn"') {
      $out.Add('          <button class="toggle-btn" id="hiddenToggle" type="button" aria-pressed="false" title="显示以 . 开头的隐藏文件">')
      $out.Add('            <span class="toggle-knob" aria-hidden="true"></span>')
      $out.Add('            <span class="toggle-label">隐藏文件</span>')
      $out.Add('          </button>')
      $inserted = $true
    }
  }
  if ($inserted) {
    [System.IO.File]::WriteAllLines($hf, $out, (New-Object System.Text.UTF8Encoding $false))
    "  [OK] index.html 开关按钮"
  } else {
    [System.IO.File]::WriteAllText($hf, $h, (New-Object System.Text.UTF8Encoding $false))
    "  [WARN] 未找到 sharesBtn，跳过按钮"
  }
} else {
  [System.IO.File]::WriteAllText($hf, $h, (New-Object System.Text.UTF8Encoding $false))
  "  [SKIP] 按钮已存在"
}

# 若前面的替换没写盘，确保版本号/主题色写入
$final = [System.IO.File]::ReadAllText($hf, [System.Text.Encoding]::UTF8)
$final = $final.Replace('<meta name="theme-color" content="#f7f6f3" media="(prefers-color-scheme: light)">', '<meta name="theme-color" content="#e0e5ec">')
$final = $final.Replace('app.css?v=4', 'app.css?v=5').Replace('app.js?v=4', 'app.js?v=5')
[System.IO.File]::WriteAllText($hf, $final, (New-Object System.Text.UTF8Encoding $false))

"=== 检查 ==="
Select-String -Path $hf -Pattern 'theme-color|color-scheme|hiddenToggle|app\.(css|js)\?v' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
