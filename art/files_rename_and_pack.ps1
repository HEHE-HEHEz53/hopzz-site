$ErrorActionPreference = 'Stop'
$renames = @(
  @('鲸鱼娘头像', 'HOPZZ 头像'),
  @('鲸鱼娘网盘', 'hehez53 网盘'),
  @('手机上的鲸鱼娘网盘', '手机上的 hehez53 网盘'),
  @('鲸鱼娘', 'hehez53')
)
$targets = @(
  'D:\DSH\work\files\static\index.html',
  'D:\DSH\work\files\static\app.js',
  'D:\DSH\work\files\server\app.py'
)
foreach ($f in $targets) {
  $t = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
  $o = $t
  foreach ($r in $renames) { $t = $t.Replace($r[0], $r[1]) }
  if ($t -ne $o) {
    [System.IO.File]::WriteAllText($f, $t, (New-Object System.Text.UTF8Encoding $false))
    Write-Output ('  已更新 ' + (Split-Path $f -Leaf))
  }
}

# 打包剧本
$src = 'D:\DSH\work\script-in'
$out = 'D:\DSH\work\不再沉默-剧本-修订版.zip'
if (Test-Path $out) { Remove-Item $out -Force }
Compress-Archive -Path (Join-Path $src '*') -DestinationPath $out -Force
Write-Output ('  打包完成: ' + $out + '  ' + (Get-Item $out).Length + ' 字节')
