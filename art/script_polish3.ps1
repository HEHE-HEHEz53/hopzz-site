$ErrorActionPreference = 'Stop'
$dir = 'D:\DSH\work\script-in\角色台词本'
$fixes = @(
  @('*（肖箫背着人摇的时候，他看见了。他动了一下，还是没出声。）*', '*（肖箫背着人抬手的时候，他看见了。他动了一下，还是没出声。）*'),
  @('*（转身走开前，蹲下去捡纸团，背对着他们。肖箫在他背后摇了两下，他没有察觉。）*', '*（转身走开前，蹲下去捡纸团，背对着他们。肖箫在他背后虚拍了两下，他没有察觉。）*'),
  @('*（低下头，转过身去。肖箫在他背后又摇了一下，他恰好回头，正看见。什么也没说，又低下头。）*', '*（低下头，转过身去。肖箫在他背后又虚拍了一下，他恰好回头，正看见。什么也没说，又低下头。）*'),
  @('1. 三次“背后动作”是全剧最冷的细节：场1对后背摇两下、场2被回头撞见、场4抬手又放下。', '1. 三次“背后动作”是全剧最冷的细节：场1对后背虚拍两下、场2被回头撞见、场4抬手又放下。'),
  @('*（走在前面，忽然回头，正好看见肖箫对着林小北的后背摇。咳了一声。肖箫立刻站直。）*', '*（走在前面，忽然回头，正好看见肖箫对着林小北的后背抬手虚拍。咳了一声。肖箫立刻站直。）*'),
  @('*（周然站出来说话，他跟着陈昊往外走。肖箫在最后又摇了一下，被林小北回头撞见。）*', '*（周然站出来说话，他跟着陈昊往外走。肖箫在最后又虚拍了一下，被林小北回头撞见。）*')
)
$counts = @{}
Get-ChildItem $dir -Filter *.md | ForEach-Object {
  $t = [System.IO.File]::ReadAllText($_.FullName, [System.Text.Encoding]::UTF8)
  $o = $t
  foreach ($f in $fixes) {
    if ($t.Contains($f[0])) { $t = $t.Replace($f[0], $f[1]); $counts[$_.Name] = ($counts[$_.Name] + 1) }
  }
  if ($t -ne $o) { [System.IO.File]::WriteAllText($_.FullName, $t, (New-Object System.Text.UTF8Encoding $false)) }
}
Write-Output '角色本修正：'
$counts.GetEnumerator() | ForEach-Object { Write-Output ('  ' + $_.Key + ': ' + $_.Value) }

Write-Output '=== 全目录残留 ==='
$all = Get-ChildItem 'D:\DSH\work\script-in' -Recurse -Filter *.md
foreach ($term in @('摇', '肥嘟嘟', '气氛组', '摔身步', '二维码', '一拉一锯', '电摇')) {
  $files = @()
  foreach ($f in $all) {
    $txt = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
    if ($txt.Contains($term)) { $files += $f.Name }
  }
  if ($files.Count -gt 0) { Write-Output ('  [' + $term + '] ' + ($files -join ', ')) }
}
