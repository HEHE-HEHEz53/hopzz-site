/* 账户中心管理页逻辑 */
(function () {
  'use strict';
  var view = document.getElementById('view');
  var state = { tab: 'accounts', q: '', status: '' };

  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(text, ok) {
    var el = document.getElementById('toast');
    el.textContent = text || '';
    el.className = 'toast show' + (ok ? '' : ' err');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  async function api(path, options) {
    var opt = options || {};
    var res = await fetch(path, {
      method: opt.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('未登录'); }
    if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  // ---------------------------------------------------------------- 账户

  async function accounts() {
    var data = await api('/admin/api/accounts?q=' + encodeURIComponent(state.q) +
      '&status=' + encodeURIComponent(state.status));
    var rows = data.items.map(function (a) {
      return '<tr><td>' + a.id + '</td><td>' + esc(a.username) +
        '<div class="dim">' + esc(a.email) + '</div></td><td>' +
        (a.status === 'active' ? '<span class="tag ok">正常</span>' :
          a.status === 'banned' ? '<span class="tag bad">封禁</span>' : '<span class="tag">已删除</span>') +
        '<div class="dim">' + esc(a.ban_reason || '') + '</div></td>' +
        '<td class="dim">' + esc(a.last_login_at || '-') + '</td>' +
        '<td><button class="sm ghost" data-act="ban" data-id="' + a.id + '" data-name="' + esc(a.username) + '">封禁</button> ' +
        '<button class="sm ghost" data-act="unban" data-id="' + a.id + '">解封</button> ' +
        '<button class="sm danger" data-act="delete" data-id="' + a.id + '" data-name="' + esc(a.username) + '">删除</button></td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="block"><h3>账户（' + data.total + '）</h3>' +
      '<div class="row" style="margin-bottom:10px">' +
      '<input class="grow" id="q" placeholder="搜用户名或邮箱" value="' + esc(state.q) + '">' +
      '<select id="status"><option value="">全部状态</option>' +
      ['active', 'banned', 'deleted'].map(function (s) {
        return '<option value="' + s + '"' + (state.status === s ? ' selected' : '') + '>' + s + '</option>';
      }).join('') + '</select>' +
      '<button id="searchBtn">搜索</button></div>' +
      '<table><thead><tr><th>ID</th><th>账户</th><th>状态</th><th>最近登录</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">没有匹配账户</td></tr>') + '</tbody></table></div>';

    document.getElementById('searchBtn').onclick = function () {
      state.q = document.getElementById('q').value.trim();
      state.status = document.getElementById('status').value;
      accounts();
    };
    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      var id = btn.dataset.id;
      try {
        if (btn.dataset.act === 'ban') {
          var reason = prompt('封禁原因（' + btn.dataset.name + '）', '违规');
          if (reason === null) return;
          await api('/admin/api/accounts/' + id + '/ban', { method: 'POST', body: { reason: reason } });
          toast('已封禁', true);
        } else if (btn.dataset.act === 'unban') {
          await api('/admin/api/accounts/' + id + '/unban', { method: 'POST' });
          toast('已解封', true);
        } else if (btn.dataset.act === 'delete') {
          if (!confirm('删除账户 ' + btn.dataset.name + '？用户名将永久保留，不可再注册。')) return;
          var r2 = prompt('删除原因', '管理员删除');
          if (r2 === null) return;
          await api('/admin/api/accounts/' + id, { method: 'DELETE', body: { reason: r2 } });
          toast('已删除', true);
        }
        accounts();
      } catch (err) { toast(err.message, false); }
    }, { once: true });
  }

  // ---------------------------------------------------------------- 已删除用户名

  async function deleted() {
    var data = await api('/admin/api/deleted-usernames');
    var rows = data.items.map(function (d) {
      return '<tr><td>' + esc(d.username) + '</td><td>' + d.account_id + '</td><td>' + esc(d.reason || '') +
        '</td><td class="dim">' + esc(d.deleted_at) + '</td></tr>';
    }).join('');
    view.innerHTML = '<div class="block"><h3>已删除用户名（' + data.items.length + '）</h3>' +
      '<p class="dim">这些用户名永久不可再注册</p>' +
      '<table><thead><tr><th>用户名</th><th>原账户</th><th>原因</th><th>时间</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="4" class="dim">暂无</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 公告

  async function announcements() {
    var data = await api('/admin/api/announcements');
    var rows = data.items.map(function (a) {
      return '<tr><td>' + a.id + '</td><td>' + esc(a.title) + '<div class="dim">' + esc((a.content || '').slice(0, 60)) +
        '</div></td><td>' + (a.published ? '<span class="tag ok">已发布</span>' : '<span class="tag">草稿</span>') +
        '</td><td class="dim">' + esc(a.created_at) + '</td>' +
        '<td><button class="sm danger" data-del="' + a.id + '">删除</button></td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="block"><h3>发公告</h3>' +
      '<div class="row"><input class="grow" id="a-title" placeholder="标题">' +
      '<input id="a-level" placeholder="level" value="info" style="width:100px"></div>' +
      '<textarea id="a-content" placeholder="内容" style="margin-top:8px"></textarea>' +
      '<div class="row" style="margin-top:8px"><label style="margin:0"><input type="checkbox" id="a-pub" checked> 立即发布</label>' +
      '<button id="a-send">发布</button></div></div>' +
      '<div class="block"><h3>公告列表</h3><table><thead><tr><th>ID</th><th>标题</th><th>状态</th><th>时间</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">暂无</td></tr>') + '</tbody></table></div>';

    document.getElementById('a-send').onclick = async function () {
      try {
        await api('/admin/api/announcements', { method: 'POST', body: {
          title: document.getElementById('a-title').value.trim(),
          content: document.getElementById('a-content').value.trim(),
          level: document.getElementById('a-level').value.trim(),
          published: document.getElementById('a-pub').checked,
        }});
        toast('已发布', true);
        announcements();
      } catch (err) { toast(err.message, false); }
    };
    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-del]');
      if (!btn) return;
      try {
        await api('/admin/api/announcements/' + btn.dataset.del, { method: 'DELETE' });
        toast('已删除', true);
        announcements();
      } catch (err) { toast(err.message, false); }
    }, { once: true });
  }

  // ---------------------------------------------------------------- 私信

  async function messages() {
    var data = await api('/admin/api/messages');
    var rows = data.items.map(function (m) {
      return '<tr><td>' + m.id + '</td><td>@' + esc(m.username || m.to_account_id) + '</td><td>' + esc(m.title) +
        '</td><td class="dim">' + (m.read_at ? '已读' : '未读') + '</td><td class="dim">' + esc(m.created_at) + '</td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="block"><h3>发私信</h3>' +
      '<div class="row"><input id="m-to" placeholder="收件人账户 ID" style="width:160px">' +
      '<input class="grow" id="m-title" placeholder="标题"></div>' +
      '<textarea id="m-content" placeholder="内容" style="margin-top:8px"></textarea>' +
      '<div class="row" style="margin-top:8px"><button id="m-send">发送</button></div></div>' +
      '<div class="block"><h3>最近发送</h3><table><thead><tr><th>ID</th><th>收件人</th><th>标题</th><th>状态</th><th>时间</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">暂无</td></tr>') + '</tbody></table></div>';

    document.getElementById('m-send').onclick = async function () {
      try {
        await api('/admin/api/messages', { method: 'POST', body: {
          to_account_id: Number(document.getElementById('m-to').value),
          title: document.getElementById('m-title').value.trim(),
          content: document.getElementById('m-content').value.trim(),
        }});
        toast('已发送', true);
        messages();
      } catch (err) { toast(err.message, false); }
    };
  }

  // ---------------------------------------------------------------- 审计

  async function audit() {
    var data = await api('/admin/api/audit');
    var rows = data.items.map(function (a) {
      return '<tr><td>' + a.id + '</td><td>' + esc(a.actor_type || '') + '</td><td>' + esc(a.action) +
        '</td><td class="dim">' + esc(a.ip || '') + '</td><td class="dim">' + esc(a.created_at) + '</td></tr>';
    }).join('');
    view.innerHTML = '<div class="block"><h3>审计日志</h3><table><thead><tr><th>ID</th><th>角色</th><th>动作</th>' +
      '<th>IP</th><th>时间</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="dim">暂无</td></tr>') +
      '</tbody></table></div>';
  }

  var renderers = { accounts: accounts, deleted: deleted, announcements: announcements, messages: messages, audit: audit };

  async function go(tab) {
    state.tab = tab;
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    view.innerHTML = '<p class="dim">读取中…</p>';
    try { await renderers[tab](); }
    catch (err) { view.innerHTML = '<p class="msg err">' + esc(err.message) + '</p>'; }
  }

  document.getElementById('tabs').addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-tab]');
    if (btn) go(btn.dataset.tab);
  });

  document.getElementById('logout').addEventListener('click', async function () {
    try { await api('/admin/api/logout', { method: 'POST' }); } catch (e) {}
    location.href = '/admin/login';
  });

  api('/admin/api/me').then(function (me) {
    document.getElementById('who').textContent = '@' + me.username;
    go('accounts');
  }).catch(function () { location.href = '/admin/login'; });
})();
