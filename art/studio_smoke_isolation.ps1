$ErrorActionPreference = 'Stop'

# smoke 脚本改用临时目录，避免污染真实工作站数据
$files = @(
  'D:\DSH\work\studio\server\smoke_plugins.py',
  'D:\DSH\work\studio\server\smoke_arrange.py'
)
foreach ($f in $files) {
  $c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
  if ($c -notmatch 'STUDIO_SMOKE') {
    $c = $c.Replace(
      'SERVER_DIR = "/opt/hopzz-studio/server"',
      'STUDIO_SMOKE = "/tmp/studio-smoke"' + "`n" + 'SERVER_DIR = "/opt/hopzz-studio/server"'
    )
    $c = $c.Replace(
      'from fastapi.testclient import TestClient  # noqa: E402',
      'os.makedirs(STUDIO_SMOKE, exist_ok=True)' + "`n" + 'os.environ["STUDIO_ROOT"] = STUDIO_SMOKE' + "`n" + 'os.environ["DB_PATH"] = "/tmp/studio-smoke/db.sqlite"' + "`n`n" + 'from fastapi.testclient import TestClient  # noqa: E402'
    )
    [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
    "  [OK] $(Split-Path $f -Leaf) 改用 /tmp/studio-smoke"
  } else {
    "  [SKIP] $(Split-Path $f -Leaf) 已是临时目录"
  }
  & python -c "import ast;ast.parse(open(r'$f',encoding='utf-8').read());print('    语法 OK')"
}
