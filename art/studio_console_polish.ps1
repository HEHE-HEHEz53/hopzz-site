$ErrorActionPreference = 'Stop'

# ---------- 1. 钢琴卷帘片段改为顺序排布（更像编曲轨道） ----------
$pf = 'D:\DSH\work\studio\server\plugins.py'
$pc = [System.IO.File]::ReadAllText($pf, [System.Text.Encoding]::UTF8)
$old = @'
        if isinstance(parts, list) and parts:
            for index, part in enumerate(parts):
                if not isinstance(part, dict):
                    continue
                notes = part.get("notes") or []
                duration = _midi_length({"bpm": pr.get("bpm") or bpm, "notes": notes})
                clips.append(_clip(
                    "piano-roll",
                    str(part.get("id") or f"part{index}"),
                    str(part.get("name") or f"片段 {index + 1}"),
                    0.0,
                    duration,
                    "midi",
                    {"notes": len(notes), "bpm": pr.get("bpm") or bpm},
                ))
'@
$new = @'
        if isinstance(parts, list) and parts:
            cursor = 0.0
            for index, part in enumerate(parts):
                if not isinstance(part, dict):
                    continue
                notes = part.get("notes") or []
                duration = _midi_length({"bpm": pr.get("bpm") or bpm, "notes": notes})
                clips.append(_clip(
                    "piano-roll",
                    str(part.get("id") or f"part{index}"),
                    str(part.get("name") or f"片段 {index + 1}"),
                    cursor,
                    cursor + duration,
                    "midi",
                    {"notes": len(notes), "bpm": pr.get("bpm") or bpm},
                ))
                cursor += duration
'@
if ($pc.Contains($old)) {
  $pc = $pc.Replace($old, $new)
  [System.IO.File]::WriteAllText($pf, $pc, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 钢琴卷帘片段顺序排布"
} else {
  "  [SKIP] 片段循环未匹配"
}

# ---------- 2. 工台内徽标加宽 ----------
$cf = 'D:\DSH\work\studio\static\workbench.css'
$cc = [System.IO.File]::ReadAllText($cf, [System.Text.Encoding]::UTF8)
if ($cc -notmatch 'cn-kind') {
  $cc = $cc.TrimEnd() + @'

/* 工台内的类型徽标放宽一点，别把 SECTION/DELIVERY 截断 */
.ws-body .cn-kind {
  max-width: 66px;
  font-size: 8.5px;
  letter-spacing: 0.02em;
}
.ws-body .cn-lane { height: 34px; }
.ws-body .cn-console { max-width: 100%; }
'@ + "`n"
  [System.IO.File]::WriteAllText($cf, $cc, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 徽标样式"
}

"=== 校验 ==="
& python -c "import ast;ast.parse(open(r'D:\DSH\work\studio\server\plugins.py',encoding='utf-8').read());print('  plugins.py OK')"
