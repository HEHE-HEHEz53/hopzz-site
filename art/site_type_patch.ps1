$ErrorActionPreference = 'Stop'

# ---------- 1. 主站作品卡片：支持「发布」的中文类型 ----------
$f = 'D:\DSH\work\deploy\site\assets\app.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
$oldLabel = @'
  var TYPE_LABEL = {
    music: "音乐", lyrics: "歌词", art: "绘画", code: "代码",
    video: "视频", story: "剧情", world: "世界观", oc: "OC", other: "其他"
  };
'@
$newLabel = @'
  var TYPE_LABEL = {
    music: "音乐", lyrics: "歌词", art: "绘画", code: "代码",
    video: "视频", story: "剧情", world: "世界观", oc: "OC", other: "其他",
    // 工作台「发布」面板的内容类型
    "作品": "作品", "文件": "文件", "链接": "链接", "文本": "文本",
    "合集": "合集", mixed: "发布", publish: "发布"
  };
'@
if ($c.Contains($oldLabel)) {
  $c = $c.Replace($oldLabel, $newLabel)
  "  [OK] 类型标签"
} else { "  [SKIP] 类型标签未匹配" }

$oldIcon = @'
  var TYPE_ICON = {
    music: "♪", lyrics: "✎", art: "✦", code: "⌘",
    video: "▶", story: "❧", world: "◉", oc: "☺", other: "⋯"
  };
'@
$newIcon = @'
  var TYPE_ICON = {
    music: "♪", lyrics: "✎", art: "✦", code: "⌘",
    video: "▶", story: "❧", world: "◉", oc: "☺", other: "⋯",
    "作品": "◈", "文件": "▤", "链接": "↗", "文本": "¶",
    "合集": "▦", mixed: "◈", publish: "◈"
  };
'@
if ($c.Contains($oldIcon)) {
  $c = $c.Replace($oldIcon, $newIcon)
  "  [OK] 类型图标"
} else { "  [SKIP] 类型图标未匹配" }

# 发布条目没链接时，卡片不要指到 "#work"，指向正文区块
$oldHref = '    card.href = item.url || "#work";'
$newHref = @'
    card.href = item.url || (item.links && item.links[0] && item.links[0].url) || "#work";
    if (!item.url && !(item.links && item.links.length)) {
      card.removeAttribute("target");
    }
'@
if ($c.Contains($oldHref)) {
  $c = $c.Replace($oldHref, $newHref)
  "  [OK] 卡片链接兜底"
} else { "  [SKIP] 卡片链接未匹配" }

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"  app.js EXIT=$LASTEXITCODE"
