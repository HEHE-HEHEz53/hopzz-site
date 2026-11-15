$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\index.html'
$lines = [System.IO.File]::ReadAllLines($f, [System.Text.Encoding]::UTF8)
$out = New-Object System.Collections.Generic.List[string]
$css = $false
$js = $false
foreach ($line in $lines) {
  if (-not $css -and $line -match 'workbench\.css') {
    $out.Add($line)
    $out.Add('  <link rel="stylesheet" href="/static/arrange.css?v=1">')
    $css = $true
    continue
  }
  if (-not $js -and $line -match 'workbench\.js') {
    $out.Add('  <script src="/static/arrange.js?v=1" defer></script>')
    $out.Add($line)
    $js = $true
    continue
  }
  $out.Add($line)
}
[System.IO.File]::WriteAllLines($f, $out, (New-Object System.Text.UTF8Encoding $false))
"css: $css  js: $js"
Select-String -Path $f -Pattern 'arrange\.(css|js)' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
