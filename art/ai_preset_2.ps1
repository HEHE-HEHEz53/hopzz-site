$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\ai.js'

# ---------- 1. 在设置表单里插入「常用模型」下拉 ----------
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$oldForm = @'
    var modelLabel = make('label', 'sai-label', '模型名称');
'@
$newForm = @'
    var presetLabel = make('label', 'sai-label', '常用模型（选一个自动填地址和名称）');
    var fPreset = document.createElement('select');
    fPreset.className = 'sai-select';
    var emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '— 自定义（自己填下面两项）—';
    fPreset.appendChild(emptyOpt);
    MODEL_PRESETS.forEach(function (group) {
      var optGroup = document.createElement('optgroup');
      optGroup.label = group.group;
      group.items.forEach(function (pair) {
        var opt = document.createElement('option');
        opt.value = group.base + '|' + pair[1];
        opt.textContent = pair[0] + ' · ' + pair[1];
        optGroup.appendChild(opt);
      });
      fPreset.appendChild(optGroup);
    });
    presetLabel.appendChild(fPreset);
    presetLabel.appendChild(make('span', 'sai-preset-hint',
      '共 ' + MODEL_PRESETS.reduce(function (n, g) { return n + g.items.length; }, 0) +
      ' 个常用模型，按厂商分组；没有你的就选「自定义」。'));

    var modelLabel = make('label', 'sai-label', '模型名称');
'@
if ($c.Contains($oldForm)) {
  $c = $c.Replace($oldForm, $newForm)
  "  [OK] 插入模型下拉"
} else { "  [SKIP] 表单锚点未匹配" }

# ---------- 2. 把下拉放进表单 DOM ----------
$oldAppend = '    form.appendChild(baseLabel);'
$newAppend = @'
    form.appendChild(presetLabel);
    form.appendChild(baseLabel);
'@
if ($c.Contains($oldAppend)) {
  $c = $c.Replace($oldAppend, $newAppend)
  "  [OK] 下拉加入表单"
} else { "  [SKIP] appendChild 锚点未匹配" }

# ---------- 3. refs ----------
$oldRefs = '    refs.fDefault = fDefault;'
$newRefs = @'
    refs.fDefault = fDefault;
    refs.fPreset = fPreset;
'@
if ($c.Contains($oldRefs)) {
  $c = $c.Replace($oldRefs, $newRefs)
  "  [OK] refs.fPreset"
} else { "  [SKIP] refs 锚点未匹配" }

# ---------- 4. 选中预设自动填地址/模型 ----------
$oldHandler = '    saveBtn.addEventListener(''click'', saveProviderAndTest);'
$newHandler = @'
    fPreset.addEventListener('change', function () {
      var value = fPreset.value || '';
      if (!value) {
        setCfgStatus('已切换到自定义，手动填地址和模型名');
        return;
      }
      var parts = value.split('|');
      fBase.value = parts[0] || '';
      fModel.value = parts.slice(1).join('|') || '';
      var label = fPreset.options[fPreset.selectedIndex].textContent;
      setCfgStatus('已套用「' + label + '」，填好 API Key 后点保存');
    });
    saveBtn.addEventListener('click', saveProviderAndTest);
'@
if ($c.Contains($oldHandler)) {
  $c = $c.Replace($oldHandler, $newHandler)
  "  [OK] 预设联动"
} else { "  [SKIP] 保存按钮锚点未匹配" }

# ---------- 5. renderSettings 时同步下拉选中项 ----------
$oldSync = @'
      refs.fDefault.checked = !!editing.isDefault;
'@
$newSync = @'
      refs.fDefault.checked = !!editing.isDefault;
      if (refs.fPreset) {
        var wanted = (editing.baseUrl || '') + '|' + (editing.model || '');
        var matched = '';
        for (var oi = 0; oi < refs.fPreset.options.length; oi += 1) {
          if (refs.fPreset.options[oi].value === wanted) { matched = wanted; break; }
        }
        refs.fPreset.value = matched;
      }
'@
if ($c.Contains($oldSync)) {
  $c = $c.Replace($oldSync, $newSync)
  "  [OK] 回填下拉状态"
} else { "  [SKIP] renderSettings 锚点未匹配" }

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
Select-String -Path $f -Pattern 'MODEL_PRESETS|fPreset' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" } | Select-Object -First 8
