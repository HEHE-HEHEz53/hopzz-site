/* Kagae 聊天站：对话记录只存浏览器 localStorage */
(function () {
  'use strict';

  var thread = document.getElementById('thread');
  var input = document.getElementById('input');
  var sendBtn = document.getElementById('sendBtn');
  var convsEl = document.getElementById('convs');
  var modelSel = document.getElementById('modelSel');
  var emptyEl = document.getElementById('empty');

  var account = null;
  var store = { conversations: [], active_id: '' };
  var models = [];
  var sending = false;
  var banned = false;

  function key(id) { return 'kagae_chat_v1:' + id; }

  function load() {
    try {
      var raw = localStorage.getItem(key(account.id));
      var data = raw ? JSON.parse(raw) : null;
      if (data && Array.isArray(data.conversations)) store = data;
    } catch (e) { /* ignore */ }
    if (!store.active_id && store.conversations[0]) store.active_id = store.conversations[0].id;
  }

  function save() {
    try { localStorage.setItem(key(account.id), JSON.stringify(store)); } catch (e) { /* quota */ }
  }

  function active() {
    return store.conversations.find(function (c) { return c.id === store.active_id; }) || null;
  }

  function newConv() {
    var conv = { id: 'c' + Date.now(), title: '新对话', model: models[0] ? models[0].name : '', created_at: Date.now(), updated_at: Date.now(), messages: [] };
    store.conversations.unshift(conv);
    store.active_id = conv.id;
    save();
    render();
  }

  function fmtTime(ts) {
    var d = new Date(ts);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function render() {
    var conv = active();
    emptyEl.hidden = !!(conv && conv.messages.length);
    thread.innerHTML = conv ? conv.messages.map(function (m) {
      return '<div class="msg ' + m.role + (m.pending ? ' pending' : '') + '">' +
        '<div class="bubble">' + esc(m.content) + '</div>' +
        '<div class="time">' + (m.role === 'user' ? '你' : 'kagae-0145') + ' · ' + fmtTime(m.ts || Date.now()) + '</div></div>';
    }).join('') : '';
    if (!conv || !conv.messages.length) {
      thread.appendChild(emptyEl);
      emptyEl.hidden = false;
    }
    thread.scrollTop = thread.scrollHeight;
    renderConvs();
    if (conv && conv.model) modelSel.value = conv.model;
  }

  function renderConvs() {
    convsEl.innerHTML = store.conversations.map(function (c) {
      return '<div class="conv' + (c.id === store.active_id ? ' active' : '') + '" data-id="' + c.id + '">' +
        '<span>' + esc(c.title || '新对话') + '</span><button data-del="' + c.id + '">✕</button></div>';
    }).join('');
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
    if (res.status === 401) { location.href = '/chat/sso/login?next=/chat/'; throw new Error('未登录'); }
    if (res.status === 403 && data.banned) {
      banned = true;
      lockComposer('账户受限，无法继续发送');
      throw new Error('账户受限');
    }
    if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  function lockComposer(text) {
    input.disabled = true;
    sendBtn.disabled = true;
    input.placeholder = text;
  }

  async function send() {
    var conv = active() || (newConv(), active());
    var text = input.value.trim();
    if (!text || sending || banned) return;
    sending = true;
    sendBtn.disabled = true;
    input.value = '';
    autoGrow();

    conv.messages.push({ role: 'user', content: text, ts: Date.now() });
    if (conv.messages.filter(function (m) { return m.role === 'user'; }).length === 1) {
      conv.title = text.slice(0, 24) || '新对话';
    }
    conv.model = modelSel.value || conv.model;
    conv.updated_at = Date.now();
    var pending = { role: 'assistant', content: '…', ts: Date.now(), pending: true };
    conv.messages.push(pending);
    save(); render();

    var history = conv.messages.filter(function (m) { return !m.pending; }).slice(0, -1).map(function (m) {
      return { role: m.role, content: m.content };
    });

    try {
      var data = await api('api/chat', { method: 'POST', body: {
        model: conv.model, message: text, history: history,
      }});
      pending.pending = false;
      pending.content = data.reply || '……';
      pending.ts = Date.now();
    } catch (err) {
      pending.pending = false;
      pending.content = '[逻辑阻断] ' + (err.message || '发送失败');
    }
    conv.updated_at = Date.now();
    save(); render();
    sending = false;
    sendBtn.disabled = false;
    input.focus();
  }

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  }

  async function init() {
    var me = await api('api/me');
    account = me.account;
    document.getElementById('who').textContent = '@' + account.username;
    var mods = await api('api/models');
    models = mods.items;
    modelSel.innerHTML = models.length
      ? models.map(function (m) { return '<option value="' + m.name + '">' + esc(m.display_name) + '</option>'; }).join('')
      : '<option value="">无可用模型</option>';

    load();
    if (!store.conversations.length) newConv(); else render();

    loadAnnouncements();
    loadMessages();
  }

  async function loadAnnouncements() {
    try {
      var data = await api('api/announcements');
      if (data.items.length) {
        var a = data.items[0];
        var n = document.getElementById('notice');
        n.innerHTML = '<b>' + esc(a.level || '公告') + '</b> · ' + esc(a.title) + ' — ' + esc(a.content);
        n.hidden = false;
      }
    } catch (e) { /* ignore */ }
  }

  async function loadMessages() {
    try {
      var data = await api('api/messages');
      var unread = data.items.filter(function (m) { return !m.read_at; }).length;
      document.getElementById('msgDot').hidden = unread === 0;
      var list = document.getElementById('msgList');
      list.innerHTML = data.items.length ? data.items.map(function (m) {
        return '<div class="mail' + (m.read_at ? '' : ' unread') + '" data-id="' + m.id + '">' +
          '<h4>' + esc(m.title) + '</h4><p>' + esc(m.content) + '</p></div>';
      }).join('') : '<p class="dim">没有私信</p>';
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- 事件

  document.getElementById('composer').addEventListener('submit', function (ev) {
    ev.preventDefault();
    send();
  });
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); }
  });
  input.addEventListener('input', autoGrow);
  modelSel.addEventListener('change', function () {
    var conv = active();
    if (conv) { conv.model = modelSel.value; save(); }
  });

  document.getElementById('newBtn').addEventListener('click', function () { newConv(); input.focus(); });
  document.getElementById('menuBtn').addEventListener('click', function () {
    document.getElementById('side').classList.toggle('open');
  });

  convsEl.addEventListener('click', function (ev) {
    var del = ev.target.closest('button[data-del]');
    if (del) {
      store.conversations = store.conversations.filter(function (c) { return c.id !== del.dataset.del; });
      if (store.active_id === del.dataset.del) store.active_id = store.conversations[0] ? store.conversations[0].id : '';
      save(); render();
      return;
    }
    var item = ev.target.closest('.conv');
    if (item) { store.active_id = item.dataset.id; save(); render(); document.getElementById('side').classList.remove('open'); }
  });

  document.getElementById('exportBtn').addEventListener('click', function () {
    var conv = active();
    if (!conv) return;
    var md = '# ' + (conv.title || '对话') + '\n\n' + conv.messages.filter(function (m) { return !m.pending; })
      .map(function (m) { return (m.role === 'user' ? '**你**' : '**花芽江**') + '\n\n' + m.content + '\n'; }).join('\n');
    var blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (conv.title || 'kagae-chat') + '.md';
    a.click();
  });

  document.getElementById('logoutBtn').addEventListener('click', async function () {
    try {
      await fetch('https://acct.hopzz.top/api/logout', { method: 'POST', credentials: 'include' });
    } catch (e) {}
    document.cookie = 'kagae_chat_session=; Max-Age=0; path=/';
    location.href = '/chat/sso/login?next=/chat/';
  });

  document.getElementById('msgBtn').addEventListener('click', function () {
    document.getElementById('drawer').hidden = false;
  });
  document.getElementById('closeDrawer').addEventListener('click', function () {
    document.getElementById('drawer').hidden = true;
  });
  document.getElementById('msgList').addEventListener('click', async function (ev) {
    var mail = ev.target.closest('.mail');
    if (!mail || mail.classList.contains('read')) return;
    try {
      await api('api/messages/' + mail.dataset.id + '/read', { method: 'POST' });
      mail.classList.remove('unread');
      mail.classList.add('read');
      loadMessages();
    } catch (e) { /* ignore */ }
  });

  init().catch(function (err) { lockComposer(err.message || '加载失败'); });
})();
