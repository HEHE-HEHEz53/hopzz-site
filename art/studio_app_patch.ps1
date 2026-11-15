$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\app.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

# 1) 插件与类型解耦：所有插件对任何项目都可用（types 只用于「推荐」）
Rep @'
  function availableModulesFor(type) {
    return state.modules.filter(function (module) {
      return module.types.indexOf('*') >= 0 || module.types.indexOf(type) >= 0;
    });
  }
'@ @'
  function availableModulesFor(type) {
    // 插件宿主模型：任何项目都能装任何插件。
    // types 只决定「新建时推荐哪些」，这里不再做过滤。
    var list = state.modules.slice();
    list.sort(function (a, b) {
      var aRecommended = (type && a.types.indexOf(type) >= 0) ? 0 : 1;
      var bRecommended = (type && b.types.indexOf(type) >= 0) ? 0 : 1;
      if (aRecommended !== bRecommended) return aRecommended - bRecommended;
      return String(a.label).localeCompare(String(b.label));
    });
    return list;
  }
'@ '插件与类型解耦'

# 2) 模块区块加上可定位的 data 属性（控制台点击片段时跳转用）
Rep @'
  function buildModuleSection(project, key) {
    var section = h('section', { class: 'module-section' });
'@ @'
  function buildModuleSection(project, key) {
    var section = h('section', {
      class: 'module-section',
      id: 'module-' + key,
      'data-module-key': key
    });
'@ '模块区块可定位'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
"已写入 app.js"
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
