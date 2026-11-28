$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\files\static\app.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

# 1) 元素引用
Rep "var uploadStatusBar = document.getElementById('uploadStatusBar');" `
    "var uploadStatusBar = document.getElementById('uploadStatusBar');`nvar hiddenToggle = document.getElementById('hiddenToggle');" `
    'hiddenToggle 引用'

# 2) state 字段
Rep @'
      path: '/',
      entries: [],
'@ @'
      path: '/',
      entries: [],
      showHidden: false,
      hiddenCount: 0,
'@ 'state 字段'

# 3) loadDirectory 带 show_hidden
Rep "      var result = await apiJson('/api/list?path=' + encodeURIComponent(path));" `
    "      var listUrl = '/api/list?path=' + encodeURIComponent(path);`n      if (state.showHidden) listUrl += '&show_hidden=1';`n      var result = await apiJson(listUrl);" `
    '列表请求参数'

# 4) 记录隐藏数量
Rep "      state.entries = normalizeEntries(data.entries);" `
    "      state.entries = normalizeEntries(data.entries);`n      state.hiddenCount = Number(data.hiddenCount || 0);" `
    'hiddenCount'

# 5) 隐藏文件样式
Rep "    row.className = 'entry-row';" `
    "    row.className = 'entry-row';`n    if (entry.hidden) row.classList.add('is-hidden');" `
    '隐藏行样式'

# 6) 隐藏标记徽章
Rep @'
    if (entry.shareToken) {
'@ @'
    if (entry.hidden) {
      var hiddenBadge = document.createElement('span');
      hiddenBadge.className = 'entry-badge is-hidden-badge';
      hiddenBadge.textContent = '隐藏';
      hiddenBadge.title = '以 . 开头的隐藏文件';
      info.appendChild(hiddenBadge);
    }

    if (entry.shareToken) {
'@ '隐藏徽章'

# 7) 底部统计里提示隐藏数量
Rep @'
    var text = '共 ' + state.entries.length + ' 项';
    if (files > 0) text += ' · 文件 ' + files + ' 个';
    totalLine.textContent = text;
'@ @'
    var text = '共 ' + state.entries.length + ' 项';
    if (files > 0) text += ' · 文件 ' + files + ' 个';
    totalLine.textContent = text;

    if (!state.showHidden && state.hiddenCount > 0) {
      var hint = document.createElement('span');
      hint.className = 'hidden-hint';
      hint.textContent = ' · 还有 ' + state.hiddenCount + ' 个隐藏文件';
      hint.title = '点这里显示隐藏文件';
      hint.addEventListener('click', function () { setShowHidden(true); });
      totalLine.appendChild(hint);
    }
'@ '底部隐藏提示'

# 8) 开关逻辑 + 初始化
Rep "  async function boot() {" @'
  function setShowHidden(on) {
    state.showHidden = !!on;
    try { localStorage.setItem('files.showHidden', on ? '1' : '0'); } catch (err) { /* ignore */ }
    if (hiddenToggle) {
      hiddenToggle.classList.toggle('is-on', state.showHidden);
      hiddenToggle.setAttribute('aria-pressed', state.showHidden ? 'true' : 'false');
    }
    if (state.view === 'files') loadDirectory(state.path);
  }

  async function boot() {
'@ 'setShowHidden'

# 9) 启动时恢复偏好并绑定按钮
Rep "    } catch (err) {`n      showLogin('');" @'
    } catch (err) {
      showLogin('');
'@ 'boot 锚点探测'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
Select-String -Path $f -Pattern 'hiddenToggle|showHidden|hiddenCount' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" } | Select-Object -First 12
