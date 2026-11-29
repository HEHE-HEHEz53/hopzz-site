$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\admin\static\admin.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$playground = @'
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

'@

$anchor = "  // ---------------------------------------------------------------- 路由"
if ($c.Contains($anchor)) {
  $c = $c.Replace($anchor, $playground + $anchor)
} else {
  throw "找不到路由锚点"
}

$c = $c.Replace("models: renderModels, knowledge: renderKnowledge,", "models: renderModels, playground: renderPlayground, knowledge: renderKnowledge,")

$handler = @'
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
      }

'@
$c = $c.Replace("      } else if (action === 'upload-doc') {", $handler + "      } else if (action === 'upload-doc') {")

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
'admin.js 已加入对话调试'
