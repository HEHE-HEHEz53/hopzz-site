$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\files\static\app.css'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

# 1) 首页两个大卡片的 emoji 换成同色系线性图标（新拟物不要彩色 emoji）
$c = $c.Replace(@'
.choice-icon {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 10px;
  border-radius: 18px;
  background: var(--neu-base);
  font-size: 22px;
  box-shadow: var(--neu-recessed-sm);
}
'@, @'
.choice-icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 10px;
  border-radius: 18px;
  background: var(--neu-base);
  font-size: 0;
  color: #7f8798;
  box-shadow: var(--neu-recessed-sm);
}
.choice-icon::before {
  content: "";
  width: 22px;
  height: 22px;
  background: currentColor;
  -webkit-mask-size: contain;
  mask-size: contain;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
}
.choice-card:nth-child(1) .choice-icon::before {
  -webkit-mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M13 2 4.5 13.5H11l-1 8.5 9-12h-6.5z'/></svg>");
  mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M13 2 4.5 13.5H11l-1 8.5 9-12h-6.5z'/></svg>");
}
.choice-card:nth-child(2) .choice-icon::before {
  -webkit-mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 6.5A2.5 2.5 0 0 1 5.5 4h4l2 2.5h7A2.5 2.5 0 0 1 21 9v8.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z'/></svg>");
  mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 6.5A2.5 2.5 0 0 1 5.5 4h4l2 2.5h7A2.5 2.5 0 0 1 21 9v8.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z'/></svg>");
}
'@)

# 2) 手机端：动作按钮换到第二行，避免「分享」被拆成两行
$c = $c.Replace(@'
  .entry-row { padding: 14px 16px; gap: 12px; border-radius: 20px; }
  .entry-icon { width: 40px; height: 40px; border-radius: 14px; }
  .entry-actions { opacity: 1; }
  .row-btn { padding: 5px 8px; font-size: 11.5px; }
'@, @'
  .entry-row {
    padding: 14px 16px;
    gap: 10px 12px;
    border-radius: 20px;
    flex-wrap: wrap;
  }
  .entry-icon { width: 40px; height: 40px; border-radius: 14px; }
  .entry-info { flex: 1 1 auto; }
  .entry-actions {
    flex: 1 1 100%;
    justify-content: flex-end;
    opacity: 1;
    margin-top: 2px;
  }
  .row-btn {
    padding: 6px 12px;
    font-size: 12px;
    white-space: nowrap;
    box-shadow: var(--neu-raised-sm);
  }
  .toggle-btn { padding: 5px 12px 5px 7px; }
  .toggle-btn .toggle-knob { width: 18px; height: 18px; }
'@)

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
"CSS 已更新"

# 3) 资源版本 v6
$hf = 'D:\DSH\work\files\static\index.html'
$h = [System.IO.File]::ReadAllText($hf, [System.Text.Encoding]::UTF8)
$h = $h.Replace('app.css?v=5', 'app.css?v=6').Replace('app.js?v=5', 'app.js?v=6')
[System.IO.File]::WriteAllText($hf, $h, (New-Object System.Text.UTF8Encoding $false))
"index.html 版本 v6"
Select-String -Path $hf -Pattern 'app\.(css|js)\?v' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" }
