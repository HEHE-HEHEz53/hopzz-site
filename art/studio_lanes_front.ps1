$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\arrange.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

# 1) 轨道数量
Rep "      showPool: true," "      showPool: true,`n      lanes: 4," '轨道数'

# 2) paintLane：渲染多条轨道，drop 按行号放置
$oldLane = @'
    var scroll = h('div', { class: 'ag-scroll' }, [
      h('div', { class: 'ag-canvas', style: 'width:' + width + 'px;height:' + (state.items.length ? 200 : 160) + 'px' }, [
        ruler,
        h('div', {
          class: 'ag-track',
          'data-track': 'song',
          ondragover: function (event) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            var rect = event.currentTarget.getBoundingClientRect();
            var at = (event.clientX - rect.left) / state.pxPerSec;
            state.hoverTime = snapValue(Math.max(0, at));
            ghost.style.display = 'block';
            ghost.style.left = (state.hoverTime * state.pxPerSec) + 'px';
          },
          ondragleave: function () { ghost.style.display = 'none'; },
          ondrop: function (event) {
            event.preventDefault();
            ghost.style.display = 'none';
            var key = event.dataTransfer.getData('text/ag-clip');
            var clip = clipByKey(key);
            if (!clip) return;
            var rect = event.currentTarget.getBoundingClientRect();
            var at = snapValue(Math.max(0, (event.clientX - rect.left) / state.pxPerSec));
            addClip(clip, at);
          }
        }),
        ghost
      ])
    ]);

    lane.appendChild(scroll);

    var track = scroll.querySelector('.ag-track');
    state.items.forEach(function (item) { track.appendChild(buildItemNode(item)); });
'@
$newLane = @'
    var laneHeight = 56;
    var canvasHeight = state.lanes * laneHeight + 18;
    var rows = [];
    for (var laneIndex = 0; laneIndex < state.lanes; laneIndex += 1) {
      rows.push(h('div', {
        class: 'ag-track',
        'data-lane': String(laneIndex),
        style: 'top:' + (laneIndex * laneHeight) + 'px',
        ondragover: function (event) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          var rect = event.currentTarget.getBoundingClientRect();
          var at = snapValue(Math.max(0, (event.clientX - rect.left) / state.pxPerSec));
          state.hoverTime = at;
          ghost.style.display = 'block';
          ghost.style.left = (at * state.pxPerSec) + 'px';
          ghost.style.top = (event.currentTarget.offsetTop + 6) + 'px';
          ghost.style.height = (laneHeight - 14) + 'px';
          ghost.dataset.lane = event.currentTarget.getAttribute('data-lane');
        },
        ondragleave: function () { ghost.style.display = 'none'; },
        ondrop: function (event) {
          event.preventDefault();
          ghost.style.display = 'none';
          var key = event.dataTransfer.getData('text/ag-clip');
          var clip = clipByKey(key);
          if (!clip) return;
          var rect = event.currentTarget.getBoundingClientRect();
          var at = snapValue(Math.max(0, (event.clientX - rect.left) / state.pxPerSec));
          addClip(clip, at, parseInt(event.currentTarget.getAttribute('data-lane'), 10) || 0);
        }
      }));
    }

    var scroll = h('div', { class: 'ag-scroll' }, [
      h('div', { class: 'ag-canvas', style: 'width:' + width + 'px;height:' + canvasHeight + 'px' }, [ruler].concat(rows).concat([ghost]))
    ]);
    lane.appendChild(scroll);

    var stack = scroll.querySelector('.ag-canvas');
    state.items.forEach(function (item) { stack.appendChild(buildItemNode(item, laneHeight)); });
'@
Rep $oldLane $newLane '多条轨道渲染'

# 3) buildItemNode：按 lane 定位
Rep @'
  function buildItemNode(item) {
    var left = Number(item.start || 0) * state.pxPerSec;
    var width = Math.max(24, Number(item.duration || 1) * state.pxPerSec);
    var node = h('div', {
      class: 'ag-item ag-kind--' + (item.kind || 'midi') + (item.id === state.selected ? ' is-selected' : ''),
      style: 'left:' + left + 'px;width:' + width + 'px',
'@ @'
  function buildItemNode(item, laneHeight) {
    var left = Number(item.start || 0) * state.pxPerSec;
    var width = Math.max(24, Number(item.duration || 1) * state.pxPerSec);
    var rowTop = (Number(item.lane || 0) * (laneHeight || 56)) + 8;
    var node = h('div', {
      class: 'ag-item ag-kind--' + (item.kind || 'midi') + (item.id === state.selected ? ' is-selected' : ''),
      style: 'left:' + left + 'px;width:' + width + 'px;top:' + rowTop + 'px',
'@ '片段按轨道定位'

# 4) addClip 带 lane
Rep @'
  function addClip(clip, at) {
    var duration = clip.duration > 0 ? clip.duration : 8;
    var item = {
      id: uid('it'),
      key: clip.key,
      sourceId: clip.source.id,
      module: clip.module,
      clipId: clip.id,
      label: clip.label,
      kind: clip.kind,
      start: Math.max(0, Math.round(at * 1000) / 1000),
      duration: Math.round(Math.min(duration, 600) * 1000) / 1000
    };
'@ @'
  function addClip(clip, at, lane) {
    var duration = clip.duration > 0 ? clip.duration : 8;
    var item = {
      id: uid('it'),
      key: clip.key,
      sourceId: clip.source.id,
      module: clip.module,
      clipId: clip.id,
      label: clip.label,
      kind: clip.kind,
      lane: Math.max(0, Math.min(state.lanes - 1, parseInt(lane, 10) || 0)),
      start: Math.max(0, Math.round(at * 1000) / 1000),
      duration: Math.round(Math.min(duration, 600) * 1000) / 1000
    };
'@ 'addClip 支持 lane'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"arrange.js EXIT=$LASTEXITCODE"

# 5) 样式：轨道绝对定位
$cf = 'D:\DSH\work\studio\static\arrange.css'
$cc = [System.IO.File]::ReadAllText($cf, [System.Text.Encoding]::UTF8)
$cc = $cc.Replace(@'
.ag-track {
  position: relative;
  height: 132px;
'@, @'
.ag-track {
  position: absolute;
  left: 0;
  right: 0;
  height: 48px;
'@)
$cc = $cc.Replace(".ag-item {`n  position: absolute;`n  top: 8px;`n  height: 34px;", ".ag-item {`n  position: absolute;`n  height: 32px;")
$cc = $cc.TrimEnd() + @'

/* 多条歌曲轨 */
.ag-canvas { position: relative; }
.ag-track + .ag-track { margin-top: 0; }
.ag-ghost { z-index: 3; }
'@ + "`n"
[System.IO.File]::WriteAllText($cf, $cc, (New-Object System.Text.UTF8Encoding $false))
"arrange.css 已更新"
