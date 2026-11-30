/* Kagae 管理台前端 */
(function () {
  'use strict';
  var esc = K.esc;
  var view = document.getElementById('view');
  var titleEl = document.getElementById('tab-title');
  var TITLES = {
    overview: '概览', settings: '设置', words: '敏感词', providers: '供应商',
    models: '模型', playground: '对话调试', knowledge: '知识库', assistant: '辅助 AI', audit: '审计',
  };

  function setTitle(tab) { titleEl.textContent = TITLES[tab] || tab; }

  function btn(label, cls, action) {
    return '<button class="' + cls + '" data-action="' + action + '">' + label + '</button>';
  }

  // ---------------------------------------------------------------- 概览

  async function renderOverview() {
    var data = await K.api('/admin/api/settings');
    var models = await K.api('/admin/api/models');
    var words = await K.api('/admin/api/sensitive-words');
    var assistant = await K.api('/admin/api/assistant/config');
    var published = models.items.filter(function (m) { return m.status === 'published'; }).length;
    view.innerHTML =
      '<div class="grid2">' +
      '<div class="block"><h3>模型</h3><p>共 ' + models.items.length + ' 个，已发布 ' + published + ' 个</p>' +
        '<p class="dim">kagae-0145 · ' + (models.items[0] ? esc(models.items[0].status) : '-') + '</p></div>' +
      '<div class="block"><h3>敏感词</h3><p>' + words.total + ' 条</p><p class="dim">命中即短路，不调外部模型</p></div>' +
      '<div class="block"><h3>辅助 AI</h3><p>' + (assistant.config.enabled ? '已启用' : '已停用') +
        ' · 自动学习 ' + (assistant.config.auto_learn_enabled ? '开' : '关') + '</p>' +
        '<button class="sm ghost" data-action="toggle-assistant">' + (assistant.config.enabled ? '停用' : '启用') + '</button></div>' +
      '<div class="block"><h3>本地优先</h3><p>' + (data.settings.local_first_enabled ? '开' : '关') + '</p>' +
        '<p class="dim">本地知识库 / N-gram 兜底</p></div>' +
      '</div>';
  }

  // ---------------------------------------------------------------- 设置

  async function renderSettings() {
    var data = await K.api('/admin/api/settings');
    var s = data.settings;
    view.innerHTML =
      '<div class="block" style="max-width:760px">' +
      '<h3>对话系统</h3>' +
      '<label>全局 system_prompt（模型级会覆盖它）</label>' +
      '<textarea id="s-system_prompt">' + esc(s.system_prompt) + '</textarea>' +
      '<label>防御话术（敏感词命中时返回）</label>' +
      '<textarea id="s-defense_response" style="min-height:70px">' + esc(s.defense_response) + '</textarea>' +
      '<div class="row" style="margin-top:14px">' +
        '<label style="margin:0"><input type="checkbox" id="s-local"' + (s.local_first_enabled ? ' checked' : '') + '> 本地优先</label>' +
        '<label style="margin:0">上下文条数 <input id="s-ctx" type="number" style="width:90px" value="' + s.max_context_messages + '"></label>' +
        '<label style="margin:0">外部超时(秒) <input id="s-timeout" type="number" style="width:90px" value="' + s.external_timeout_seconds + '"></label>' +
      '</div>' +
      '<div class="sec" style="margin-top:20px;padding-top:14px;border-top:1px solid var(--line)">' +
      '<h3 style="margin-bottom:6px">辅助 AI 协作输出</h3>' +
      '<p class="dim" style="margin-bottom:8px">开启后，辅助 AI 的理解/整理能力会并入模型的 system prompt，' +
      'API 与聊天站输出都由两者结合生成。</p>' +
      '<label style="margin:0"><input type="checkbox" id="s-merge"' + (s.assistant_merge_enabled ? ' checked' : '') + '> 启用协作</label>' +
      '<textarea id="s-merge-prompt" style="margin-top:10px;min-height:100px">' + esc(s.assistant_merge_prompt || '') + '</textarea>' +
      '</div>' +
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
  }

  // ---------------------------------------------------------------- 敏感词

  async function renderWords() {
    var data = await K.api('/admin/api/sensitive-words');
    var rows = data.items.map(function (w) {
      return '<tr><td>' + esc(w.word) + '</td><td>' + esc(w.category) + '</td><td>' +
        (w.enabled ? '<span class="tag ok">启用</span>' : '<span class="tag">停用</span>') + '</td>' +
        '<td><button class="sm danger" data-action="del-word" data-id="' + w.id + '">删除</button></td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="grid2">' +
      '<div class="block"><h3>批量导入</h3>' +
      '<textarea id="w-bulk" placeholder="一行一个，或用逗号分隔"></textarea>' +
      '<div class="row" style="margin-top:10px"><label style="margin:0"><input type="checkbox" id="w-replace"> 清空后导入</label>' +
      '<button class="primary" data-action="bulk-words">导入</button></div></div>' +
      '<div class="block"><h3>新增</h3>' +
      '<input id="w-word" placeholder="词"><input id="w-cat" placeholder="分类（可选）" style="margin-top:8px">' +
      '<div class="row" style="margin-top:10px"><button class="primary" data-action="add-word">添加</button></div></div>' +
      '</div>' +
      '<div class="block" style="margin-top:14px"><h3>词库（' + data.total + '）</h3>' +
      '<table><thead><tr><th>词</th><th>分类</th><th>状态</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 供应商

  async function renderProviders() {
    var data = await K.api('/admin/api/providers');
    var rows = data.items.map(function (p) {
      return '<tr><td>' + esc(p.provider_name) + '</td><td class="dim">' + esc(p.base_url) + '</td><td>' +
        esc(p.api_key_masked || '') + '</td><td>' + (p.enabled ? '<span class="tag ok">启用</span>' : '<span class="tag">停用</span>') + '</td>' +
        '<td><button class="sm ghost" data-action="test-provider" data-id="' + p.id + '">测试</button> ' +
        '<button class="sm danger" data-action="del-provider" data-id="' + p.id + '">删除</button></td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="block"><h3>新增供应商</h3>' +
      '<div class="row"><input class="grow" id="p-name" placeholder="名称，如 deepseek">' +
      '<input class="grow" id="p-url" placeholder="https://api.deepseek.com/v1"></div>' +
      '<div class="row" style="margin-top:8px"><input class="grow" id="p-key" placeholder="API Key（加密存储）" type="password">' +
      '<button class="primary" data-action="add-provider">添加</button></div>' +
      '<p class="msg" id="p-msg"></p></div>' +
      '<div class="block" style="margin-top:14px"><h3>供应商（' + data.items.length + '）</h3>' +
      '<table><thead><tr><th>名称</th><th>地址</th><th>Key</th><th>状态</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">还没有供应商</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 模型

  async function renderModels() {
    var data = await K.api('/admin/api/models');
    var providers = await K.api('/admin/api/providers');
    var pOptions = providers.items.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.provider_name) + '</option>';
    }).join('');
    var rows = data.items.map(function (m) {
      return '<tr><td>' + esc(m.name) + '<div class="dim">' + esc(m.display_name) + '</div></td>' +
        '<td>' + esc(m.model_identifier || '-') + '</td>' +
        '<td>' + esc(m.temperature) + ' / ' + esc(m.max_tokens) + '</td>' +
        '<td>' + (m.status === 'published' ? '<span class="tag ok">已发布</span>' : '<span class="tag warn">' + esc(m.status) + '</span>') +
        '<div class="dim">B ' + (m.visible_b ? '✓' : '×') + ' · C ' + (m.visible_c ? '✓' : '×') + ' · v' + m.current_version + '</div></td>' +
        '<td><button class="sm ghost" data-action="publish-model" data-id="' + m.id + '">发布</button> ' +
        '<button class="sm ghost" data-action="versions-model" data-id="' + m.id + '">版本</button> ' +
        '<button class="sm danger" data-action="disable-model" data-id="' + m.id + '">下线</button></td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="block"><h3>新建模型</h3>' +
      '<div class="row"><input class="grow" id="m-name" placeholder="kagae-0145">' +
      '<input class="grow" id="m-display" placeholder="显示名，如 花芽江"></div>' +
      '<div class="row" style="margin-top:8px"><select id="m-provider" class="grow"><option value="">（无供应商）</option>' + pOptions + '</select>' +
      '<input class="grow" id="m-identifier" placeholder="上游模型名，如 deepseek-chat" style="flex:1 1 220px"></div>' +
      '<div class="row" style="margin-top:8px"><input id="m-temp" type="number" step="0.1" value="0.7" style="width:100px">' +
      '<input id="m-max" type="number" value="512" style="width:120px">' +
      '<button class="primary" data-action="add-model">创建</button></div>' +
      '<p class="msg" id="m-msg"></p></div>' +
      '<div class="block" style="margin-top:14px"><h3>模型（' + data.items.length + '）</h3>' +
      '<table><thead><tr><th>名称</th><th>上游</th><th>参数</th><th>状态</th><th></th></tr></thead><tbody>' +
      rows + '</tbody></table><div id="versions"></div></div>';
  }

  async function showVersions(modelId) {
    var data = await K.api('/admin/api/models/' + modelId + '/versions');
    var rows = data.items.map(function (v) {
      return '<tr><td>v' + v.version + '</td><td>' + esc(v.change_source) + '</td><td>' + esc(v.change_summary || '') +
        '</td><td class="dim">' + esc(v.created_at) + '</td>' +
        '<td><button class="sm danger" data-action="rollback-model" data-id="' + modelId + '" data-version="' + v.version + '">回滚</button></td></tr>';
    }).join('');
    document.getElementById('versions').innerHTML =
      '<h3 style="margin-top:16px">版本历史</h3><table><thead><tr><th>版本</th><th>来源</th><th>说明</th><th>时间</th><th></th></tr></thead><tbody>' +
      rows + '</tbody></table>';
  }

  // ---------------------------------------------------------------- 知识库

  async function renderKnowledge() {
    var data = await K.api('/admin/api/knowledge/docs');
    var rows = data.items.map(function (d) {
      return '<tr><td>' + esc(d.filename) + '</td><td>' + d.char_count + '</td><td>' + esc(d.status) + '</td>' +
        '<td class="dim">' + esc(d.created_at) + '</td>' +
        '<td><button class="sm ghost" data-action="learn-doc" data-id="' + d.id + '">开始学习</button> ' +
        '<button class="sm danger" data-action="del-doc" data-id="' + d.id + '">删除</button></td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="block"><h3>上传 TXT</h3>' +
      '<input type="file" id="d-file" accept=".txt,text/plain">' +
      '<div class="row" style="margin-top:10px"><button class="primary" data-action="upload-doc">上传</button>' +
      '<span class="dim">或直接粘贴：</span></div>' +
      '<textarea id="d-content" placeholder="粘贴文本内容…" style="margin-top:10px"></textarea>' +
      '<button class="ghost" data-action="paste-doc">以文本创建</button>' +
      '<p class="msg" id="k-msg"></p></div>' +
      '<div class="block" style="margin-top:14px"><h3>文档（' + data.items.length + '）</h3>' +
      '<table><thead><tr><th>文件</th><th>字数</th><th>状态</th><th>时间</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">还没有文档</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 辅助 AI

  async function renderAssistant() {
    var cfg = await K.api('/admin/api/assistant/config');
    var actions = await K.api('/admin/api/assistant/actions');
    var c = cfg.config;
    var rows = actions.items.map(function (a) {
      return '<tr><td>' + a.id + '</td><td>' + esc(a.action_type) + '</td><td>' + esc(a.target_type) + '</td>' +
        '<td>' + (a.applied ? '已应用' : '未应用') + '</td><td class="dim">' + esc(a.created_at) + '</td></tr>';
    }).join('');
    view.innerHTML =
      '<div class="grid2">' +
      '<div class="block"><h3>开关</h3>' +
      '<p>总开关：' + (c.enabled ? '<span class="tag ok">启用</span>' : '<span class="tag bad">停用</span>') +
      ' 自动学习：' + (c.auto_learn_enabled ? '<span class="tag ok">开</span>' : '<span class="tag">关</span>') +
      ' 自动应用：' + (c.auto_apply ? '<span class="tag ok">开</span>' : '<span class="tag">关</span>') + '</p>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="sm" data-action="toggle-assistant">' + (c.enabled ? '停用' : '启用') + '</button>' +
      '<button class="sm" data-action="toggle-autolearn">' + (c.auto_learn_enabled ? '关闭自动学习' : '开启自动学习') + '</button></div></div>' +
      '<div class="block"><h3>允许的动作</h3><p class="dim">' + esc(c.allowed_actions.join(' / ') || '（空）') + '</p>' +
      '<p class="dim">停用后 worker 不再执行任何辅助 AI 动作</p></div>' +
      '</div>' +
      '<div class="block" style="margin-top:14px"><h3>最近操作</h3>' +
      '<table><thead><tr><th>ID</th><th>类型</th><th>对象</th><th>状态</th><th>时间</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">暂无操作记录</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 审计

  async function renderAudit() {
    var data = await K.api('/admin/api/audit');
    var rows = data.items.map(function (a) {
      return '<tr><td>' + a.id + '</td><td>' + esc(a.actor_type || '') + '</td><td>' + esc(a.action) + '</td>' +
        '<td class="dim">' + esc(a.ip || '') + '</td><td class="dim">' + esc(a.created_at) + '</td></tr>';
    }).join('');
    view.innerHTML = '<div class="block"><table><thead><tr><th>ID</th><th>角色</th><th>动作</th><th>IP</th><th>时间</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="dim">暂无记录</td></tr>') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 对话调试

  var playState = { log: [] };

  async function renderPlayground() {
    var models = await K.api('/admin/api/models');
    var options = models.items.map(function (m) {
      return '<option value="' + m.id + '" data-system="' + esc(m.system_prompt || '') +
        '" data-temp="' + m.temperature + '" data-top="' + m.top_p + '" data-max="' + m.max_tokens + '">' +
        esc(m.name) + (m.display_name && m.display_name !== m.name ? ' · ' + esc(m.display_name) : '') + '</option>';
    }).join('');
    view.innerHTML =
      '<div class="grid2">' +
      '<div class="block"><h3>模型与参数</h3>' +
      '<select id="pg-model">' + (options || '<option value="">没有模型</option>') + '</select>' +
      '<div class="row" style="margin-top:10px">' +
      '<label style="margin:0">temperature <input id="pg-temp" type="number" step="0.1" style="width:90px"></label>' +
      '<label style="margin:0">top_p <input id="pg-top" type="number" step="0.05" style="width:90px"></label>' +
      '<label style="margin:0">max_tokens <input id="pg-max" type="number" style="width:100px"></label></div>' +
      '<label style="margin-top:12px">system prompt</label>' +
      '<textarea id="pg-system" style="min-height:90px"></textarea></div>' +
      '<div class="block"><h3>Token 概率偏置</h3>' +
      '<p class="dim">token id → 偏置（-100 到 100）。负数降低、正数提高该 token 的概率。' +
      '偏置会保存进模型版本，也用于本次对话。</p>' +
      '<div id="pg-bias"></div>' +
      '<div class="row" style="margin-top:10px"><input id="pg-token" placeholder="token id" style="width:130px">' +
      '<input id="pg-value" type="number" placeholder="偏置" style="width:100px">' +
      '<button class="sm" data-action="pg-add-bias">添加</button>' +
      '<button class="sm ghost" data-action="pg-save-bias">保存到模型</button></div></div>' +
      '</div>' +
      '<div class="block" style="margin-top:14px"><h3>对话</h3>' +
      '<div class="pre" id="pg-log" style="min-height:120px;max-height:320px"></div>' +
      '<div class="row" style="margin-top:10px"><input class="grow" id="pg-input" placeholder="输入消息，回车发送">' +
      '<button class="primary" data-action="pg-send">发送</button>' +
      '<button class="ghost sm" data-action="pg-clear">清空</button></div></div>';

    var sel = document.getElementById('pg-model');
    var syncParams = function () {
      var opt = sel.options[sel.selectedIndex];
      if (!opt) return;
      document.getElementById('pg-system').value = opt.dataset.system || '';
      document.getElementById('pg-temp').value = opt.dataset.temp || '0.7';
      document.getElementById('pg-top').value = opt.dataset.top || '1';
      document.getElementById('pg-max').value = opt.dataset.max || '512';
    };
    sel.onchange = syncParams;
    syncParams();
    renderBias();
    renderLog();
  }

  var biasState = {};

  function renderBias() {
    var box = document.getElementById('pg-bias');
    if (!box) return;
    var keys = Object.keys(biasState);
    box.innerHTML = keys.length ? keys.map(function (k) {
      return '<div class="row" style="margin-top:6px"><span class="mono">' + esc(k) + '</span>' +
        '<span class="dim">→ ' + biasState[k] + '</span>' +
        '<button class="sm ghost" data-action="pg-del-bias" data-token="' + esc(k) + '">删除</button></div>';
    }).join('') : '<p class="dim">还没有偏置</p>';
  }

  function renderLog() {
    var box = document.getElementById('pg-log');
    if (!box) return;
    box.textContent = playState.log.map(function (m) {
      return (m.role === 'user' ? '你：' : '模型：') + m.content;
    }).join('\n\n') || '（还没有消息）';
    box.scrollTop = box.scrollHeight;
  }

  async function pgSend() {
    var input = document.getElementById('pg-input');
    var text = input.value.trim();
    if (!text) return;
    var sel = document.getElementById('pg-model');
    playState.log.push({ role: 'user', content: text });
    renderLog();
    input.value = '';
    var msg = { role: 'assistant', content: '思考中…' };
    playState.log.push(msg);
    renderLog();
    try {
      var data = await K.api('/admin/api/playground/chat', { method: 'POST', body: {
        model_id: Number(sel.value) || null,
        messages: playState.log.filter(function (m) { return m.content !== '思考中…'; }),
        system_prompt: document.getElementById('pg-system').value,
        temperature: Number(document.getElementById('pg-temp').value),
        top_p: Number(document.getElementById('pg-top').value),
        max_tokens: Number(document.getElementById('pg-max').value),
        logit_bias: biasState,
      }});
      msg.content = data.reply || '（空）';
    } catch (err) {
      msg.content = '[失败] ' + err.message;
    }
    renderLog();
  }
  // ---------------------------------------------------------------- 路由

  var renderers = {
    overview: renderOverview, settings: renderSettings, words: renderWords,
    providers: renderProviders, models: renderModels, playground: renderPlayground, knowledge: renderKnowledge,
    assistant: renderAssistant, audit: renderAudit,
  };

  async function go(tab) {
    document.querySelectorAll('#nav button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    setTitle(tab);
    view.innerHTML = '<p class="dim">读取中…</p>';
    try { await renderers[tab](); }
    catch (err) { view.innerHTML = '<p class="msg err">' + esc(err.message) + '</p>'; }
  }

  // ---------------------------------------------------------------- 事件

  document.getElementById('nav').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-tab]');
    if (b) go(b.dataset.tab);
  });

  document.getElementById('logout').addEventListener('click', async function () {
    try { await K.api('/admin/api/logout', { method: 'POST' }); } catch (e) {}
    location.href = '/admin/login';
  });

  view.addEventListener('click', async function (ev) {
    var btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    var action = btn.dataset.action;
    var id = btn.dataset.id;
    try {
      if (action === 'save-settings') {
        await K.api('/admin/api/settings', { method: 'PUT', body: {
          system_prompt: document.getElementById('s-system_prompt').value,
          defense_response: document.getElementById('s-defense_response').value,
          local_first_enabled: document.getElementById('s-local').checked,
          max_context_messages: Number(document.getElementById('s-ctx').value),
          external_timeout_seconds: Number(document.getElementById('s-timeout').value),
          assistant_merge_enabled: document.getElementById('s-merge').checked,
          assistant_merge_prompt: document.getElementById('s-merge-prompt').value,
        }});
        K.toast('设置已保存', true);
      } else if (action === 'bulk-words') {
        await K.api('/admin/api/sensitive-words/bulk', { method: 'POST', body: {
          words: document.getElementById('w-bulk').value,
          replace: document.getElementById('w-replace').checked,
        }});
        K.toast('已导入', true); go('words');
      } else if (action === 'add-word') {
        await K.api('/admin/api/sensitive-words', { method: 'POST', body: {
          word: document.getElementById('w-word').value,
          category: document.getElementById('w-cat').value,
        }});
        K.toast('已添加', true); go('words');
      } else if (action === 'del-word') {
        await K.api('/admin/api/sensitive-words/' + id, { method: 'DELETE' });
        K.toast('已删除', true); go('words');
      } else if (action === 'add-provider') {
        await K.api('/admin/api/providers', { method: 'POST', body: {
          provider_name: document.getElementById('p-name').value,
          base_url: document.getElementById('p-url').value,
          api_key: document.getElementById('p-key').value,
        }});
        K.toast('已添加供应商', true); go('providers');
      } else if (action === 'del-provider') {
        await K.api('/admin/api/providers/' + id, { method: 'DELETE' });
        K.toast('已删除', true); go('providers');
      } else if (action === 'test-provider') {
        var r = await K.api('/admin/api/providers/' + id + '/test', { method: 'POST' });
        K.toast(r.ok ? '连通正常（HTTP ' + r.status + '）' : ('失败：' + (r.error || r.status)), !!r.ok);
      } else if (action === 'add-model') {
        await K.api('/admin/api/models', { method: 'POST', body: {
          name: document.getElementById('m-name').value,
          display_name: document.getElementById('m-display').value,
          provider_config_id: document.getElementById('m-provider').value || null,
          model_identifier: document.getElementById('m-identifier').value,
          temperature: Number(document.getElementById('m-temp').value),
          max_tokens: Number(document.getElementById('m-max').value),
        }});
        K.toast('模型已创建', true); go('models');
      } else if (action === 'publish-model') {
        await K.api('/admin/api/models/' + id + '/publish', { method: 'POST', body: { visible_b: true, visible_c: true } });
        K.toast('已发布到 B/C', true); go('models');
      } else if (action === 'disable-model') {
        await K.api('/admin/api/models/' + id + '/disable', { method: 'POST' });
        K.toast('已下线', true); go('models');
      } else if (action === 'versions-model') {
        showVersions(id);
      } else if (action === 'rollback-model') {
        await K.api('/admin/api/models/' + id + '/rollback', { method: 'POST', body: { version: Number(btn.dataset.version) } });
        K.toast('已回滚', true); go('models');
      } else if (action === 'pg-add-bias') {
        var tk = document.getElementById('pg-token').value.trim();
        var val = parseInt(document.getElementById('pg-value').value, 10);
        if (!/^-?\d+$/.test(tk) || isNaN(val) || val < -100 || val > 100) { K.toast('token id 或偏置不合法', false); return; }
        biasState[tk] = val;
        document.getElementById('pg-token').value = '';
        document.getElementById('pg-value').value = '';
        renderBias();
      } else if (action === 'pg-del-bias') {
        delete biasState[btn.dataset.token];
        renderBias();
      } else if (action === 'pg-save-bias') {
        var modelId = Number(document.getElementById('pg-model').value);
        if (!modelId) { K.toast('先选模型', false); return; }
        var saved = await K.api('/admin/api/models/' + modelId + '/logit-bias', { method: 'POST', body: { logit_bias: biasState } });
        K.toast('已保存到模型 v' + saved.version, true);
      } else if (action === 'pg-send') {
        await pgSend();
      } else if (action === 'pg-clear') {
        playState.log = [];
        renderLog();
      } else if (action === 'upload-doc') {
        var file = document.getElementById('d-file').files[0];
        if (!file) return K.toast('先选文件', false);
        var form = new FormData();
        form.append('file', file);
        var res = await fetch('/admin/api/knowledge/docs', { method: 'POST', body: form, credentials: 'same-origin' });
        var data = await res.json();
        if (!res.ok || data.ok === false) throw new Error(data.error || '上传失败');
        K.toast('已上传', true); go('knowledge');
      } else if (action === 'paste-doc') {
        await K.api('/admin/api/knowledge/docs', { method: 'POST', body: {
          filename: 'pasted.txt', content: document.getElementById('d-content').value,
        }});
        K.toast('已创建', true); go('knowledge');
      } else if (action === 'learn-doc') {
        var job = await K.api('/admin/api/knowledge/docs/' + id + '/learn', { method: 'POST', body: {} });
        K.toast('学习任务 #' + job.job_id + ' 已排队（' + job.total_chunks + ' 块）', true);
      } else if (action === 'del-doc') {
        await K.api('/admin/api/knowledge/docs/' + id, { method: 'DELETE' });
        K.toast('已删除', true); go('knowledge');
      } else if (action === 'toggle-assistant') {
        var cfg = await K.api('/admin/api/assistant/config');
        var next = !cfg.config.enabled;
        await K.api('/admin/api/assistant/' + (next ? 'enable' : 'disable'), { method: 'POST' });
        K.toast(next ? '辅助 AI 已启用' : '辅助 AI 已停用', true);
        go(document.querySelector('#nav button.active').dataset.tab);
      } else if (action === 'toggle-autolearn') {
        var cfg2 = await K.api('/admin/api/assistant/config');
        var next2 = !cfg2.config.auto_learn_enabled;
        await K.api('/admin/api/assistant/auto-learn/' + (next2 ? 'enable' : 'disable'), { method: 'POST' });
        K.toast(next2 ? '自动学习已开' : '自动学习已关', true);
        go('assistant');
      }
    } catch (err) {
      K.toast(err.message, false);
    }
  });

  // 初始化
  K.api('/admin/api/me').then(function (me) {
    document.getElementById('who').textContent = '@' + me.username;
    go('overview');
  }).catch(function () { location.href = '/admin/login'; });
})();
