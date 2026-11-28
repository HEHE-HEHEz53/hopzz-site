$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\files\static\app.css'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

# 1) 补一级「更小」的阴影：hover 用来缩小
Rep @'
  --neu-raised-sm: 4px 4px 8px var(--neu-shadow), -4px -4px 8px var(--neu-highlight);
'@ @'
  --neu-raised-sm: 4px 4px 8px var(--neu-shadow), -4px -4px 8px var(--neu-highlight);
  --neu-raised-xs: 2px 2px 5px var(--neu-shadow), -2px -2px 5px var(--neu-highlight);
'@ '新增 raised-xs'

# 2) 按钮 hover：只缩阴影，不位移
Rep @'
  box-shadow: var(--neu-raised);
}
.primary-btn:hover { box-shadow: var(--neu-raised-hover); }
.primary-btn:active {
  box-shadow: var(--neu-recessed-sm);
  transform: translateY(0);
}
'@ @'
  box-shadow: var(--neu-raised);
}
.primary-btn:hover { box-shadow: var(--neu-raised-hover); }
.primary-btn:active { box-shadow: var(--neu-recessed-sm); }
'@ '主按钮去位移'

Rep @'
.ghost-btn:hover { box-shadow: var(--neu-raised); color: var(--neu-text); }
.ghost-btn:active { box-shadow: var(--neu-recessed-sm); }
'@ @'
.ghost-btn:hover { box-shadow: var(--neu-raised-xs); color: var(--neu-text); }
.ghost-btn:active { box-shadow: var(--neu-recessed-sm); }
'@ 'ghost 按钮 hover 缩小'

Rep @'
.danger-btn:hover { box-shadow: var(--neu-raised); }
'@ @'
.danger-btn:hover { box-shadow: var(--neu-raised-xs); }
'@ 'danger 按钮 hover 缩小'

Rep @'
.icon-btn:hover { box-shadow: var(--neu-raised); color: var(--neu-text); }
'@ @'
.icon-btn:hover { box-shadow: var(--neu-raised-xs); color: var(--neu-text); }
'@ 'icon 按钮 hover 缩小'

# 3) 首页大卡片：去掉浮起位移
Rep @'
.choice-card:hover {
  box-shadow: var(--neu-raised-hover);
  transform: translateY(-2px);
}
.choice-card:active {
  box-shadow: var(--neu-recessed);
  transform: translateY(0);
}
'@ @'
.choice-card:hover { box-shadow: var(--neu-raised-hover); }
.choice-card:active { box-shadow: var(--neu-recessed); }
'@ '首页卡片去位移'

# 4) 文件夹快捷入口
Rep '.home-shortcut:hover { box-shadow: var(--neu-raised); transform: translateY(-1px); }' `
    '.home-shortcut:hover { box-shadow: var(--neu-raised-xs); }' '快捷入口 hover'
Rep '.home-shortcut:active { box-shadow: var(--neu-recessed-sm); transform: translateY(0); }' `
    '.home-shortcut:active { box-shadow: var(--neu-recessed-sm); }' '快捷入口 active'

# 5) 文件行：hover 从 4px 缩到 2px，active 转内凹
Rep @'
.entry-row:hover,
.entry-row:focus-visible {
  box-shadow: var(--neu-raised);
  transform: translateY(-1px);
}
'@ @'
.entry-row:hover,
.entry-row:focus-visible { box-shadow: var(--neu-raised-xs); }
.entry-row:active { box-shadow: var(--neu-recessed-sm); }
'@ '文件行 hover/active'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))

"=== 复查违规 ==="
Select-String -Path $f -Pattern 'translateY' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
"  （只剩入场动画里的 translateY 才算正常）"
