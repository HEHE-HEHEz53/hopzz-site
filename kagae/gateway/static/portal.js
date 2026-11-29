/* Kagae 开放平台 */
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
    toast._t = setTimeout(function () { el.className = 'toast'; }, 2400);
  }

  function copy(text, label) {
    var done = function () { toast((label || '已复制'), true); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败', false); }
      document.body.removeChild(ta);
    }
  }

  /* 只读弹窗：看得到、可复制，点按钮才关闭 */
  function openKeyModal(token, onClose) {
    var mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true">' +
      '<h3>API Key 已创建</h3>' +
      '<p class="dim">这串密钥只显示这一次。复制保存后再关闭。</p>' +
      '<code class="mono modal-token">' + esc(token) + '</code>' +
      '<div class="row" style="margin-top:14px">' +
      '<button class="primary grow" id="modal-copy">复制密钥</button>' +
      '<button id="modal-close" disabled>关闭</button></div>' +
      '<p class="dim tiny" style="margin-top:10px">关闭后将无法再查看明文，只能吊销重建。</p></div>';
    document.body.appendChild(mask);
    var closeBtn = mask.querySelector('#modal-close');
    mask.querySelector('#modal-copy').onclick = function () {
      copy(token, '密钥已复制');
      closeBtn.disabled = false;
      closeBtn.focus();
    };
    closeBtn.onclick = function () {
      if (closeBtn.disabled) return;
      document.body.removeChild(mask);
      if (onClose) onClose();
    };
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

  function fmtTokens(n) {
    n = Number(n || 0);
    if (n >= 100000000) return (n / 100000000).toFixed(2) + ' 亿';
    if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
    return String(n);
  }

  function quotaCards(quota, usage, tokensPerYuan) {
    var yuan = quota && quota.quota_yuan ? quota.quota_yuan : 0;
    var tokens = quota && quota.quota_tokens ? quota.quota_tokens : 0;
    return '<div class="stats">' +
      '<div class="stat"><span class="k">剩余额度</span><strong>' + yuan.toFixed(2) + ' 元</strong>' +
      '<span class="s">≈ ' + fmtTokens(tokens) + ' tokens</span></div>' +
      '<div class="stat"><span class="k">累计用量</span><strong>' + fmtTokens(usage ? usage.tokens : 0) + ' tokens</strong>' +
      '<span class="s">' + (usage ? usage.requests : 0) + ' 次请求</span></div>' +
      '<div class="stat"><span class="k">本月用量</span><strong>' + fmtTokens(usage ? usage.month_tokens : 0) + ' tokens</strong>' +
      '<span class="s">' + (usage ? usage.month_requests : 0) + ' 次请求</span></div>' +
      '</div>' +
      '<p class="dim">兑换比例：1 元 = ' + fmtTokens(tokensPerYuan || 10000000) + ' tokens</p>';
  }

  // ---------------------------------------------------------------- 概览

  async function overview() {
    var data = await api('/api/billing/summary');
    view.innerHTML = '<div class="card"><h3>用量与额度</h3>' +
      quotaCards(data.quota, data.usage, data.tokens_per_yuan) + '</div>' +
      '<div class="card"><h3>接入</h3>' +
      '<div class="kv"><span>Base URL</span><code>/v1</code><span>鉴权</span><code>Authorization: Bearer &lt;API Key&gt;</code></div>' +
      '<p class="dim">去「API Key」创建密钥，去「接入文档」复制调用示例。</p></div>';
    var me = await api('/api/me');
    document.getElementById('who').textContent = '@' + me.account.username;
  }

  // ---------------------------------------------------------------- Key

  async function keys() {
    var data = await api('/api/keys');
    var rows = data.items.map(function (k) {
      return '<tr><td>' + esc(k.name) + '</td><td class="mono dim">' + esc(k.prefix) + '…</td><td>' +
        (k.status === 'active' ? '<span class="tag ok">可用</span>' : '<span class="tag">已吊销</span>') +
        '</td><td class="dim">' + esc(k.last_used_at || '从未使用') + '</td>' +
        '<td>' + (k.status === 'active' ? '<button class="sm danger" data-del="' + k.id + '">吊销</button>' : '') + '</td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="card"><h3>API Key</h3>' +
      '<div class="row"><button class="primary" id="new-key">新建 Key</button></div>' +
      '<div id="key-form" hidden style="margin-top:12px">' +
      '<input id="k-name" placeholder="备注（例如：本地脚本）">' +
      '<div class="row" style="margin-top:10px"><button class="primary" id="k-create">创建</button>' +
      '<button class="ghost" id="k-cancel">取消</button></div></div>' +
      '<div id="k-new"></div></div>' +
      '<div class="card"><h3>密钥列表</h3><table><thead><tr><th>备注</th><th>前缀</th><th>状态</th><th>最近使用</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">还没有 Key</td></tr>') + '</tbody></table></div>';

    document.getElementById('new-key').onclick = function () {
      document.getElementById('key-form').hidden = false;
      document.getElementById('k-name').focus();
    };
    document.getElementById('k-cancel').onclick = function () {
      document.getElementById('key-form').hidden = true;
    };
    document.getElementById('k-create').onclick = async function () {
      try {
        var created = await api('/api/keys', { method: 'POST', body: { name: document.getElementById('k-name').value } });
        document.getElementById('key-form').hidden = true;
        document.getElementById('k-name').value = '';
        openKeyModal(created.token, function () { keys(); });
      } catch (err) { toast(err.message, false); }
    };
    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-del]');
      if (!btn) return;
      try {
        await api('/api/keys/' + btn.dataset.del, { method: 'DELETE' });
        toast('已吊销', true); keys();
      } catch (err) { toast(err.message, false); }
    }, { once: true });
  }

  // ---------------------------------------------------------------- 用量

  async function usage() {
    var data = await api('/api/usage');
    var rows = data.items.map(function (u) {
      return '<tr><td>' + esc(u.date) + '</td><td>' + esc(u.model_name) + '</td><td>' + u.requests +
        '</td><td>' + fmtTokens(u.input_tokens) + '</td><td>' + fmtTokens(u.output_tokens) + '</td><td>' + u.blocked + '</td></tr>';
    }).join('');
    view.innerHTML = '<div class="card"><h3>按天 / 模型</h3>' +
      '<table><thead><tr><th>日期</th><th>模型</th><th>请求</th><th>输入</th><th>输出</th><th>拦截</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" class="dim">暂无用量</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 接入文档

  async function docs() {
    var models = await api('/api/models');
    var base = location.origin + '/v1';
    var names = models.items.map(function (m) { return m.name; });
    var modelRows = models.items.map(function (m) {
      return '<tr><td><code class="mono">' + esc(m.name) + '</code></td><td class="dim">' + esc(m.display_name) + '</td>' +
        '<td><button class="sm" data-model="' + esc(m.name) + '">复制模型名</button></td></tr>';
    }).join('');
    var example = 'curl ' + base + '/chat/completions \\\n' +
      '  -H "Authorization: Bearer $KAGAE_KEY" \\\n' +
      '  -H "Content-Type: application/json" \\\n' +
      '  -d \'{"model":"' + (names[0] || 'kagae-0145') + '","messages":[{"role":"user","content":"你好"}]}\'';
    view.innerHTML =
      '<div class="card"><h3>地址与鉴权</h3>' +
      '<div class="block"><span class="lbl">Base URL</span><div class="row"><code class="mono grow">' + esc(base) + '</code>' +
      '<button class="sm" data-copy="' + esc(base) + '">复制</button></div></div>' +
      '<div class="block"><span class="lbl">请求头</span><div class="row"><code class="mono grow">Authorization: Bearer &lt;API Key&gt;</code>' +
      '<button class="sm" data-copy="Authorization: Bearer ">复制</button></div></div></div>' +
      '<div class="card"><h3>可用模型（实时）</h3>' +
      '<table><thead><tr><th>模型</th><th>名称</th><th></th></tr></thead><tbody>' +
      (modelRows || '<tr><td colspan="3" class="dim">暂无可用模型</td></tr>') + '</tbody></table></div>' +
      '<div class="card"><h3>调用示例</h3>' +
      '<pre class="code">' + esc(example) + '</pre>' +
      '<div class="row" style="margin-top:10px"><button class="sm" data-copy="' + esc(example) + '">复制示例</button></div></div>' +
      '<div class="card"><h3>接口</h3><table><tbody>' +
      '<tr><td class="mono">POST /v1/chat/completions</td><td class="dim">对话</td></tr>' +
      '<tr><td class="mono">GET /v1/models</td><td class="dim">模型列表</td></tr>' +
      '<tr><td class="mono">GET /v1/usage</td><td class="dim">用量</td></tr></tbody></table></div>';

    view.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-copy]');
      if (b) { copy(b.dataset.copy, '已复制'); return; }
      var m = ev.target.closest('button[data-model]');
      if (m) { copy(m.dataset.model, '模型名已复制'); }
    });
  }

  // ---------------------------------------------------------------- 充值与订单

  async function billing() {
    var data = await api('/api/billing/product');
    var orders = await api('/api/billing/orders');
    var quota = data.quota || {};
    var options = data.options || [];
    var skuRows = options.map(function (o) {
      return '<tr><td>' + esc(o.display_name || o.sku_id) + '</td><td>' + Number(o.price || 0).toFixed(2) + ' 元</td>' +
        '<td>' + Number(o.quota_yuan || o.price || 0).toFixed(2) + ' 元额度</td>' +
        '<td><button data-buy="' + esc(o.sku_id) + '">购买</button></td></tr>';
    }).join('');
    var orderRows = orders.items.map(function (o) {
      var label = { READY: '待支付', PENDING: '待支付', PAID: '已支付', REFUNDED: '已退款', UNKNOWN: '待确认', CREATED: '待支付', ERROR: '创建失败', EXPIRED: '已失效' }[o.status] || o.status;
      return '<tr><td>#' + o.id + '</td><td>' + o.amount_yuan.toFixed(2) + ' 元</td><td>' +
        (o.status === 'EXPIRED' ? '<span class="tag">已失效</span>' : esc(label)) + '</td>' +
        '<td class="dim">' + esc(o.created_at) + '</td>' +
        '<td><a class="btn sm ghost" href="' + esc(o.checkout_url) + '">查看</a></td></tr>';
    }).join('');

    view.innerHTML =
      '<div class="card"><h3>额度</h3>' + quotaCards(quota, null, data.tokens_per_yuan) + '</div>' +
      '<div class="card"><h3>充值</h3>' +
      '<table><thead><tr><th>金额</th><th>支付</th><th>到账额度</th><th></th></tr></thead><tbody>' +
      (skuRows || '<tr><td colspan="4" class="dim">暂无可购买项</td></tr>') + '</tbody></table></div>' +
      '<div class="card"><h3>我的订单</h3>' +
      '<table><thead><tr><th>订单</th><th>金额</th><th>状态</th><th>时间</th><th></th></tr></thead><tbody>' +
      (orderRows || '<tr><td colspan="5" class="dim">还没有订单</td></tr>') + '</tbody></table></div>';

    view.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-buy]');
      if (!btn) return;
      btn.disabled = true;
      try {
        var res = await api('/api/billing/purchase', { method: 'POST', body: { sku_id: btn.dataset.buy } });
        location.href = res.order.checkout_url;
      } catch (err) { toast(err.message, false); btn.disabled = false; }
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
