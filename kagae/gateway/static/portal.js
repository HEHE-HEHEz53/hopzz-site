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
    var data = await api('/api/billing/product');
    var options = data.options || [];
    var access = data.access || {};
    var remaining = access.remaining != null ? access.remaining : 0;
    var granted = access.access_granted === true || access.decision === 'ALLOW';

    var skuRows = options.map(function (o) {
      return '<tr><td>' + esc(o.display_name || o.sku_id) + '</td><td>' + esc(o.price) + ' 元</td>' +
        '<td>' + (o.quota_amount || 1) + ' ' + esc(o.quota_unit === 'POINT' ? '积分' : (o.quota_unit || '')) + '</td>' +
        '<td><button data-buy="' + esc(o.sku_id) + '">购买</button></td></tr>';
    }).join('');

    view.innerHTML =
      '<div class="card"><h3>可用额度</h3>' +
      '<p style="font-size:24px;font-weight:600">' + remaining + ' 积分</p>' +
      '<p class="dim">' + (granted ? '额度充足，可直接调用 /v1 接口' : '额度不足，购买后即可调用 /v1 接口') + '</p>' +
      '<p class="dim">1 元 = 1 积分；免费额度用完后，每次 API 请求核销 ' + (data.points_per_call || 1) + ' 积分</p></div>' +
      '<div class="card"><h3>购买额度</h3>' +
      '<table><thead><tr><th>套餐</th><th>价格</th><th>积分</th><th></th></tr></thead><tbody>' +
      (skuRows || '<tr><td colspan="4" class="dim">商户未配置套餐</td></tr>') + '</tbody></table>' +
      '<div id="pay-box" style="margin-top:12px"></div></div>' +
      '<div class="card"><h3>说明</h3>' +
      '<p class="dim">支付由支付宝「一人付」提供。创建购买入口不代表已付款；付款后额度由支付宝统一管理，' +
      '以服务端 <code>access</code> / <code>consume</code> 结果为准。</p></div>';

    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-buy]');
      if (!btn) return;
      btn.disabled = true;
      try {
        var res = await api('/api/billing/purchase', { method: 'POST', body: { sku_id: btn.dataset.buy } });
        var order = res.order || {};
        var box = document.getElementById('pay-box');
        box.innerHTML = '<div class="note">订单 #' + order.id + ' 已创建，请用支付宝打开：' +
          '<a href="' + esc(order.pay_url || '#') + '" target="_blank" rel="noopener">唤起支付宝</a>' +
          ' · <a href="' + esc(order.qr_url || '#') + '" target="_blank" rel="noopener">收银台 / 二维码</a>' +
          ' <button data-status="' + order.id + '" class="sm">查询支付状态</button></div>';
      } catch (err) { toast(err.message, false); }
      btn.disabled = false;
    }, { once: true });

    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-status]');
      if (!btn) return;
      try {
        var res = await api('/api/billing/order/' + btn.dataset.status);
        toast('订单状态：' + res.status + (res.status === 'UNKNOWN' ? '（待确认，稍后再查）' : ''), true);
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
