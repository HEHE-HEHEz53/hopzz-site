/* studio AI 助手（浮层弹窗 v2）
 *
 * 形态：右下角小球 → 居中偏右的毛玻璃浮窗（不占布局、不挤压主内容），
 *      标题栏可拖动，右上角「最小化 / 关闭」收回小球。
 *
 * 对外只暴露 window.StudioAI = { mount, open, close, openSettings, isOpen }。
 * 所有用户/模型文本一律 textContent，不使用 innerHTML。
 */
(function () {
  'use strict';

  if (window.StudioAI) {
    return;
  }

  var AI_API = '/api/ai';
  var PROJECT_API = '/api/projects';
  var MARKMAP_CDN = 'https://cdn.jsdelivr.net/npm/markmap-autoloader@0.18';
  var NEW_SESSION_TITLE = '新会话';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  // ------------------------------------------------------------ 小图标（DOM 构建，无 innerHTML）

  var ICON_PATHS = {
    plus: ['M12 5v14', 'M5 12h14'],
    map: ['M6 6a2.5 2.5 0 1 0 0 .01', 'M18 6a2.5 2.5 0 1 0 0 .01', 'M12 18a2.5 2.5 0 1 0 0 .01', 'M8.2 7.2 11 15.5', 'M15.8 7.2 13 15.5', 'M8.5 6h7'],
    gear: ['M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.9 2 2 0 1 1-2.8 2.8 1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2 2 2 0 1 1-2.8-2.8A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.3-2.9 2 2 0 1 1 2.8-2.8A1.7 1.7 0 0 0 10 3a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.3 2 2 0 1 1 2.8 2.8A1.7 1.7 0 0 0 21 10a2 2 0 1 1 0 4 1.7 1.7 0 0 0-1.6 1Z'],
    minus: ['M5 12h14'],
    close: ['M6 6l12 12', 'M18 6 6 18'],
    refresh: ['M20 12a8 8 0 1 1-2.3-5.6', 'M20 4v5h-5']
  };

  function svgIcon(name, cls) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    if (cls) svg.setAttribute('class', cls);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var paths = ICON_PATHS[name] || [];
    for (var i = 0; i < paths.length; i += 1) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', paths[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  // ------------------------------------------------------------ 样式（跟随 app.css 设计变量）

  var CSS = [
    '.sai-root{position:fixed;right:0;bottom:0;width:0;height:0;z-index:90;',
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB",',
    '"Microsoft YaHei","Noto Sans SC",sans-serif;color:var(--text,#232b33);}',
    '.sai-root *{box-sizing:border-box;}',
    '.sai-root .sai-svg{width:16px;height:16px;display:block;flex:0 0 auto;}',

    '.sai-ball{position:fixed;right:22px;bottom:22px;z-index:92;width:48px;height:48px;padding:0;',
    'border:1px solid var(--glass-line,rgba(255,255,255,.72));border-radius:50%;',
    'background:var(--glass,rgba(255,255,255,.55));color:var(--accent,#3f8b86);font-size:20px;',
    'display:flex;align-items:center;justify-content:center;cursor:pointer;',
    '-webkit-backdrop-filter:blur(16px) saturate(140%);backdrop-filter:blur(16px) saturate(140%);',
    'box-shadow:var(--shadow-pop,0 12px 30px rgba(51,65,78,.14));',
    'transition:transform .18s ease,box-shadow .18s ease,opacity .18s ease;}',
    '.sai-ball:hover{transform:translateY(-2px);box-shadow:var(--shadow-soft,0 18px 40px rgba(51,65,78,.14));}',
    '.sai-root.sai-open .sai-ball{opacity:0;pointer-events:none;transform:scale(.85);}',
    '.sai-root.sai-away .sai-ball{display:none;}',

    '.sai-win{position:fixed;right:28px;top:50%;transform:translateY(-50%) scale(.97);',
    'display:flex;flex-direction:column;width:min(520px,92vw);height:min(76vh,700px);',
    'min-height:360px;border:1px solid var(--glass-line,rgba(255,255,255,.72));border-radius:18px;',
    'background:var(--glass-strong,rgba(255,255,255,.78));color:var(--text,#232b33);',
    '-webkit-backdrop-filter:blur(var(--glass-blur,18px)) saturate(140%);',
    'backdrop-filter:blur(var(--glass-blur,18px)) saturate(140%);',
    'box-shadow:var(--shadow-soft,0 18px 40px rgba(51,65,78,.14));overflow:hidden;z-index:91;',
    'opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;}',
    '.sai-root.sai-open .sai-win{opacity:1;pointer-events:auto;transform:translateY(-50%) scale(1);}',

    '.sai-head{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    'padding:10px 12px 10px 16px;border-bottom:1px solid var(--line,rgba(35,43,51,.09));',
    'cursor:grab;user-select:none;flex-shrink:0;}',
    '.sai-head.sai-dragging{cursor:grabbing;}',
    '.sai-titles{min-width:0;display:flex;align-items:baseline;gap:9px;}',
    '.sai-title{font-size:14px;font-weight:600;letter-spacing:.01em;white-space:nowrap;}',
    '.sai-sub{font-size:11px;color:var(--text-faint,#939ca7);white-space:nowrap;overflow:hidden;',
    'text-overflow:ellipsis;max-width:220px;}',
    '.sai-head-acts{display:flex;align-items:center;gap:2px;flex-shrink:0;}',
    '.sai-win-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;',
    'width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:8px;',
    'background:transparent;color:var(--text-faint,#939ca7);cursor:pointer;',
    'transition:background-color .15s ease,color .15s ease,border-color .15s ease;}',
    '.sai-win-btn:hover{border-color:var(--line-strong,rgba(35,43,51,.17));',
    'background:var(--glass-soft,rgba(255,255,255,.42));color:var(--text,#232b33);}',
    '.sai-win-btn.sai-close:hover{color:var(--danger,#b2543f);border-color:rgba(178,84,63,.4);}',

    '.sai-chat{display:flex;flex-direction:column;flex:1;min-height:0;position:relative;}',
    '.sai-sec{border-bottom:1px solid var(--line,rgba(35,43,51,.09));padding:7px 12px;flex-shrink:0;}',
    '.sai-sec-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px;}',
    '.sai-sec-title{font-size:10.5px;color:var(--text-faint,#939ca7);letter-spacing:.1em;}',
    '.sai-link-btn{appearance:none;border:0;background:transparent;color:var(--accent,#3f8b86);',
    'font-size:11px;padding:2px 5px;cursor:pointer;border-radius:6px;}',
    '.sai-link-btn:hover{background:var(--accent-soft,rgba(63,139,134,.11));}',
    '.sai-sessions{max-height:96px;overflow-y:auto;margin-top:5px;display:flex;flex-direction:column;gap:2px;}',
    '.sai-sess{display:flex;align-items:center;gap:6px;padding:4px 7px;border-radius:7px;',
    'cursor:pointer;border:1px solid transparent;}',
    '.sai-sess:hover{background:var(--accent-softer,rgba(63,139,134,.06));}',
    '.sai-sess-on{background:var(--accent-soft,rgba(63,139,134,.11));border-color:var(--line-strong,rgba(35,43,51,.17));}',
    '.sai-sess-title{flex:1;min-width:0;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.sai-sess-acts{display:flex;gap:2px;opacity:0;transition:opacity .15s ease;flex-shrink:0;}',
    '.sai-sess:hover .sai-sess-acts,.sai-sess-on .sai-sess-acts{opacity:1;}',
    '.sai-mini{appearance:none;border:0;background:transparent;color:var(--text-faint,#939ca7);',
    'font-size:11px;padding:1px 4px;border-radius:5px;cursor:pointer;}',
    '.sai-mini:hover{color:var(--accent,#3f8b86);background:var(--accent-soft,rgba(63,139,134,.11));}',
    '.sai-mini-danger:hover{color:var(--danger,#b2543f);background:var(--danger-soft,rgba(178,84,63,.1));}',
    '.sai-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;}',
    '.sai-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 4px 2px 8px;border-radius:99px;',
    'border:1px solid var(--line,rgba(35,43,51,.09));background:var(--accent-softer,rgba(63,139,134,.06));',
    'font-size:11px;color:var(--text,#232b33);max-width:100%;}',
    '.sai-chip-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;}',
    '.sai-chip-x{appearance:none;border:0;background:transparent;color:var(--text-faint,#939ca7);',
    'cursor:pointer;font-size:13px;line-height:1;padding:0 3px;border-radius:50%;}',
    '.sai-chip-x:hover{color:var(--danger,#b2543f);}',
    '.sai-picker{margin-top:6px;max-height:150px;overflow-y:auto;border:1px solid var(--line,rgba(35,43,51,.09));',
    'border-radius:9px;background:var(--glass-soft,rgba(255,255,255,.42));padding:4px;}',
    '.sai-pick-row{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;',
    'font-size:12px;cursor:pointer;}',
    '.sai-pick-row:hover{background:var(--accent-softer,rgba(63,139,134,.06));}',
    '.sai-pick-row input{accent-color:var(--accent,#3f8b86);margin:0;}',
    '.sai-pick-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.sai-pick-type{font-size:10px;color:var(--text-faint,#939ca7);}',
    '.sai-picker-note{padding:8px;font-size:11px;line-height:1.6;color:var(--text-faint,#939ca7);}',
    '.sai-msgs{flex:1;min-height:0;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;}',
    '.sai-empty{margin:auto;max-width:260px;text-align:center;font-size:12px;line-height:1.9;',
    'color:var(--text-faint,#939ca7);white-space:pre-line;}',
    '.sai-msg{display:flex;flex-direction:column;gap:3px;max-width:100%;}',
    '.sai-user{align-items:flex-end;}',
    '.sai-bot{align-items:flex-start;}',
    '.sai-who{font-size:10px;color:var(--text-faint,#939ca7);padding:0 4px;}',
    '.sai-bubble{max-width:88%;padding:8px 11px;border-radius:12px;font-size:12.5px;line-height:1.7;',
    'white-space:pre-wrap;word-break:break-word;background:var(--glass-soft,rgba(255,255,255,.42));',
    'border:1px solid var(--line,rgba(35,43,51,.09));}',
    '.sai-user .sai-bubble{background:var(--accent-soft,rgba(63,139,134,.11));',
    'border-color:var(--line-strong,rgba(35,43,51,.17));border-bottom-right-radius:4px;}',
    '.sai-bot .sai-bubble{border-bottom-left-radius:4px;}',
    '.sai-pending .sai-bubble{color:var(--text-faint,#939ca7);font-style:italic;}',
    '.sai-note{font-size:11px;line-height:1.65;padding:6px 9px;border-radius:8px;',
    'border:1px dashed var(--line-strong,rgba(35,43,51,.17));color:var(--text-faint,#939ca7);white-space:pre-wrap;}',
    '.sai-note-err{color:var(--danger,#b2543f);border-color:rgba(178,84,63,.4);background:var(--danger-soft,rgba(178,84,63,.1));}',
    '.sai-compose{flex-shrink:0;border-top:1px solid var(--line,rgba(35,43,51,.09));padding:8px 12px 12px;',
    'background:var(--glass-soft,rgba(255,255,255,.42));}',
    '.sai-status{min-height:16px;font-size:11px;color:var(--text-faint,#939ca7);padding:0 2px 4px;white-space:pre-wrap;}',
    '.sai-status-err{color:var(--danger,#b2543f);}',
    '.sai-input{width:100%;resize:none;min-height:40px;max-height:120px;padding:9px 11px;border-radius:10px;',
    'border:1px solid var(--line-strong,rgba(35,43,51,.17));background:var(--paper,#f6f4ee);',
    'color:var(--text,#232b33);font-size:12.5px;line-height:1.6;font-family:inherit;outline:none;}',
    '.sai-input:focus{border-color:var(--accent,#3f8b86);box-shadow:0 0 0 3px var(--accent-softer,rgba(63,139,134,.06));}',
    '.sai-send-row{display:flex;justify-content:flex-end;gap:8px;margin-top:7px;}',
    '.sai-send{appearance:none;border:1px solid var(--accent,#3f8b86);border-radius:9px;padding:6px 18px;',
    'cursor:pointer;font-size:12.5px;font-weight:600;color:var(--accent-strong,#2f736f);',
    'background:var(--accent-soft,rgba(63,139,134,.11));}',
    '.sai-send:hover{background:var(--accent,#3f8b86);color:var(--paper,#f6f4ee);}',
    '.sai-send:disabled{opacity:.55;cursor:default;}',

    '.sai-page{position:absolute;inset:0;display:flex;flex-direction:column;',
    'background:var(--glass-strong,rgba(255,255,255,.78));z-index:2;}',
    '.sai-page-head{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    'padding:10px 14px;border-bottom:1px solid var(--line,rgba(35,43,51,.09));flex-shrink:0;}',
    '.sai-page-title{font-size:13px;font-weight:600;letter-spacing:.02em;}',
    '.sai-page-status{min-height:16px;font-size:11px;color:var(--text-faint,#939ca7);padding:6px 14px 0;white-space:pre-wrap;}',
    '.sai-map-body{flex:1;min-height:0;overflow:auto;padding:10px;}',
    '.sai-map-body .markmap{width:100%;height:100%;min-height:320px;}',
    '.sai-map-body .markmap svg{width:100%;height:100%;}',
    '.sai-markdown{margin:0;padding:12px;border:1px solid var(--line,rgba(35,43,51,.09));border-radius:10px;',
    'background:var(--accent-softer,rgba(63,139,134,.06));font-size:11.5px;line-height:1.7;',
    'color:var(--text,#232b33);white-space:pre-wrap;word-break:break-word;',
    'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}',
    '.sai-cfg-body{flex:1;min-height:0;overflow-y:scroll;padding:12px 14px 24px;scrollbar-width:thin;display:flex;flex-direction:column;gap:10px;}',
    '.sai-provider-list{display:flex;flex-direction:column;gap:6px;}',
    '.sai-provider{appearance:none;text-align:left;border:1px solid var(--line,rgba(35,43,51,.09));',
    'border-radius:10px;background:var(--glass-soft,rgba(255,255,255,.42));padding:8px 10px;',
    'cursor:pointer;color:var(--text,#232b33);font-family:inherit;}',
    '.sai-provider:hover{border-color:var(--accent,#3f8b86);}',
    '.sai-provider-on{border-color:var(--accent,#3f8b86);background:var(--accent-soft,rgba(63,139,134,.11));}',
    '.sai-provider-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;font-weight:600;}',
    '.sai-provider-sub{font-size:10px;color:var(--text-faint,#939ca7);margin-top:3px;word-break:break-all;}',
    '.sai-badge{font-size:9px;font-weight:400;padding:1px 6px;border-radius:99px;',
    'border:1px solid var(--line-strong,rgba(35,43,51,.17));}',
    '.sai-badge-ok{color:var(--ok,#3f8a63);border-color:rgba(63,138,99,.35);background:var(--ok-soft,rgba(63,138,99,.12));}',
    '.sai-badge-no{color:var(--text-faint,#939ca7);}',
    '.sai-badge-def{color:var(--accent-strong,#2f736f);border-color:var(--accent,#3f8b86);}',
    '.sai-form{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--line,rgba(35,43,51,.09));padding-top:10px;}',
    '.sai-label{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--text-faint,#939ca7);}',
    '.sai-field{border:1px solid var(--line-strong,rgba(35,43,51,.17));border-radius:8px;',
    'background:var(--paper,#f6f4ee);color:var(--text,#232b33);font-size:12px;padding:7px 9px;',
    'outline:none;font-family:inherit;}',
    '.sai-field:focus{border-color:var(--accent,#3f8b86);}',
    '.sai-check{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text-faint,#939ca7);cursor:pointer;}',
    '.sai-check input{accent-color:var(--accent,#3f8b86);margin:0;}',
    '.sai-primary{appearance:none;border:1px solid var(--accent,#3f8b86);border-radius:9px;padding:7px 12px;',
    'background:var(--accent-soft,rgba(63,139,134,.11));color:var(--accent-strong,#2f736f);',
    'font-size:12px;font-weight:600;cursor:pointer;}',
    '.sai-primary:hover{background:var(--accent,#3f8b86);color:var(--paper,#f6f4ee);}',
    '.sai-hint{font-size:10px;line-height:1.7;color:var(--text-faint,#939ca7);}',
    '.sai-hidden{display:none !important;}',

    '@media (max-width:640px){',
    '.sai-win{right:12px;left:12px;width:auto;top:auto;bottom:12px;transform:none;height:min(76vh,600px);}',
    '.sai-root.sai-open .sai-win{transform:none;}',
    '.sai-ball{right:16px;bottom:16px;}',
    '.sai-sess-acts{opacity:1;}',
    '}',
    '.sai-page{background:var(--panel-solid,#fdfcf9)!important;}',
    '.sai-page-head{background:var(--panel-solid,#fdfcf9);position:relative;z-index:3;box-shadow:0 1px 0 var(--line,rgba(35,43,51,.09));}',
    '.sai-win{background:var(--panel-solid,#fdfcf9);}',
    '.sai-head{background:var(--panel-solid,#fdfcf9);border-radius:inherit;}',
    '.sai-select{appearance:none;border:1px solid var(--line-strong,rgba(35,43,51,.17));border-radius:8px;',
    'background:var(--panel-solid,#fdfcf9);color:var(--text,#232b33);font-size:12px;padding:7px 26px 7px 9px;',
    'outline:none;font-family:inherit;cursor:pointer;width:100%;',
    'background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);',
    'background-position:calc(100% - 14px) 52%,calc(100% - 9px) 52%;background-size:5px 5px,5px 5px;background-repeat:no-repeat;}',
    '.sai-select:focus{border-color:var(--accent,#3f8b86);}',
    '.sai-preset-hint{font-size:10.5px;color:var(--text-faint,#939ca7);margin-top:-2px;}',
  ].join('');

  var state = {
    built: false,
    mounted: false,
    open: false,
    loaded: false,
    loading: false,
    sending: false,
    providers: [],
    activeId: '',
    sessions: [],
    sessionId: null,
    messages: [],
    projects: [],
    projectIds: [],
    page: 'chat',
    settingsProviderId: '',
    markmapText: '',
    markmapPromise: null,
    keyHintShown: false,
    drag: null
  };

  var refs = {};

  // 常用模型预设：按厂商分组，选中后自动填接口地址和模型名
  var MODEL_PRESETS = [
    { group: 'DeepSeek', base: 'https://api.deepseek.com/v1', items: [
      ['DeepSeek V3 对话', 'deepseek-chat'],
      ['DeepSeek 推理 R1', 'deepseek-reasoner'],
    ] },
    { group: 'Moonshot Kimi', base: 'https://api.moonshot.cn/v1', items: [
      ['Kimi K2', 'kimi-k2-0711-preview'],
      ['Moonshot 8K', 'moonshot-v1-8k'],
      ['Moonshot 32K', 'moonshot-v1-32k'],
      ['Moonshot 128K', 'moonshot-v1-128k'],
    ] },
    { group: '通义千问（阿里）', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', items: [
      ['Qwen Max', 'qwen-max'],
      ['Qwen Plus', 'qwen-plus'],
      ['Qwen Turbo', 'qwen-turbo'],
      ['Qwen 长文本', 'qwen-long'],
    ] },
    { group: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', items: [
      ['GLM-4 Plus', 'glm-4-plus'],
      ['GLM-4 Air', 'glm-4-air'],
      ['GLM-4 Flash（免费）', 'glm-4-flash'],
    ] },
    { group: '字节豆包（火山方舟）', base: 'https://ark.cn-beijing.volces.com/api/v3', items: [
      ['豆包 Pro 32K', 'doubao-pro-32k'],
      ['豆包 Lite', 'doubao-lite-32k'],
    ] },
    { group: 'OpenAI', base: 'https://api.openai.com/v1', items: [
      ['GPT-4o', 'gpt-4o'],
      ['GPT-4o mini', 'gpt-4o-mini'],
      ['GPT-4.1', 'gpt-4.1'],
      ['GPT-4.1 mini', 'gpt-4.1-mini'],
      ['o3-mini', 'o3-mini'],
      ['o1', 'o1'],
    ] },
    { group: 'OpenRouter（聚合，含 Claude/Gemini/Grok）', base: 'https://openrouter.ai/api/v1', items: [
      ['Claude 3.7 Sonnet', 'anthropic/claude-3.7-sonnet'],
      ['Claude 3.5 Sonnet', 'anthropic/claude-3.5-sonnet'],
      ['Claude 3.5 Haiku', 'anthropic/claude-3.5-haiku'],
      ['Gemini 2.0 Flash', 'google/gemini-2.0-flash-001'],
      ['Gemini 2.5 Pro', 'google/gemini-2.5-pro-preview'],
      ['Grok 2', 'x-ai/grok-2-1212'],
      ['Llama 3.3 70B', 'meta-llama/llama-3.3-70b-instruct'],
      ['GPT-4o（走 OpenRouter）', 'openai/gpt-4o'],
    ] },
    { group: 'xAI Grok', base: 'https://api.x.ai/v1', items: [
      ['G', 'r'],
      ['g', 'r'],
    ] },
    { group: 'Mistral', base: 'https://api.mistral.ai/v1', items: [
      ['Mistral Large', 'mistral-large-latest'],
      ['Mistral Small', 'mistral-small-latest'],
    ] },
    { group: 'Groq（速度快）', base: 'https://api.groq.com/openai/v1', items: [
      ['Llama 3.3 70B', 'llama-3.3-70b-versatile'],
      ['Llama 3.1 8B', 'llama-3.1-8b-instant'],
      ['Mixtral 8x7B', 'mixtral-8x7b-32768'],
    ] },
    { group: '硅基流动 SiliconFlow', base: 'https://api.siliconflow.cn/v1', items: [
      ['Qwen 2.5 72B', 'Qwen/Qwen2.5-72B-Instruct'],
      ['DeepSeek V3', 'deepseek-ai/DeepSeek-V3'],
      ['GLM-4 9B', 'THUDM/glm-4-9b-chat'],
    ] },
    { group: '本地 / 自建', base: 'http://127.0.0.1:11434/v1', items: [
      ['Ollama Llama3', 'llama3'],
      ['Ollama Qwen2.5', 'qwen2.5'],
      ['LM Studio（默认）', 'local-model'],
    ] },
  ];


  // ------------------------------------------------------------ DOM 工具

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) {
      node.className = cls;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function button(cls, text, title) {
    var node = make('button', cls, text);
    node.type = 'button';
    if (title) {
      node.title = title;
    }
    return node;
  }

  function iconButton(iconName, title, cls) {
    var node = make('button', 'sai-win-btn' + (cls ? ' ' + cls : ''));
    node.type = 'button';
    node.title = title;
    node.setAttribute('aria-label', title);
    node.appendChild(svgIcon(iconName));
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function show(node, visible) {
    if (!node) {
      return;
    }
    if (visible) {
      node.classList.remove('sai-hidden');
    } else {
      node.classList.add('sai-hidden');
    }
  }

  function findProvider(id) {
    for (var i = 0; i < state.providers.length; i += 1) {
      if (state.providers[i].id === id) {
        return state.providers[i];
      }
    }
    return null;
  }

  function findProject(id) {
    for (var i = 0; i < state.projects.length; i += 1) {
      if (state.projects[i].id === id) {
        return state.projects[i];
      }
    }
    return null;
  }

  function activeProvider() {
    var item = findProvider(state.activeId);
    if (item) {
      return item;
    }
    for (var i = 0; i < state.providers.length; i += 1) {
      if (state.providers[i].isDefault) {
        return state.providers[i];
      }
    }
    return state.providers.length ? state.providers[0] : null;
  }

  function setStatus(text, isError) {
    if (!refs.status) {
      return;
    }
    refs.status.textContent = text || '';
    if (isError) {
      refs.status.classList.add('sai-status-err');
    } else {
      refs.status.classList.remove('sai-status-err');
    }
  }

  function setCfgStatus(text, isError) {
    if (!refs.cfgStatus) {
      return;
    }
    refs.cfgStatus.textContent = text || '';
    if (isError) {
      refs.cfgStatus.classList.add('sai-status-err');
    } else {
      refs.cfgStatus.classList.remove('sai-status-err');
    }
  }

  function setMapStatus(text, isError) {
    if (!refs.mapStatus) {
      return;
    }
    refs.mapStatus.textContent = text || '';
    if (isError) {
      refs.mapStatus.classList.add('sai-status-err');
    } else {
      refs.mapStatus.classList.remove('sai-status-err');
    }
  }

  function friendlyError(err) {
    if (err && err.message) {
      return String(err.message);
    }
    return '请求失败，请稍后再试';
  }

  function handleError(err) {
    if (err && err.unauthorized) {
      setStatus('登录已过期，请刷新页面重新登录', true);
      return;
    }
    setStatus(friendlyError(err), true);
  }

  function scrollBottom() {
    if (refs.msgs) {
      refs.msgs.scrollTop = refs.msgs.scrollHeight;
    }
  }

  // ------------------------------------------------------------ 请求

  function request(path, options) {
    var opts = options || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: {}
    };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(AI_API + path, init).then(function (resp) {
      return resp.json().catch(function () {
        return {};
      }).then(function (data) {
        if (resp.status === 401) {
          var authErr = new Error('登录已过期，请刷新页面重新登录');
          authErr.unauthorized = true;
          throw authErr;
        }
        if (!resp.ok || (data && data.ok === false)) {
          var message = data && (data.error || data.detail);
          throw new Error(message ? String(message) : '请求失败（HTTP ' + resp.status + '）');
        }
        return data || {};
      });
    }, function () {
      throw new Error('网络连不上服务器，请检查网络后重试');
    });
  }

  function fetchProjects() {
    return fetch(PROJECT_API, { credentials: 'same-origin' }).then(function (resp) {
      if (resp.status === 401) {
        var authErr = new Error('登录已过期，请刷新页面重新登录');
        authErr.unauthorized = true;
        throw authErr;
      }
      return resp.json().catch(function () {
        return {};
      }).then(function (data) {
        if (!resp.ok) {
          throw new Error('项目列表加载失败（HTTP ' + resp.status + '）');
        }
        return data || {};
      });
    });
  }

  function normalizeProjects(data) {
    var list = [];
    if (Array.isArray(data)) {
      list = data;
    } else if (data && Array.isArray(data.projects)) {
      list = data.projects;
    } else if (data && Array.isArray(data.items)) {
      list = data.items;
    }
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      var item = list[i];
      if (!item || typeof item !== 'object') {
        continue;
      }
      var id = item.id || item.projectId || item.slug;
      if (!id) {
        continue;
      }
      out.push({
        id: String(id),
        name: String(item.name || item.title || id),
        type: String(item.type || item.kind || '')
      });
    }
    return out;
  }

  // ------------------------------------------------------------ 数据加载

  function refreshProviders() {
    return request('/providers').then(function (data) {
      state.providers = Array.isArray(data.providers) ? data.providers : [];
      state.activeId = String(data.activeId || '');
      updateHeader();
      if (state.page === 'settings') {
        renderSettings();
      }
      var hasKey = false;
      for (var i = 0; i < state.providers.length; i += 1) {
        if (state.providers[i].hasKey) {
          hasKey = true;
          break;
        }
      }
      if (!hasKey && !state.keyHintShown) {
        state.keyHintShown = true;
        appendNote('还没配置 AI Key：点右上角「设置」填一个（DeepSeek / OpenAI / Moonshot），聊天和思维导图才能用。');
      }
    });
  }

  function refreshSessions() {
    return request('/sessions').then(function (data) {
      state.sessions = Array.isArray(data.sessions) ? data.sessions : [];
      if (state.sessionId) {
        var stillThere = false;
        for (var i = 0; i < state.sessions.length; i += 1) {
          if (state.sessions[i].id === state.sessionId) {
            stillThere = true;
            break;
          }
        }
        if (!stillThere) {
          state.sessionId = null;
        }
      }
      renderSessions();
    });
  }

  function refreshProjects() {
    return fetchProjects().then(function (data) {
      state.projects = normalizeProjects(data);
      renderProjectChips();
      renderProjectPicker();
    }).catch(function (err) {
      if (err && err.unauthorized) {
        handleError(err);
      }
      if (refs.picker) {
        clear(refs.picker);
        refs.pickerNote = make('div', 'sai-picker-note', '项目列表加载失败，点「刷新」重试。');
        refs.picker.appendChild(refs.pickerNote);
      }
    });
  }

  function ensureLoaded() {
    if (state.loading) {
      return state.promise || Promise.resolve();
    }
    if (state.loaded) {
      return Promise.resolve();
    }
    state.loading = true;
    state.promise = Promise.all([
      refreshProviders(),
      refreshSessions(),
      refreshProjects()
    ]).then(function () {
      if (!state.sessionId && state.sessions.length) {
        return selectSession(state.sessions[0].id);
      }
      renderMessages();
      return null;
    }).catch(function (err) {
      handleError(err);
    }).then(function () {
      state.loading = false;
      state.loaded = true;
    });
    return state.promise;
  }

  // ------------------------------------------------------------ 渲染

  function updateHeader() {
    if (!refs.sub) {
      return;
    }
    var item = activeProvider();
    if (!item) {
      refs.sub.textContent = '未配置服务商';
      return;
    }
    refs.sub.textContent = item.label + ' · ' + (item.model || '未设置模型');
  }

  function renderSessions() {
    if (!refs.sessions) {
      return;
    }
    clear(refs.sessions);
    if (!state.sessions.length) {
      refs.sessions.appendChild(make('div', 'sai-picker-note', '还没有会话，点右上角「＋」。'));
      return;
    }
    for (var i = 0; i < state.sessions.length; i += 1) {
      (function (session) {
        var row = make('div', 'sai-sess');
        if (session.id === state.sessionId) {
          row.classList.add('sai-sess-on');
        }
        var title = make('span', 'sai-sess-title', session.title || NEW_SESSION_TITLE);
        title.title = session.title || NEW_SESSION_TITLE;
        var acts = make('div', 'sai-sess-acts');
        var renameBtn = button('sai-mini', '改', '重命名会话');
        var deleteBtn = button('sai-mini sai-mini-danger', '删', '删除会话');
        renameBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          renameSession(session);
        });
        deleteBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          deleteSession(session);
        });
        acts.appendChild(renameBtn);
        acts.appendChild(deleteBtn);
        row.appendChild(title);
        row.appendChild(acts);
        row.addEventListener('click', function () {
          if (session.id !== state.sessionId) {
            selectSession(session.id);
          }
        });
        refs.sessions.appendChild(row);
      }(state.sessions[i]));
    }
  }

  function addMessageNode(message) {
    var row = make('div', 'sai-msg ' + (message.role === 'user' ? 'sai-user' : 'sai-bot'));
    row.appendChild(make('div', 'sai-who', message.role === 'user' ? '我' : 'AI'));
    var bubble = make('div', 'sai-bubble', message.content || '');
    row.appendChild(bubble);
    refs.msgs.appendChild(row);
    return row;
  }

  function renderMessages() {
    if (!refs.msgs) {
      return;
    }
    clear(refs.msgs);
    if (!state.messages.length) {
      refs.msgs.appendChild(make('div', 'sai-empty', '选个项目，聊点什么。\n（Enter 发送，Shift+Enter 换行）'));
      return;
    }
    for (var i = 0; i < state.messages.length; i += 1) {
      addMessageNode(state.messages[i]);
    }
    scrollBottom();
  }

  function appendMessage(message) {
    var placeholder = refs.msgs.querySelector('.sai-empty');
    if (placeholder) {
      placeholder.parentNode.removeChild(placeholder);
    }
    state.messages.push(message);
    addMessageNode(message);
    scrollBottom();
  }

  function appendNote(text, isError) {
    if (!refs.msgs) {
      return;
    }
    var placeholder = refs.msgs.querySelector('.sai-empty');
    if (placeholder) {
      placeholder.parentNode.removeChild(placeholder);
    }
    var note = make('div', 'sai-note' + (isError ? ' sai-note-err' : ''), text);
    refs.msgs.appendChild(note);
    scrollBottom();
  }

  function appendPending() {
    var row = make('div', 'sai-msg sai-bot sai-pending');
    row.appendChild(make('div', 'sai-who', 'AI'));
    row.appendChild(make('div', 'sai-bubble', '正在思考…'));
    refs.msgs.appendChild(row);
    scrollBottom();
    return row;
  }

  function renderProjectChips() {
    if (!refs.chips) {
      return;
    }
    clear(refs.chips);
    if (!state.projectIds.length) {
      refs.chips.appendChild(make('span', 'sai-hint', '未附加项目（AI 只能读你选中的项目）'));
      return;
    }
    for (var i = 0; i < state.projectIds.length; i += 1) {
      (function (pid) {
        var project = findProject(pid);
        var chip = make('span', 'sai-chip');
        var name = make('span', 'sai-chip-name', project ? project.name : pid);
        var removeBtn = button('sai-chip-x', '×', '移除这个项目');
        removeBtn.setAttribute('aria-label', '移除项目 ' + (project ? project.name : pid));
        removeBtn.addEventListener('click', function () {
          toggleProject(pid, false);
        });
        chip.appendChild(name);
        chip.appendChild(removeBtn);
        refs.chips.appendChild(chip);
      }(state.projectIds[i]));
    }
  }

  function renderProjectPicker() {
    if (!refs.picker) {
      return;
    }
    clear(refs.picker);
    refs.pickerNote = null;
    if (!state.projects.length) {
      refs.pickerNote = make('div', 'sai-picker-note', '还没有项目，先在主界面新建一个项目。');
      refs.picker.appendChild(refs.pickerNote);
      return;
    }
    for (var i = 0; i < state.projects.length; i += 1) {
      (function (project) {
        var row = make('label', 'sai-pick-row');
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = state.projectIds.indexOf(project.id) !== -1;
        box.addEventListener('change', function () {
          toggleProject(project.id, box.checked);
        });
        var name = make('span', 'sai-pick-name', project.name);
        var type = make('span', 'sai-pick-type', project.type || '');
        row.appendChild(box);
        row.appendChild(name);
        row.appendChild(type);
        refs.picker.appendChild(row);
      }(state.projects[i]));
    }
  }

  function renderSettings() {
    if (!refs.providerList) {
      return;
    }
    clear(refs.providerList);
    if (!state.providers.length) {
      refs.providerList.appendChild(make('div', 'sai-picker-note', '服务商列表加载失败，请点「刷新」重试。'));
      return;
    }
    if (!findProvider(state.settingsProviderId)) {
      var current = activeProvider();
      state.settingsProviderId = current ? current.id : state.providers[0].id;
    }
    for (var i = 0; i < state.providers.length; i += 1) {
      (function (provider) {
        var row = make('button', 'sai-provider' + (provider.id === state.settingsProviderId ? ' sai-provider-on' : ''));
        row.type = 'button';
        var top = make('div', 'sai-provider-top');
        top.appendChild(make('span', '', provider.label || provider.id));
        top.appendChild(make('span', 'sai-badge ' + (provider.hasKey ? 'sai-badge-ok' : 'sai-badge-no'),
          provider.hasKey ? '已配置 Key' : '未配置 Key'));
        if (provider.isDefault) {
          top.appendChild(make('span', 'sai-badge sai-badge-def', '默认'));
        }
        var sub = make('div', 'sai-provider-sub', (provider.model || '未设置模型') + ' · ' + (provider.baseUrl || ''));
        row.appendChild(top);
        row.appendChild(sub);
        row.addEventListener('click', function () {
          selectSettingsProvider(provider.id);
        });
        refs.providerList.appendChild(row);
      }(state.providers[i]));
    }
    var editing = findProvider(state.settingsProviderId);
    if (editing) {
      refs.fBase.value = editing.baseUrl || '';
      refs.fModel.value = editing.model || '';
      refs.fKey.value = '';
      refs.fKey.placeholder = editing.hasKey ? '已配置（留空则不修改）' : '填写 API Key';
      refs.fDefault.checked = !!editing.isDefault;
      if (refs.fPreset) {
        var wanted = (editing.baseUrl || '') + '|' + (editing.model || '');
        var matched = '';
        for (var oi = 0; oi < refs.fPreset.options.length; oi += 1) {
          if (refs.fPreset.options[oi].value === wanted) { matched = wanted; break; }
        }
        refs.fPreset.value = matched;
      }
    }
  }

  // ------------------------------------------------------------ 动作

  function selectSettingsProvider(providerId) {
    state.settingsProviderId = providerId;
    renderSettings();
    setCfgStatus('');
  }

  function toggleProject(projectId, enabled) {
    var index = state.projectIds.indexOf(projectId);
    if (enabled && index === -1) {
      state.projectIds.push(projectId);
    } else if (!enabled && index !== -1) {
      state.projectIds.splice(index, 1);
    }
    renderProjectChips();
    renderProjectPicker();
    if (state.sessionId) {
      request('/sessions/' + encodeURIComponent(state.sessionId), {
        method: 'PATCH',
        body: { projectIds: state.projectIds.slice() }
      }).catch(function (err) {
        handleError(err);
      });
    }
  }

  function createSession() {
    return request('/sessions', {
      method: 'POST',
      body: { projectIds: state.projectIds.slice() }
    }).then(function (data) {
      var session = data.session || {};
      if (!session.id) {
        throw new Error('新建会话失败');
      }
      state.sessionId = String(session.id);
      state.messages = [];
      state.sessions.unshift({
        id: session.id,
        title: session.title || NEW_SESSION_TITLE,
        projectIds: session.projectIds || state.projectIds.slice(),
        createdAt: session.createdAt || 0,
        updatedAt: session.updatedAt || 0,
        messageCount: 0
      });
      renderSessions();
      renderMessages();
      setStatus('');
      setPage('chat');
      if (refs.input) {
        refs.input.focus();
      }
      return session;
    }).catch(function (err) {
      handleError(err);
      return null;
    });
  }

  function selectSession(sessionId) {
    state.sessionId = String(sessionId);
    renderSessions();
    return request('/sessions/' + encodeURIComponent(sessionId)).then(function (data) {
      var session = data.session || {};
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      if (Array.isArray(session.projectIds)) {
        state.projectIds = session.projectIds.slice();
        renderProjectChips();
        renderProjectPicker();
      }
      renderMessages();
      setStatus('');
      setPage('chat');
    }).catch(function (err) {
      handleError(err);
    });
  }

  function renameSession(session) {
    var next = window.prompt('会话名称', session.title || NEW_SESSION_TITLE);
    if (next === null) {
      return;
    }
    var title = String(next).trim();
    if (!title) {
      return;
    }
    request('/sessions/' + encodeURIComponent(session.id), {
      method: 'PATCH',
      body: { title: title }
    }).then(function () {
      return refreshSessions();
    }).catch(function (err) {
      handleError(err);
    });
  }

  function deleteSession(session) {
    if (!window.confirm('删除会话「' + (session.title || NEW_SESSION_TITLE) + '」？消息会一起删除。')) {
      return;
    }
    request('/sessions/' + encodeURIComponent(session.id), { method: 'DELETE' }).then(function () {
      if (state.sessionId === session.id) {
        state.sessionId = null;
        state.messages = [];
        renderMessages();
      }
      return refreshSessions().then(function () {
        if (!state.sessionId && state.sessions.length) {
          return selectSession(state.sessions[0].id);
        }
        return null;
      });
    }).catch(function (err) {
      handleError(err);
    });
  }

  function sendMessage() {
    if (state.sending) {
      return;
    }
    var text = (refs.input.value || '').trim();
    if (!text) {
      return;
    }
    var start = state.sessionId
      ? Promise.resolve()
      : createSession().then(function (session) {
        return session && state.sessionId ? null : Promise.reject(new Error('会话创建失败'));
      });
    start.then(function () {
      if (!state.sessionId) {
        return null;
      }
      state.sending = true;
      refs.send.disabled = true;
      refs.send.textContent = '发送中…';
      refs.input.value = '';
      setStatus('');
      appendMessage({ role: 'user', content: text, createdAt: Date.now() / 1000 });
      var pending = appendPending();
      return request('/chat', {
        method: 'POST',
        body: {
          sessionId: state.sessionId,
          message: text,
          projectIds: state.projectIds.slice()
        }
      }).then(function (data) {
        if (pending.parentNode) {
          pending.parentNode.removeChild(pending);
        }
        appendMessage({
          role: 'assistant',
          content: String(data.reply || ''),
          createdAt: Date.now() / 1000
        });
        if (data.session && data.session.title) {
          refreshSessions().catch(function () {});
        }
      }).catch(function (err) {
        if (pending.parentNode) {
          pending.parentNode.removeChild(pending);
        }
        appendNote(friendlyError(err), true);
        if (err && err.unauthorized) {
          handleError(err);
        }
      });
    }).catch(function (err) {
      appendNote(friendlyError(err), true);
    }).then(function () {
      state.sending = false;
      refs.send.disabled = false;
      refs.send.textContent = '发送';
    });
  }

  // ------------------------------------------------------------ 思维导图

  function loadMarkmap() {
    if (window.markmap && window.markmap.autoLoader) {
      return Promise.resolve(true);
    }
    if (state.markmapPromise) {
      return state.markmapPromise;
    }
    state.markmapPromise = new Promise(function (resolve) {
      var settled = false;
      function finish() {
        if (settled) {
          return;
        }
        settled = true;
        resolve(!!(window.markmap && window.markmap.autoLoader));
      }
      var script = document.createElement('script');
      script.src = MARKMAP_CDN;
      script.async = true;
      script.onload = finish;
      script.onerror = finish;
      document.head.appendChild(script);
      window.setTimeout(finish, 8000);
    }).then(function (ok) {
      if (!ok) {
        state.markmapPromise = null;
      }
      return ok;
    });
    return state.markmapPromise;
  }

  function renderMarkmap(container, markdown) {
    return loadMarkmap().then(function (loaded) {
      clear(container);
      if (loaded) {
        var wrap = make('div', 'markmap');
        var template = document.createElement('script');
        template.type = 'text/template';
        template.textContent = markdown;
        wrap.appendChild(template);
        container.appendChild(wrap);
        var rendered = false;
        try {
          window.markmap.autoLoader.renderAll();
          rendered = true;
        } catch (err) {
          rendered = false;
        }
        if (rendered) {
          return new Promise(function (resolve) {
            window.setTimeout(function () {
              if (wrap.querySelector('svg')) {
                resolve(true);
                return;
              }
              clear(container);
              container.appendChild(make('pre', 'sai-markdown', markdown));
              resolve(false);
            }, 700);
          });
        }
      }
      clear(container);
      container.appendChild(make('pre', 'sai-markdown', markdown));
      return false;
    });
  }

  function generateMap() {
    if (!state.sessionId) {
      setStatus('先建个会话并聊几句，再生成思维导图');
      return;
    }
    setPage('map');
    state.markmapText = '';
    clear(refs.mapBody);
    refs.mapBody.appendChild(make('div', 'sai-picker-note', '正在生成思维导图…'));
    setMapStatus('正在让 AI 整理当前会话…');
    request('/mindmap', {
      method: 'POST',
      body: { sessionId: state.sessionId }
    }).then(function (data) {
      state.markmapText = String(data.markmap || '');
      if (!state.markmapText) {
        throw new Error('AI 没有返回导图内容，请重试');
      }
      return renderMarkmap(refs.mapBody, state.markmapText).then(function (rendered) {
        if (rendered) {
          setMapStatus('拖动可平移，滚轮缩放；点「复制」拿 Markdown 原文');
        } else {
          setMapStatus('markmap 加载失败，已退化为 Markdown 原文（可复制）');
        }
      });
    }).catch(function (err) {
      clear(refs.mapBody);
      refs.mapBody.appendChild(make('div', 'sai-picker-note', friendlyError(err)));
      setMapStatus(friendlyError(err), true);
      if (err && err.unauthorized) {
        handleError(err);
      }
    });
  }

  function copyMarkdown() {
    var text = state.markmapText || '';
    if (!text) {
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        setMapStatus('已复制 Markdown');
      }).catch(function () {
        setMapStatus('复制失败，请手动选中文本复制', true);
      });
      return;
    }
    setMapStatus('当前浏览器不支持自动复制，请手动选中文本复制');
  }

  // ------------------------------------------------------------ 服务商设置

  function saveProviderAndTest() {
    var providerId = state.settingsProviderId;
    if (!providerId) {
      setCfgStatus('先选择一个服务商', true);
      return;
    }
    var payload = {
      id: providerId,
      baseUrl: (refs.fBase.value || '').trim(),
      model: (refs.fModel.value || '').trim(),
      isDefault: !!refs.fDefault.checked
    };
    var key = (refs.fKey.value || '').trim();
    if (key) {
      payload.apiKey = key;
    }
    refs.fKey.value = '';
    setCfgStatus('保存中…');
    request('/providers', { method: 'POST', body: payload }).then(function (data) {
      state.providers = Array.isArray(data.providers) ? data.providers : state.providers;
      state.activeId = String(data.activeId || state.activeId);
      updateHeader();
      renderSettings();
      setCfgStatus('已保存，正在测试连接…');
      return request('/providers/' + encodeURIComponent(providerId) + '/test', { method: 'POST' })
        .then(function (result) {
          setCfgStatus(result.message || '连接正常');
        }).catch(function (err) {
          setCfgStatus('已保存，但测试失败：' + friendlyError(err), true);
          if (err && err.unauthorized) {
            handleError(err);
          }
        });
    }).catch(function (err) {
      setCfgStatus(friendlyError(err), true);
      if (err && err.unauthorized) {
        handleError(err);
      }
    });
  }

  // ------------------------------------------------------------ 页面切换

  function setPage(page) {
    state.page = page;
    show(refs.chat, page === 'chat');
    show(refs.mapPage, page === 'map');
    show(refs.cfgPage, page === 'settings');
    if (page === 'settings') {
      renderSettings();
    }
    if (page === 'chat') {
      setStatus('');
    }
  }

  // ------------------------------------------------------------ 拖动

  function clampPosition(left, top) {
    var rect = refs.win.getBoundingClientRect();
    var maxLeft = Math.max(0, window.innerWidth - Math.min(rect.width, window.innerWidth));
    var maxTop = Math.max(0, window.innerHeight - Math.min(rect.height, window.innerHeight));
    return {
      left: Math.min(Math.max(0, left), maxLeft),
      top: Math.min(Math.max(0, top), maxTop)
    };
  }

  function stopDrag() {
    if (!state.drag) {
      return;
    }
    state.drag = null;
    if (refs.head) refs.head.classList.remove('sai-dragging');
    document.removeEventListener('pointermove', onDragMove);
    document.removeEventListener('pointerup', stopDrag);
    document.removeEventListener('pointercancel', stopDrag);
  }

  function onDragMove(ev) {
    if (!state.drag || !refs.win) {
      return;
    }
    var pos = clampPosition(ev.clientX - state.drag.dx, ev.clientY - state.drag.dy);
    refs.win.style.left = pos.left + 'px';
    refs.win.style.top = pos.top + 'px';
  }

  function startDrag(ev) {
    if (!refs.win) {
      return;
    }
    if (ev.button !== undefined && ev.button !== 0) {
      return;
    }
    var target = ev.target;
    // 标题栏上的按钮不触发拖动
    var node = target;
    while (node && node !== refs.head) {
      if (node.tagName === 'BUTTON') {
        return;
      }
      node = node.parentNode;
    }
    var rect = refs.win.getBoundingClientRect();
    refs.win.style.left = rect.left + 'px';
    refs.win.style.top = rect.top + 'px';
    refs.win.style.right = 'auto';
    refs.win.style.bottom = 'auto';
    refs.win.style.transform = 'none';
    state.drag = { dx: ev.clientX - rect.left, dy: ev.clientY - rect.top };
    if (refs.head) refs.head.classList.add('sai-dragging');
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', stopDrag);
    document.addEventListener('pointercancel', stopDrag);
    if (ev.preventDefault) ev.preventDefault();
  }

  // ------------------------------------------------------------ 构建 DOM

  function ensureBuilt() {
    if (state.built) {
      return true;
    }
    if (!document.body) {
      return false;
    }
    if (!document.getElementById('sai-style')) {
      var style = document.createElement('style');
      style.id = 'sai-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    var root = make('div', 'sai-root sai-away');
    root.id = 'studio-ai-root';

    // 小球
    var ball = make('button', 'sai-ball');
    ball.type = 'button';
    ball.setAttribute('aria-label', '打开 AI 助手');
    ball.title = '打开 AI 助手';
    ball.textContent = 'AI';
    ball.addEventListener('click', function () {
      if (state.open) {
        closePanel();
      } else {
        openPanel();
      }
    });

    // 浮窗
    var win = make('div', 'sai-win');
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-modal', 'false');
    win.setAttribute('aria-label', 'AI 助手');
    win.setAttribute('aria-hidden', 'true');

    var head = make('div', 'sai-head');
    head.title = '拖动这里移动窗口';
    var titles = make('div', 'sai-titles');
    var title = make('div', 'sai-title', 'AI 助手');
    var sub = make('div', 'sai-sub', '正在加载…');
    titles.appendChild(title);
    titles.appendChild(sub);
    var headActs = make('div', 'sai-head-acts');
    var btnNew = iconButton('plus', '新建会话');
    var btnMap = iconButton('map', '把当前会话生成思维导图');
    var btnCfg = iconButton('gear', 'AI 服务商设置');
    var btnMin = iconButton('minus', '最小化（收回小球）');
    var btnClose = iconButton('close', '关闭（收回小球）', 'sai-close');
    headActs.appendChild(btnNew);
    headActs.appendChild(btnMap);
    headActs.appendChild(btnCfg);
    headActs.appendChild(btnMin);
    headActs.appendChild(btnClose);
    head.appendChild(titles);
    head.appendChild(headActs);
    head.addEventListener('pointerdown', startDrag);

    // 会话列表
    var sessionsSec = make('div', 'sai-sec');
    var sessionsHead = make('div', 'sai-sec-head');
    sessionsHead.appendChild(make('span', 'sai-sec-title', '会话'));
    var btnRefresh = button('sai-link-btn', '刷新', '重新加载服务商、会话和项目');
    sessionsHead.appendChild(btnRefresh);
    var sessions = make('div', 'sai-sessions');
    sessionsSec.appendChild(sessionsHead);
    sessionsSec.appendChild(sessions);

    // 附加项目
    var projectSec = make('div', 'sai-sec');
    var projectHead = make('div', 'sai-sec-head');
    projectHead.appendChild(make('span', 'sai-sec-title', '附加项目'));
    var btnPick = button('sai-link-btn', '选择', '选择要附加给 AI 的项目');
    projectHead.appendChild(btnPick);
    var chips = make('div', 'sai-chips');
    var picker = make('div', 'sai-picker sai-hidden');
    projectSec.appendChild(projectHead);
    projectSec.appendChild(chips);
    projectSec.appendChild(picker);

    // 消息区
    var msgs = make('div', 'sai-msgs');
    msgs.setAttribute('role', 'log');
    msgs.setAttribute('aria-live', 'polite');

    // 输入区
    var compose = make('div', 'sai-compose');
    var status = make('div', 'sai-status');
    status.setAttribute('aria-live', 'polite');
    var input = document.createElement('textarea');
    input.className = 'sai-input';
    input.rows = 1;
    input.placeholder = '说点什么…（Enter 发送，Shift+Enter 换行）';
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        sendMessage();
      }
    });
    var sendRow = make('div', 'sai-send-row');
    var sendBtn = button('sai-send', '发送');
    sendRow.appendChild(sendBtn);
    compose.appendChild(status);
    compose.appendChild(input);
    compose.appendChild(sendRow);

    var chat = make('div', 'sai-chat');
    chat.appendChild(sessionsSec);
    chat.appendChild(projectSec);
    chat.appendChild(msgs);
    chat.appendChild(compose);

    // 导图页
    var mapPage = make('div', 'sai-page sai-hidden');
    var mapHead = make('div', 'sai-page-head');
    var mapBack = button('sai-link-btn', '← 返回');
    var mapTitle = make('span', 'sai-page-title', '思维导图');
    var mapCopy = button('sai-link-btn', '复制 Markdown');
    mapHead.appendChild(mapBack);
    mapHead.appendChild(mapTitle);
    mapHead.appendChild(mapCopy);
    var mapStatus = make('div', 'sai-page-status');
    var mapBody = make('div', 'sai-map-body');
    mapPage.appendChild(mapHead);
    mapPage.appendChild(mapStatus);
    mapPage.appendChild(mapBody);

    // 设置页
    var cfgPage = make('div', 'sai-page sai-hidden');
    var cfgHead = make('div', 'sai-page-head');
    var cfgBack = button('sai-link-btn', '← 返回');
    var cfgTitle = make('span', 'sai-page-title', 'AI 设置');
    cfgHead.appendChild(cfgBack);
    cfgHead.appendChild(cfgTitle);
    var cfgBody = make('div', 'sai-cfg-body');
    var providerList = make('div', 'sai-provider-list');
    var form = make('div', 'sai-form');
    var baseLabel = make('label', 'sai-label', '接口地址');
    var fBase = document.createElement('input');
    fBase.className = 'sai-field';
    fBase.type = 'url';
    fBase.placeholder = 'https://api.deepseek.com/v1';
    baseLabel.appendChild(fBase);
    var presetLabel = make('label', 'sai-label', '常用模型（选一个自动填地址和名称）');
    var fPreset = document.createElement('select');
    fPreset.className = 'sai-select';
    var emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '— 自定义（自己填下面两项）—';
    fPreset.appendChild(emptyOpt);
    MODEL_PRESETS.forEach(function (group) {
      var optGroup = document.createElement('optgroup');
      optGroup.label = group.group;
      group.items.forEach(function (pair) {
        var opt = document.createElement('option');
        opt.value = group.base + '|' + pair[1];
        opt.textContent = pair[0] + ' · ' + pair[1];
        optGroup.appendChild(opt);
      });
      fPreset.appendChild(optGroup);
    });
    presetLabel.appendChild(fPreset);
    presetLabel.appendChild(make('span', 'sai-preset-hint',
      '共 ' + MODEL_PRESETS.reduce(function (n, g) { return n + g.items.length; }, 0) +
      ' 个常用模型，按厂商分组；没有你的就选「自定义」。'));

    var modelLabel = make('label', 'sai-label', '模型名称');
    var fModel = document.createElement('input');
    fModel.className = 'sai-field';
    fModel.type = 'text';
    fModel.placeholder = 'deepseek-chat';
    modelLabel.appendChild(fModel);
    var keyLabel = make('label', 'sai-label', 'API Key（只存服务端，不会回显）');
    var fKey = document.createElement('input');
    fKey.className = 'sai-field';
    fKey.type = 'password';
    fKey.autocomplete = 'off';
    keyLabel.appendChild(fKey);
    var fDefaultWrap = make('label', 'sai-check');
    var fDefault = document.createElement('input');
    fDefault.type = 'checkbox';
    fDefaultWrap.appendChild(fDefault);
    fDefaultWrap.appendChild(make('span', '', '设为默认服务商'));
    var saveBtn = button('sai-primary', '保存并测试');
    var cfgStatus = make('div', 'sai-status');
    var cfgHint = make('div', 'sai-hint',
      'Key 只保存在服务器数据库里；也可以用服务器环境变量 studio_ai_key 提供。' +
      'OpenAI 兼容接口：地址填到 /v1 为止。');
    form.appendChild(presetLabel);
    form.appendChild(baseLabel);
    form.appendChild(modelLabel);
    form.appendChild(keyLabel);
    form.appendChild(fDefaultWrap);
    form.appendChild(saveBtn);
    form.appendChild(cfgStatus);
    form.appendChild(cfgHint);
    cfgBody.appendChild(providerList);
    cfgBody.appendChild(form);
    cfgPage.appendChild(cfgHead);
    cfgPage.appendChild(cfgBody);

    win.appendChild(head);
    win.appendChild(chat);
    win.appendChild(mapPage);
    win.appendChild(cfgPage);
    root.appendChild(ball);
    root.appendChild(win);
    document.body.appendChild(root);

    refs.root = root;
    refs.ball = ball;
    refs.win = win;
    refs.head = head;
    refs.sub = sub;
    refs.sessions = sessions;
    refs.chips = chips;
    refs.picker = picker;
    refs.msgs = msgs;
    refs.status = status;
    refs.input = input;
    refs.send = sendBtn;
    refs.chat = chat;
    refs.mapPage = mapPage;
    refs.mapBody = mapBody;
    refs.mapStatus = mapStatus;
    refs.cfgPage = cfgPage;
    refs.providerList = providerList;
    refs.cfgStatus = cfgStatus;
    refs.fBase = fBase;
    refs.fModel = fModel;
    refs.fKey = fKey;
    refs.fDefault = fDefault;
    refs.fPreset = fPreset;

    // 事件
    btnNew.addEventListener('click', function () {
      createSession();
    });
    btnMap.addEventListener('click', function () {
      generateMap();
    });
    btnCfg.addEventListener('click', function () {
      setPage('settings');
    });
    btnMin.addEventListener('click', closePanel);
    btnClose.addEventListener('click', closePanel);
    btnRefresh.addEventListener('click', function () {
      state.loaded = false;
      setStatus('正在刷新…');
      Promise.all([refreshProviders(), refreshSessions(), refreshProjects()]).then(function () {
        setStatus('');
      }).catch(function (err) {
        handleError(err);
      });
    });
    btnPick.addEventListener('click', function () {
      picker.classList.toggle('sai-hidden');
    });
    sendBtn.addEventListener('click', sendMessage);
    mapBack.addEventListener('click', function () {
      setPage('chat');
    });
    mapCopy.addEventListener('click', copyMarkdown);
    cfgBack.addEventListener('click', function () {
      setPage('chat');
    });
    fPreset.addEventListener('change', function () {
      var value = fPreset.value || '';
      if (!value) {
        setCfgStatus('已切换到自定义，手动填地址和模型名');
        return;
      }
      var parts = value.split('|');
      fBase.value = parts[0] || '';
      fModel.value = parts.slice(1).join('|') || '';
      var label = fPreset.options[fPreset.selectedIndex].textContent;
      setCfgStatus('已套用「' + label + '」，填好 API Key 后点保存');
    });
    saveBtn.addEventListener('click', saveProviderAndTest);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.open) {
        closePanel();
      }
    });
    window.addEventListener('resize', function () {
      if (!refs.win || !refs.win.style.left) {
        return;
      }
      var rect = refs.win.getBoundingClientRect();
      var pos = clampPosition(rect.left, rect.top);
      refs.win.style.left = pos.left + 'px';
      refs.win.style.top = pos.top + 'px';
    });

    renderMessages();
    state.built = true;
    return true;
  }

  // ------------------------------------------------------------ 对外接口

  function mount(target) {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () {
        mount(target);
      });
      return window.StudioAI;
    }
    if (!ensureBuilt()) {
      return window.StudioAI;
    }
    var host = target && target.nodeType === 1 ? target : document.body;
    if (refs.root.parentNode !== host) {
      host.appendChild(refs.root);
    }
    refs.root.classList.remove('sai-away');
    state.mounted = true;
    return window.StudioAI;
  }

  function openPanel() {
    if (!mount(document.body)) {
      return;
    }
    state.open = true;
    refs.root.classList.add('sai-open');
    refs.win.setAttribute('aria-hidden', 'false');
    setPage('chat');
    ensureLoaded();
    window.setTimeout(function () {
      if (refs.input) {
        refs.input.focus();
      }
    }, 80);
  }

  function openSettingsPage() {
    if (!mount(document.body)) {
      return;
    }
    state.open = true;
    refs.root.classList.add('sai-open');
    refs.win.setAttribute('aria-hidden', 'false');
    // 先等数据加载完：ensureLoaded() 里可能会自动 selectSession 并切回聊天页，
    // 所以要在它之后再切到设置页，避免刚打开就被顶回去。
    ensureLoaded().then(function () {
      setPage('settings');
      renderSettings();
    });
  }

  function closePanel() {
    state.open = false;
    if (refs.root) {
      refs.root.classList.remove('sai-open');
      refs.win.setAttribute('aria-hidden', 'true');
    }
  }

  // 登录页 / 登出后完全隐藏小球；登录成功 mount() 时恢复
  function hideAll() {
    closePanel();
    if (refs.root) {
      refs.root.classList.add('sai-away');
    }
  }

  window.StudioAI = {
    mount: mount,
    open: openPanel,
    openSettings: openSettingsPage,
    close: closePanel,
    hide: hideAll,
    isOpen: function () {
      return !!state.open;
    }
  };

  // 页面就绪后先把 DOM 挂好（小球暂时隐藏，避免出现在登录页）；
  // app.js 登录成功后调用 mount() 才显示小球。
  function autoAttach() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', autoAttach);
      return;
    }
    if (!ensureBuilt()) {
      return;
    }
    if (refs.root.parentNode !== document.body) {
      document.body.appendChild(refs.root);
    }
  }

  autoAttach();
}());
