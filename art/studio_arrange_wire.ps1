$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\workbench.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

Rep "    { key: 'console', label: '控制台', needProject: true }," `
    "    { key: 'console', label: '控制台', needProject: true },`n    { key: 'arrange', label: '编曲', needProject: true }," `
    '新增编曲标签'

Rep @'
    if (currentTab === 'console') {
      if (!window.StudioConsole) { body.appendChild(emptyHint('控制台脚本还没加载。')); return; }
      window.StudioConsole.render(body, ctx);
    }
'@ @'
    if (currentTab === 'console') {
      if (!window.StudioConsole) { body.appendChild(emptyHint('控制台脚本还没加载。')); return; }
      window.StudioConsole.render(body, ctx);
    } else if (currentTab === 'arrange') {
      if (!window.StudioArrange) { body.appendChild(emptyHint('编曲脚本还没加载。')); return; }
      window.StudioArrange.render(body, ctx);
    }
'@ '编曲渲染分支'

Rep @'
  function render() {
    if (!body) return;
    body.textContent = '';
'@ @'
  function render() {
    if (!body) return;
    if (window.StudioArrange && window.StudioArrange.destroy) {
      try { window.StudioArrange.destroy(); } catch (err) { /* ignore */ }
    }
    body.textContent = '';
'@ '切换前销毁编曲'

Rep @'
    if (window.StudioConsole && window.StudioConsole.destroy) {
      try { window.StudioConsole.destroy(); } catch (err) { /* ignore */ }
    }
'@ @'
    if (window.StudioConsole && window.StudioConsole.destroy) {
      try { window.StudioConsole.destroy(); } catch (err) { /* ignore */ }
    }
    if (window.StudioArrange && window.StudioArrange.destroy) {
      try { window.StudioArrange.destroy(); } catch (err) { /* ignore */ }
    }
'@ '关闭时销毁编曲'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"workbench.js EXIT=$LASTEXITCODE"
& 'D:\IT\nodejs\node.exe' --check 'D:\DSH\work\studio\static\arrange.js' 2>&1 | Out-String
"arrange.js EXIT=$LASTEXITCODE"
