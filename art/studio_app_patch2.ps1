$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\app.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
$crlf = $c.Contains("`r`n")
"文件换行: $(if ($crlf) { 'CRLF' } else { 'LF' })"

# 1) 插件与类型解耦（用正则，忽略换行差异）
$pattern1 = '(?s)  function availableModulesFor\(type\) \{.*?\n  \}\r?\n'
$replacement1 = @'
  function availableModulesFor(type) {
    // 插件宿主模型：任何项目都能装任何插件。
    // types 只决定「新建时推荐哪些」，这里不再按类型过滤。
    var list = state.modules.slice();
    list.sort(function (a, b) {
      var aRecommended = (type && a.types.indexOf(type) >= 0) ? 0 : 1;
      var bRecommended = (type && b.types.indexOf(type) >= 0) ? 0 : 1;
      if (aRecommended !== bRecommended) return aRecommended - bRecommended;
      return String(a.label).localeCompare(String(b.label));
    });
    return list;
  }
'@
$m1 = [regex]::Match($c, $pattern1)
if ($m1.Success) {
  if ($crlf) { $replacement1 = $replacement1 -replace "`r?`n", "`r`n" }
  $c = $c.Remove($m1.Index, $m1.Length).Insert($m1.Index, $replacement1)
  "  [OK] 插件与类型解耦（替换 $($m1.Length) 字符）"
} else {
  "  [FAIL] availableModulesFor 未匹配"
}

# 2) 模块区块可定位
$pattern2 = "  function buildModuleSection\(project, key\) \{\r?\n    var section = h\('section', \{ class: 'module-section' \}\);\r?\n"
$replacement2 = @'
  function buildModuleSection(project, key) {
    var section = h('section', {
      class: 'module-section',
      id: 'module-' + key,
      'data-module-key': key
    });
'@
$m2 = [regex]::Match($c, $pattern2)
if ($m2.Success) {
  if ($crlf) { $replacement2 = $replacement2 -replace "`r?`n", "`r`n" }
  $c = $c.Remove($m2.Index, $m2.Length).Insert($m2.Index, $replacement2)
  "  [OK] 模块区块可定位"
} else {
  "  [FAIL] buildModuleSection 未匹配"
}

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
