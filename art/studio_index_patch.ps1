$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\index.html'
$lines = [System.IO.File]::ReadAllLines($f, [System.Text.Encoding]::UTF8)
$out = New-Object System.Collections.Generic.List[string]
$addedButton = $false
$addedCss = $false
$addedJs = $false

for ($i = 0; $i -lt $lines.Count; $i++) {
  $line = $lines[$i]

  # 顶部加「工作台」按钮
  if (-not $addedButton -and $line.Trim() -eq '<div class="topbar-actions">') {
    $out.Add($line)
    $out.Add('        <button id="workbench-btn" class="btn btn-ghost" type="button" title="工作台（控制台 / 发布 / 系统 / 合并 / 仓库）">')
    $out.Add('          <span class="btn-label">工作台</span>')
    $out.Add('        </button>')
    $addedButton = $true
    continue
  }

  # 样式表
  if (-not $addedCss -and $line -match '<link rel="stylesheet" href="/static/app\.css') {
    $out.Add($line)
    $out.Add('  <link rel="stylesheet" href="/static/workbench.css?v=1">')
    $out.Add('  <link rel="stylesheet" href="/static/console.css?v=1">')
    $out.Add('  <link rel="stylesheet" href="/static/panels.css?v=1">')
    $addedCss = $true
    continue
  }

  # 脚本（放在 app.js 之前，保证 StudioUI 可用前已定义名称；实际渲染是懒调用）
  if (-not $addedJs -and $line -match '<script src="/static/app\.js') {
    $out.Add('  <script src="/static/console.js?v=1" defer></script>')
    $out.Add('  <script src="/static/panels.js?v=1" defer></script>')
    $out.Add('  <script src="/static/workbench.js?v=1" defer></script>')
    $out.Add($line)
    $addedJs = $true
    continue
  }

  $out.Add($line)
}

[System.IO.File]::WriteAllLines($f, $out, (New-Object System.Text.UTF8Encoding $false))
"按钮: $addedButton  样式: $addedCss  脚本: $addedJs"

Select-String -Path $f -Pattern 'workbench|console\.(js|css)|panels\.(js|css)' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
