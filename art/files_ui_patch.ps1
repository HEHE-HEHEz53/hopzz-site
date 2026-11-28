$ErrorActionPreference = 'Stop'

# ---------- 1. index.html：主题色、配色方案、资源版本 ----------
$hf = 'D:\DSH\work\files\static\index.html'
$h = [System.IO.File]::ReadAllText($hf, [System.Text.Encoding]::UTF8)
$h = $h.Replace('<meta name="theme-color" content="#0a2e58">',
  '<meta name="theme-color" content="#f7f6f3" media="(prefers-color-scheme: light)">' + "`n" +
  '  <meta name="theme-color" content="#14181c" media="(prefers-color-scheme: dark)">')
$h = $h.Replace('<meta name="color-scheme" content="dark">', '<meta name="color-scheme" content="light dark">')
$h = $h.Replace('app.css?v=3', 'app.css?v=4')
$h = $h.Replace('app.js?v=3', 'app.js?v=4')
[System.IO.File]::WriteAllText($hf, $h, (New-Object System.Text.UTF8Encoding $false))
"  [OK] index.html"

# ---------- 2. app.js：给文件图标加扩展名类（配色用） ----------
$jf = 'D:\DSH\work\files\static\app.js'
$j = [System.IO.File]::ReadAllText($jf, [System.Text.Encoding]::UTF8)
$old = @'
    var icon = document.createElement('span');
    icon.className = 'entry-icon ' + (entry.type === 'dir' ? 'is-dir' : 'is-file');
    icon.setAttribute('aria-hidden', 'true');
    row.appendChild(icon);
'@
$new = @'
    var icon = document.createElement('span');
    icon.className = 'entry-icon ' + (entry.type === 'dir' ? 'is-dir' : 'is-file');
    icon.setAttribute('aria-hidden', 'true');
    if (entry.type !== 'dir') {
      var extMatch = /\.([a-z0-9]{1,6})$/i.exec(String(entry.name || ''));
      var ext = extMatch ? extMatch[1].toLowerCase() : '';
      var kindMap = {
        png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img', svg: 'img', avif: 'img', bmp: 'img',
        mp3: 'audio', wav: 'audio', flac: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio', aac: 'audio',
        mp4: 'video', mov: 'video', mkv: 'video', webm: 'video', avi: 'video',
        pdf: 'doc', doc: 'doc', docx: 'doc', xls: 'doc', xlsx: 'doc', ppt: 'doc', pptx: 'doc',
        txt: 'doc', md: 'doc', csv: 'doc',
        zip: 'zip', rar: 'zip', '7z': 'zip', tar: 'zip', gz: 'zip'
      };
      if (kindMap[ext]) icon.classList.add('ext-' + kindMap[ext]);
    }
    row.appendChild(icon);
'@
if ($j.Contains($old)) {
  $j = $j.Replace($old, $new)
  [System.IO.File]::WriteAllText($jf, $j, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] app.js 图标分类"
} else { "  [SKIP] app.js 锚点未匹配" }

# ---------- 3. share.js：同样处理 ----------
$sf = 'D:\DSH\work\files\static\share.js'
if (Test-Path $sf) {
  $s = [System.IO.File]::ReadAllText($sf, [System.Text.Encoding]::UTF8)
  $oldS = @'
  var icon = document.createElement('span');
  icon.className = 'entry-icon ' + (entry.type === 'dir' ? 'is-dir' : 'is-file');
'@
  $newS = @'
  var icon = document.createElement('span');
  icon.className = 'entry-icon ' + (entry.type === 'dir' ? 'is-dir' : 'is-file');
  if (entry.type !== 'dir') {
    var extMatch2 = /\.([a-z0-9]{1,6})$/i.exec(String(entry.name || ''));
    var ext2 = extMatch2 ? extMatch2[1].toLowerCase() : '';
    var kindMap2 = {
      png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img', svg: 'img', avif: 'img', bmp: 'img',
      mp3: 'audio', wav: 'audio', flac: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio', aac: 'audio',
      mp4: 'video', mov: 'video', mkv: 'video', webm: 'video', avi: 'video',
      pdf: 'doc', doc: 'doc', docx: 'doc', xls: 'doc', xlsx: 'doc', ppt: 'doc', pptx: 'doc',
      txt: 'doc', md: 'doc', csv: 'doc',
      zip: 'zip', rar: 'zip', '7z': 'zip', tar: 'zip', gz: 'zip'
    };
    if (kindMap2[ext2]) icon.classList.add('ext-' + kindMap2[ext2]);
  }
'@
  if ($s.Contains($oldS)) {
    $s = $s.Replace($oldS, $newS)
    [System.IO.File]::WriteAllText($sf, $s, (New-Object System.Text.UTF8Encoding $false))
    "  [OK] share.js 图标分类"
  } else { "  [SKIP] share.js 锚点未匹配" }
}

"=== 语法检查 ==="
& 'D:\IT\nodejs\node.exe' --check $jf 2>&1 | Out-String
"  app.js EXIT=$LASTEXITCODE"
& 'D:\IT\nodejs\node.exe' --check $sf 2>&1 | Out-String
"  share.js EXIT=$LASTEXITCODE"
