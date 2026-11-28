$ErrorActionPreference = 'Stop'

# ---------- 1. index.html：首页加文件夹快捷区 ----------
$hf = 'D:\DSH\work\files\static\index.html'
$h = [System.IO.File]::ReadAllText($hf, [System.Text.Encoding]::UTF8)
if ($h -notmatch 'homeShortcuts') {
  $h = $h.Replace(@'
      </button>
    </div>
    <button class="logout-btn" id="homeLogout" type="button">退出</button>
'@, @'
      </button>
    </div>
    <div class="home-shortcuts" id="homeShortcuts" hidden></div>
    <button class="logout-btn" id="homeLogout" type="button">退出</button>
'@)
  [System.IO.File]::WriteAllText($hf, $h, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] index.html 快捷区"
} else { "  [SKIP] 已存在" }

# ---------- 2. app.js：渲染文件夹快捷入口 ----------
$jf = 'D:\DSH\work\files\static\app.js'
$j = [System.IO.File]::ReadAllText($jf, [System.Text.Encoding]::UTF8)

if ($j -notmatch 'homeShortcuts') {
  $j = $j.Replace(
    "var homeLogout = document.getElementById('homeLogout');",
    "var homeLogout = document.getElementById('homeLogout');`nvar homeShortcuts = document.getElementById('homeShortcuts');"
  )

  $oldHome = @'
  function enterHome() {
    closeAllModals();
    setView('home');
  }
'@
  $newHome = @'
  function enterHome() {
    closeAllModals();
    setView('home');
    renderHomeShortcuts();
  }

  /** 首页的文件夹快捷入口（只显示根目录的文件夹，data 目录隐藏） */
  async function renderHomeShortcuts() {
    if (!homeShortcuts) return;
    homeShortcuts.hidden = true;
    homeShortcuts.textContent = '';
    try {
      var result = await apiJson('/api/list?path=%2F');
      var data = expectOk(result, '');
      var dirs = normalizeEntries(data.entries).filter(function (entry) {
        return entry.type === 'dir' && entry.name !== 'data';
      });
      if (!dirs.length) return;

      var title = document.createElement('p');
      title.className = 'home-shortcuts-title';
      title.textContent = '文件夹';
      homeShortcuts.appendChild(title);

      var grid = document.createElement('div');
      grid.className = 'home-shortcut-grid';
      dirs.forEach(function (entry) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'home-shortcut';
        button.title = entry.name;

        var icon = document.createElement('span');
        icon.className = 'home-shortcut-icon';
        icon.setAttribute('aria-hidden', 'true');

        var name = document.createElement('span');
        name.className = 'home-shortcut-name';
        name.textContent = entry.name;

        button.appendChild(icon);
        button.appendChild(name);
        button.addEventListener('click', function () {
          enterFiles('/' + entry.name);
        });
        grid.appendChild(button);
      });

      homeShortcuts.appendChild(grid);
      homeShortcuts.hidden = false;
    } catch (err) {
      /* 快捷入口失败不影响首页 */
    }
  }
'@
  if ($j.Contains($oldHome)) {
    $j = $j.Replace($oldHome, $newHome)
    [System.IO.File]::WriteAllText($jf, $j, (New-Object System.Text.UTF8Encoding $false))
    "  [OK] app.js 快捷入口"
  } else { "  [SKIP] enterHome 锚点未匹配" }
} else { "  [SKIP] app.js 已存在" }

& 'D:\IT\nodejs\node.exe' --check $jf 2>&1 | Out-String
"  app.js EXIT=$LASTEXITCODE"

# ---------- 3. CSS：快捷区 + 退出按钮移到右上 ----------
$cf = 'D:\DSH\work\files\static\app.css'
$c = [System.IO.File]::ReadAllText($cf, [System.Text.Encoding]::UTF8)
if ($c -notmatch 'home-shortcut-grid') {
  $addition = @'

/* ---------------- 首页文件夹快捷入口 ---------------- */
.home-screen { position: relative; }

.home-shortcuts {
  width: min(860px, 100%);
  margin: 28px auto 0;
}
.home-shortcuts-title {
  margin: 0 0 10px 2px;
  font-size: 11.5px;
  letter-spacing: 0.1em;
  color: var(--ink-3);
}
.home-shortcut-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
}
.home-shortcut {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--panel);
  color: var(--ink);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: transform 0.16s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.16s ease,
    border-color 0.16s ease;
  box-shadow: var(--shadow-sm);
}
.home-shortcut:hover {
  transform: translateY(-1px);
  border-color: var(--line-strong);
  box-shadow: var(--shadow-md);
}
.home-shortcut:active { transform: translateY(0); }
.home-shortcut-icon {
  flex: 0 0 auto;
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: rgba(196, 154, 82, 0.14);
}
.home-shortcut-icon::before {
  content: "";
  position: absolute;
  inset: 6px;
  background: #c49a52;
  -webkit-mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 6.5A2.5 2.5 0 0 1 5.5 4h4l2 2.5h7A2.5 2.5 0 0 1 21 9v8.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z'/></svg>");
  mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 6.5A2.5 2.5 0 0 1 5.5 4h4l2 2.5h7A2.5 2.5 0 0 1 21 9v8.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z'/></svg>");
  -webkit-mask-size: contain;
  mask-size: contain;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
}
.home-shortcut-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 退出按钮放到右上角 */
.logout-btn {
  position: absolute;
  top: 24px;
  right: 26px;
  margin: 0;
}
@media (max-width: 720px) {
  .logout-btn { top: 16px; right: 16px; }
}
'@
  $c = $c.TrimEnd() + $addition + "`n"
  [System.IO.File]::WriteAllText($cf, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] CSS 快捷区"
}
