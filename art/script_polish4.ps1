$ErrorActionPreference = 'Stop'
$fixes = @(
  @('手机上的hehez53 网盘', '手机上的 hehez53 网盘'),
  @('（领喊。声音要够到最后一排。）', '（不领喊口号，只说这一句，声音够到最后一排就够了。）'),
  @('领喊。声音要够到最后一排。', '不领喊口号，只说这一句，声音够到最后一排就够了。')
)
$targets = @(
  'D:\DSH\work\files\static\index.html',
  'D:\DSH\work\script-in\角色台词本\周然.md',
  'D:\DSH\work\script-in\不再沉默-剧本-详细版.md',
  'D:\DSH\work\script-in\不再沉默-剧本-简洁版.md'
)
foreach ($f in $targets) {
  $t = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
  $o = $t
  foreach ($x in $fixes) { $t = $t.Replace($x[0], $x[1]) }
  if ($t -ne $o) {
    [System.IO.File]::WriteAllText($f, $t, (New-Object System.Text.UTF8Encoding $false))
    Write-Output ('  已修正 ' + (Split-Path $f -Leaf))
  }
}
# 重新打包
$out = 'D:\DSH\work\不再沉默-剧本-修订版.zip'
if (Test-Path $out) { Remove-Item $out -Force }
Compress-Archive -Path 'D:\DSH\work\script-in\*' -DestinationPath $out -Force
Write-Output ('  重新打包 ' + (Get-Item $out).Length + ' 字节')
