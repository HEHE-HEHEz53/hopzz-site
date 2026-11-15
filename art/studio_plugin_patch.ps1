$ErrorActionPreference = 'Stop'

# ---------- 1. 模块与项目类型解耦：任何项目可装任何插件 ----------
$pf = 'D:\DSH\work\studio\server\projects.py'
$pc = [System.IO.File]::ReadAllText($pf, [System.Text.Encoding]::UTF8)
$old = @'
def _module_applies(module_id: str, project_type: str) -> bool:
    spec = MODULES.get(module_id)
    if not spec:
        return False
    allowed = spec.get("types") or ["*"]
    return "*" in allowed or project_type in allowed
'@
$new = @'
def _module_applies(module_id: str, project_type: str) -> bool:
    """插件与项目类型解耦：任何类型都能安装任何插件。

    `types` 只作为「新建项目时的推荐插件」，不再是限制条件。
    这样工作台才像 VST 宿主：乐器、效果器想装就装。
    """
    return module_id in MODULES
'@
if ($pc.Contains($old)) {
  $pc = $pc.Replace($old, $new)
  [System.IO.File]::WriteAllText($pf, $pc, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 插件与项目类型解耦"
} else {
  "  [SKIP] _module_applies 未匹配"
}

# ---------- 2. 挂载插件宿主与合并路由 ----------
$af = 'D:\DSH\work\studio\server\app.py'
$ac = [System.IO.File]::ReadAllText($af, [System.Text.Encoding]::UTF8)
$oldMount = 'for mod_name, attr in (("projects", "router"), ("media", "router"), ("ai", "router"), ("share", "router")):'
$newMount = 'for mod_name, attr in (("projects", "router"), ("media", "router"), ("ai", "router"), ("share", "router"), ("plugins", "router"), ("merge", "router")):'
if ($ac.Contains($oldMount)) {
  $ac = $ac.Replace($oldMount, $newMount)
  [System.IO.File]::WriteAllText($af, $ac, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 已挂载 plugins / merge 路由"
} else {
  "  [SKIP] 挂载行未匹配"
}

"=== 语法检查 ==="
foreach ($f in @('projects.py', 'app.py', 'plugins.py', 'merge.py')) {
  & python -c "import ast,sys;ast.parse(open(r'D:\DSH\work\studio\server\$f',encoding='utf-8').read());print('  OK  $f')"
}
