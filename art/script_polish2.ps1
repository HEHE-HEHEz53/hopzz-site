$ErrorActionPreference = 'Stop'
$dir = 'D:\DSH\work\script-in'
$fixes = @(
  @('肖箫走在最后，趁没人注意，对着他的后背摇了两下——那是个只有观众和林小北背后才看得见的挑衅。', '肖箫走在最后，趁没人注意，对着他的后背飞快虚拍了两下——动作轻得像随手拍灰，只有观众和斜后方的周然看见了。'),
  @('下意识又要抬手想拍，抬到一半，自己停住了', '下意识又想拍，抬到一半，自己停住了'),
  @('肖箫“扫不出来的二维码”+“配合气氛”', '肖箫“看半天看不出写的啥”+“配合气氛”')
)
$counts = @{}
Get-ChildItem $dir -Recurse -Filter *.md | ForEach-Object {
  $t = [System.IO.File]::ReadAllText($_.FullName, [System.Text.Encoding]::UTF8)
  $o = $t
  foreach ($f in $fixes) {
    if ($t.Contains($f[0])) { $t = $t.Replace($f[0], $f[1]); $counts[$_.Name] = ($counts[$_.Name] + 1) }
  }
  if ($t -ne $o) { [System.IO.File]::WriteAllText($_.FullName, $t, (New-Object System.Text.UTF8Encoding $false)) }
}
Write-Output '修正：'
$counts.GetEnumerator() | ForEach-Object { Write-Output ('  ' + $_.Key + ': ' + $_.Value) }

Write-Output '=== 角色本 残留检查 ==='
Get-ChildItem (Join-Path $dir '角色台词本') -Filter *.md | ForEach-Object {
  $name = $_.Name
  $text = [System.IO.File]::ReadAllText($_.FullName, [System.Text.Encoding]::UTF8)
  $bad = [regex]::Matches($text, '摇|肥嘟嘟|气氛组|摔身步|二维码|一拉一锯')
  if ($bad.Count -gt 0) {
    $vals = ($bad | ForEach-Object { $_.Value }) -join ','
    Write-Output ('  ' + $name + ' -> ' + $bad.Count + ' 处 ' + $vals)
  }
}
