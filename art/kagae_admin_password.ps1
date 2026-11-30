$ErrorActionPreference = 'Stop'

# ---------- 1) 设置页加“修改密码” ----------
$f = 'D:\DSH\work\kagae\admin\static\admin.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
$c = $c.Replace(@'
      '<div class="row" style="margin-top:16px"><button class="primary" data-action="save-settings">保存设置</button></div>' +
      '</div>';
'@, @'
      '<div class="row" style="margin-top:16px"><button class="primary" data-action="save-settings">保存设置</button></div>' +
      '</div>' +
      '<div class="block" style="max-width:760px">' +
      '<h3>账户密码</h3>' +
      '<p class="dim">修改当前管理员密码。忘记密码时，可在服务器执行 ' +
      '<code>/opt/kagae/scripts/reset_admin_password.sh</code> 生成新密码。</p>' +
      '<div class="row" style="margin-top:12px">' +
      '<label style="margin:0" class="grow">原密码<input id="pw-old" type="password" autocomplete="current-password"></label>' +
      '<label style="margin:0" class="grow">新密码<input id="pw-new" type="password" autocomplete="new-password"></label>' +
      '<label style="margin:0" class="grow">确认新密码<input id="pw-new2" type="password" autocomplete="new-password"></label>' +
      '</div>' +
      '<div class="row" style="margin-top:12px"><button class="primary" data-action="save-password">修改密码</button></div>' +
      '<div class="msg" id="pw-msg"></div>' +
      '</div>';
'@)

$c = $c.Replace(@'
      } else if (action === 'save-settings') {
'@, @'
      } else if (action === 'save-password') {
        var oldPw = document.getElementById('pw-old').value;
        var newPw = document.getElementById('pw-new').value;
        var newPw2 = document.getElementById('pw-new2').value;
        var msgEl = document.getElementById('pw-msg');
        msgEl.className = 'msg';
        if (newPw !== newPw2) { msgEl.className = 'msg err'; msgEl.textContent = '两次输入的新密码不一致'; return; }
        try {
          await K.api('/admin/api/password', { method: 'PUT', body: { old_password: oldPw, new_password: newPw } });
          msgEl.className = 'msg ok'; msgEl.textContent = '密码已修改，下次登录请用新密码';
          document.getElementById('pw-old').value = '';
          document.getElementById('pw-new').value = '';
          document.getElementById('pw-new2').value = '';
          K.toast('密码已修改', true);
        } catch (err) { msgEl.className = 'msg err'; msgEl.textContent = err.message; }
      } else if (action === 'save-settings') {
'@)
[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
'  [OK] 设置页密码表单'

# ---------- 2) 登录页提示 + 重置脚本说明 ----------
$f2 = 'D:\DSH\work\kagae\admin\templates\login.html'
$c2 = [System.IO.File]::ReadAllText($f2, [System.Text.Encoding]::UTF8)
if ($c2 -notmatch 'reset_admin_password') {
  $c2 = $c2.Replace('</form>', @'
      <p class="hint" style="margin-top:14px">忘记密码？在服务器执行
        <code>/opt/kagae/scripts/reset_admin_password.sh</code> 会生成新密码并写入
        <code>/opt/kagae/INITIAL_ADMIN.txt</code>。</p>
    </form>
'@)
  [System.IO.File]::WriteAllText($f2, $c2, (New-Object System.Text.UTF8Encoding $false))
  '  [OK] 登录页提示'
}

# ---------- 3) 重置脚本 ----------
$script = @'
#!/bin/bash
# 重置 A 管理台（kagae.hopzz.top/admin）管理员密码
set -euo pipefail
cd /opt/kagae
NEWPW=$(/opt/kagae/venv/bin/python - <<'PY'
import secrets, string
alphabet = string.ascii_letters + string.digits
print("Ka" + "".join(secrets.choice(alphabet) for _ in range(12)))
PY
)
/opt/kagae/venv/bin/python - "$NEWPW" <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db, config, security
pw = sys.argv[1]
conn = db.connect(config.ADMIN_DB)
row = conn.execute("SELECT id, username FROM admin_users ORDER BY id LIMIT 1").fetchone()
if not row:
    conn.execute("INSERT INTO admin_users(username, password_hash, role, status) VALUES ('admin', ?, 'super', 'active')",
                 (security.hash_password(pw),))
else:
    conn.execute("UPDATE admin_users SET password_hash=?, status='active', updated_at=datetime('now') WHERE id=?",
                 (security.hash_password(pw), row["id"]))
conn.execute("DELETE FROM admin_sessions")
conn.commit()
conn.close()
print("管理员用户:", row["username"] if row else "admin")
PY
cat > /opt/kagae/INITIAL_ADMIN.txt <<EOF
A 管理台（kagae.hopzz.top/admin）
用户名：admin
密码：${NEWPW}
生成时间：$(date '+%Y-%m-%d %H:%M:%S')
EOF
chmod 600 /opt/kagae/INITIAL_ADMIN.txt
chown www-data:www-data /opt/kagae/INITIAL_ADMIN.txt

echo "新密码：${NEWPW}"
echo "已写入 /opt/kagae/INITIAL_ADMIN.txt，并清空所有管理员登录会话。"
systemctl restart kagae-admin >/dev/null 2>&1 || true
'@
[System.IO.File]::WriteAllText('D:\DSH\work\kagae\scripts\reset_admin_password.sh', $script.Replace("`r`n", "`n"), (New-Object System.Text.UTF8Encoding $false))
'  [OK] 重置脚本'
