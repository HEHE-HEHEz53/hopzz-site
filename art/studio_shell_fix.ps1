$ErrorActionPreference = 'Stop'

# ---------- 1. 外壳类名 .wb- → .ws-（避免与 panels.js 的 .wb- 冲突） ----------
$jf = 'D:\DSH\work\studio\static\workbench.js'
$j = [System.IO.File]::ReadAllText($jf, [System.Text.Encoding]::UTF8)
$j = $j.Replace("'wb-overlay'", "'ws-overlay'").Replace("'wb-panel'", "'ws-panel'")
$j = $j.Replace("'wb-head'", "'ws-head'").Replace("'wb-tabs'", "'ws-tabs'")
$j = $j.Replace("'wb-tab'", "'ws-tab'").Replace("'wb-body'", "'ws-body'")
$j = $j.Replace("'wb-close btn btn-ghost btn-icon'", "'ws-close btn btn-ghost btn-icon'")
$j = $j.Replace("'wb-brand'", "'ws-brand'").Replace("'wb-dot'", "'ws-dot'")
$j = $j.Replace("'wb-empty'", "'ws-empty'").Replace("'wb-locked'", "'ws-locked'")
$j = $j.Replace(".wb-tab", ".ws-tab").Replace(".wb-overlay", ".ws-overlay")
[System.IO.File]::WriteAllText($jf, $j, (New-Object System.Text.UTF8Encoding $false))
"  [OK] workbench.js 类名改为 ws-"

$cf = 'D:\DSH\work\studio\static\workbench.css'
$c = [System.IO.File]::ReadAllText($cf, [System.Text.Encoding]::UTF8)
$c = $c.Replace('.wb-', '.ws-').Replace('body.ws-locked', 'body.ws-locked')
[System.IO.File]::WriteAllText($cf, $c, (New-Object System.Text.UTF8Encoding $false))
"  [OK] workbench.css 类名改为 ws-"

# ---------- 2. 控制台嵌入外壳时的样式 + 列宽 ----------
$embed = @'

/* ---------------- 嵌在工台里时去掉自己的外框 ---------------- */
.ws-body > .cn-console {
  border: 0;
  box-shadow: none;
  background: transparent;
  padding: 0;
  border-radius: 0;
  min-height: 100%;
}

/* 轨道标签列加宽，允许两行，避免「片段 / …」被截断 */
@media (min-width: 721px) {
  .ws-body .cn-ruler,
  .ws-body .cn-track {
    grid-template-columns: 190px minmax(0, 1fr);
  }
  .ws-body .cn-track-head {
    width: 190px;
    align-items: flex-start;
    gap: 6px;
    padding-top: 2px;
  }
  .ws-body .cn-track-open {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    line-height: 1.32;
  }
}
'@
$cc = [System.IO.File]::ReadAllText($cf, [System.Text.Encoding]::UTF8)
if ($cc -notmatch '嵌在工台里') {
  $cc = $cc.TrimEnd() + $embed + "`n"
  [System.IO.File]::WriteAllText($cf, $cc, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 控制台嵌入样式"
}

# ---------- 3. 修正系统面板端口：files 实际是 8200 ----------
$pf = 'D:\DSH\work\studio\server\plugins.py'
$pc = [System.IO.File]::ReadAllText($pf, [System.Text.Encoding]::UTF8)
$old = '("files", "鲸鱼娘网盘", 8101, "hopzz-files", "https://f.hopzz.top"),'
$new = '("files", "鲸鱼娘网盘", 8200, "hopzz-files", "https://f.hopzz.top"),'
if ($pc.Contains($old)) {
  $pc = $pc.Replace($old, $new)
  [System.IO.File]::WriteAllText($pf, $pc, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 网盘端口改为 8200"
} else {
  "  [SKIP] 端口行未匹配"
}

"=== 校验 ==="
& 'D:\IT\nodejs\node.exe' --check $jf 2>&1 | Out-String
"  workbench.js EXIT=$LASTEXITCODE"
& python -c "import ast;ast.parse(open(r'D:\DSH\work\studio\server\plugins.py',encoding='utf-8').read());print('  plugins.py OK')"
Select-String -Path $cf -Pattern '^\.ws-|ws-body' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" } | Select-Object -First 8
