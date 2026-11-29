/* Kagae 开放平台前端 */
(function () {
  'use strict';
  var view = document.getElementById('view');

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
      headers: Object.assign({ 'Content-Type': 'application/json' }, opt.headers || {}),
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401) { location.href = '/sso/login?next=/api'; throw new Error('未登录'); }
    if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  // ---------------------------------------------------------------- 概览

  async function overview() {
    var me = await api('/api/me');
    document.getElementById('who').textContent = '@' + me.account.username;
    var models = await api('/api/models');
    var usage = await api('/api/usage');
    view.innerHTML =
      '<div class="card"><h3>概览</h3>' +
      '<p>账户：' + esc(me.account.display_name) + ' · 开发者 #' + me.developer.id +
      ' · 套餐：' + esc(me.plan ? me.plan.name : '无') + '</p>' +
      '<p class="dim">可用模型：' + models.items.map(function (m) { return esc(m.name); }).join('、') + '</p>' +
      '<p class="dim">累计请求 ' + usage.totals.requests + ' 次 · 输入 ' + usage.totals.input_tokens +
      ' tokens · 输出 ' + usage.totals.output_tokens + ' tokens</p>' +
      '<pre class="code">Base URL: https://kagae.hopzz.top/v1\nAuthorization: Bearer &lt;API Key&gt;\nPOST /v1/chat/completions</pre>' +
      '</div>' +
      '<div class="card"><h3>快速开始</h3><pre>curl https://kagae.hopzz.top/v1/chat/completions \\\n  -H "Authorization: Bearer $KAGAE_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"model":"' + esc(models.items[0] ? models.items[0].name : 'kagae-0145') +
      '","messages":[{"role":"user","content":"你好"}]}\'</pre></div>';
  }

  // ---------------------------------------------------------------- Keys

  async function keys() {
    var data = await api('/api/keys');
    var rows = data.items.map(function (k) {
      return '<tr><td>' + esc(k.name) + '</td><td class="dim">' + esc(k.prefix) + '…</td><td>' +
        (k.status === 'active' ? '<span class="tag ok">可用</span>' : '<span class="tag">已吊销</span>') +
        '</td><td class="dim">' + esc(k.last_used_at || '从未使用') + '</td>' +
        '<td>' + (k.status === 'active' ? '<button class="danger" data-del="' + k.id + '">吊销</button>' : '') + '</td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="card"><h3>新建 API Key</h3>' +
      '<div class="row"><input id="k-name" placeholder="备注名，如 本地脚本">' +
      '<button id="k-create">创建 Key</button></div>' +
      '<div id="k-new"></div></div>' +
      '<div class="card"><h3>我的 Key</h3><table><thead><tr><th>名称</th><th>前缀</th><th>状态</th><th>最近使用</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">还没有 Key</td></tr>') + '</tbody></table></div>';

    document.getElementById('k-create').onclick = async function () {
      try {
        var created = await api('/api/keys', { method: 'POST', body: { name: document.getElementById('k-name').value } });
        document.getElementById('k-new').innerHTML =
          '<pre class="code">' + esc(created.token) + '</pre><p class="dim">明文只显示这一次，请立刻保存。</p>';
        toast('已创建 Key', true);
      } catch (err) { toast(err.message, false); }
    };
    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-del]');
      if (!btn) return;
      try {
        await api('/api/keys/' + btn.dataset.del, { method: 'DELETE' });
        toast('已吊销，立即失效', true);
        keys();
      } catch (err) { toast(err.message, false); }
    }, { once: true });
  }

  // ---------------------------------------------------------------- 用量

  async function usage() {
    var data = await api('/api/usage');
    var rows = data.items.map(function (u) {
      return '<tr><td>' + esc(u.date) + '</td><td>' + esc(u.model_name) + '</td><td>' + u.requests +
        '</td><td>' + u.input_tokens + '</td><td>' + u.output_tokens + '</td><td>' + u.blocked + '</td></tr>';
    }).join('');
    view.innerHTML = '<div class="card"><h3>用量（按天/模型）</h3>' +
      '<table><thead><tr><th>日期</th><th>模型</th><th>请求</th><th>输入</th><th>输出</th><th>拦截</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" class="dim">暂无用量</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 文档

  async function docs() {
    var data = await api('/api/docs');
    var models = data.models.map(function (m) { return m.name + '（' + m.display_name + '）'; }).join('\n');
    view.innerHTML =
      '<div class="card"><h3>接入文档</h3>' +
      '<pre class="code">Base URL: ' + esc(data.base_url) + '\n鉴权: ' + esc(data.auth) + '\n\n模型:\n' + esc(models) +
      '\n\nPOST /v1/chat/completions\nGET  /v1/models\nGET  /v1/models/{name}\nGET  /v1/usage\nGET  /v1/health</pre></div>' +
      '<div class="card"><h3>示例</h3><pre class="code">curl ' + esc(data.base_url) + '/chat/completions \\\n  -H "Authorization: Bearer $KAGAE_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'' +
      esc(JSON.stringify(data.example.body)) + '\'</pre></div>';
  }

  // ---------------------------------------------------------------- 账单

  async function billing() {
    var balance = await api('/api/billing/balance');
    var plans = await api('/api/plans');
    var tx = await api('/api/billing/transactions');
    var planRows = plans.items.map(function (p) {
      return '<tr><td>' + esc(p.name) + '</td><td>' + (p.price_cents / 100).toFixed(2) + ' 元</td><td>' +
        p.quota_tokens_per_month + ' tokens/月</td><td>' + p.rate_limit_per_min + ' 次/分</td>' +
        '<td>' + (p.price_cents > 0 ? '<button data-buy="' + p.id + '">下单</button>' : '<span class="dim">默认</span>') + '</td></tr>';
    }).join('');
    var txRows = tx.items.map(function (t) {
      return '<tr><td class="dim">' + esc(t.created_at) + '</td><td>' + esc(t.type) + '</td><td>' + (t.amount_cents / 100).toFixed(2) +
        '</td><td>' + (t.balance_after / 100).toFixed(2) + '</td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="card"><h3>余额</h3><p style="font-size:22px">' + (balance.balance_cents / 100).toFixed(2) + ' 元</p>' +
      '<p class="dim">超出套餐额度后按 token 扣费；余额不足返回 402</p></div>' +
      '<div class="card"><h3>套餐</h3><table><thead><tr><th>名称</th><th>价格</th><th>额度</th><th>限速</th><th></th></tr></thead><tbody>' +
      planRows + '</tbody></table></div>' +
      '<div class="card"><h3>流水</h3><table><thead><tr><th>时间</th><th>类型</th><th>金额</th><th>余额</th></tr></thead><tbody>' +
      (txRows || '<tr><td colspan="4" class="dim">暂无流水</td></tr>') + '</tbody></table></div>';

    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-buy]');
      if (!btn) return;
      try {
        var order = await api('/api/orders', { method: 'POST', body: { plan_id: Number(btn.dataset.buy) } });
        toast('订单 #' + order.order_id + ' 已创建（支付通道待接入）', true);
      } catch (err) { toast(err.message, false); }
    }, { once: true });
  }

  var renderers = { overview: overview, keys: keys, usage: usage, docs: docs, billing: billing };

  async function go(tab) {
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    view.innerHTML = '<p class="dim">读取中…</p>';
    try { await renderers[tab](); }
    catch (err) { view.innerHTML = '<p class="dim">' + esc(err.message) + '</p>'; }
  }

  document.getElementById('tabs').addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-tab]');
    if (btn) go(btn.dataset.tab);
  });

  go('overview');
})();
