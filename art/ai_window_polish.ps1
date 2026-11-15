$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\ai.js'
$lines = [System.IO.File]::ReadAllLines($f, [System.Text.Encoding]::UTF8)
$out = New-Object System.Collections.Generic.List[string]
$heightDone = $false
$bodyDone = $false

foreach ($line in $lines) {
  if (-not $heightDone -and $line -match 'height:min\(70vh,640px\)') {
    $line = $line.Replace('height:min(70vh,640px)', 'height:min(76vh,700px)')
    $heightDone = $true
  }
  if (-not $bodyDone -and $line -match "\.sai-cfg-body\{.*overflow-y:auto") {
    $line = $line.Replace('overflow-y:auto;padding:12px 14px 20px', 'overflow-y:scroll;padding:12px 14px 24px;scrollbar-width:thin')
    $bodyDone = $true
  }
  $out.Add($line)
}
[System.IO.File]::WriteAllLines($f, $out, (New-Object System.Text.UTF8Encoding $false))
"高度: $heightDone  滚动区: $bodyDone"
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"EXIT=$LASTEXITCODE"
Select-String -Path $f -Pattern 'height:min\(76vh|sai-cfg-body\{' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
