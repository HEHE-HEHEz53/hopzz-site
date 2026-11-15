/* ============================================================
   studio.hopzz.top — 控制台（时间线）
   ------------------------------------------------------------
   对外只暴露：
     window.StudioConsole = {
       render:  function (container, ctx) {},
       destroy: function () {}
     }

   ctx（由 app.js / 整合方传入）：
     {
       project: { id, name, type, modules, modulesData },  // 只用 id
       openModule: function (moduleId) {},                 // 点轨道名时调用
       toast: function (msg, level) {}                     // level: ok | warn | error | info
     }

   数据接口（同源，自动带 cookie）：
     GET  /api/projects/{id}/console        → { transport, tracks, order, notes }
     POST /api/projects/{id}/console        body { order: [...] } 保存轨道顺序

   事件：
     document 上派发 'studio:jump'            detail { module, id, kind, meta }
     document 上监听 'studio:console-refresh'  收到时重新拉取数据

   约束：
   - 原生 JS（var/function 风格），无构建、无依赖
   - 所有用户数据只用 textContent / setAttribute 写入，本文件零 innerHTML
   - 样式在 console.css（.cn- 前缀）；若页面没引，会自动补一个 <link>
   - 375px 不横向滚动；窄屏轨道行改为「标签在上、时间线在下」
   ============================================================ */
(function () {
  'use strict';

  if (window.StudioConsole && typeof window.StudioConsole.render === 'function') {
    return;
  }

  var STYLE_ID = 'studio-console-style';
  var STYLE_HREF = '/static/console.css?v=1';

  // 已知片段类型（决定配色类名）；未知类型退化到 other
  var KNOWN_KINDS = { midi: 1, section: 1, shot: 1, audio: 1, delivery: 1, event: 1 };
  var KIND_FALLBACK = 'other';

  // ================================================================ 小工具

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) {
      node.className = cls;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function clear(node) {
    if (!node) {
      return;
    }
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(value, min, max) {
    var n = Number(value);
    if (!isFinite(n)) {
      n = min;
    }
    return Math.min(max, Math.max(min, n));
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  // 秒 → mm:ss（超过 1 小时用 h:mm:ss）
  function fmtDuration(seconds) {
    var total = Math.max(0, num(seconds, 0));
    var secs = Math.round(total);
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    if (h > 0) {
      return h + ':' + pad2(m) + ':' + pad2(s);
    }
    return pad2(m) + ':' + pad2(s);
  }

  function fmtBpm(bpm) {
    var n = num(bpm, 0);
    if (!(n > 0)) {
      return '—';
    }
    return String(Math.round(n * 10) / 10);
  }

  function kindName(kind) {
    var k = String(kind || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    return k || KIND_FALLBACK;
  }

  function kindClass(kind) {
    var k = kindName(kind);
    if (!KNOWN_KINDS[k]) {
      k = KIND_FALLBACK;
    }
    return 'cn-kind--' + k;
  }

  function clipKey(clip) {
    return String(clip.module) + '::' + String(clip.id);
  }

  function isPlayable(clip) {
    return (clip.kind === 'audio' || clip.kind === 'delivery') &&
      typeof clip.meta.path === 'string' && clip.meta.path.length > 0;
  }

  function httpError(message, status) {
    var err = new Error(message || '请求失败');
    err.status = num(status, 0);
    return err;
  }

  function notify(message, level) {
    var ctx = state.ctx;
    if (!ctx || typeof ctx.toast !== 'function') {
      return;
    }
    try {
      ctx.toast(String(message), level || 'info');
    } catch (err) { /* toast 出错不影响主流程 */ }
  }

  // 页面没引 console.css 时补一个 link（已引则跳过；Lead 整合时正常 link 不会重复）
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    var links = document.getElementsByTagName('link');
    for (var i = 0; i < links.length; i += 1) {
      var href = links[i].getAttribute('href') || '';
      if (href.indexOf('console.css') >= 0) {
        return;
      }
    }
    var link = document.createElement('link');
    link.id = STYLE_ID;
    link.rel = 'stylesheet';
    link.href = STYLE_HREF;
    document.head.appendChild(link);
  }

  // ================================================================ 请求

  function requestJSON(url, options) {
    var opts = options || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }

    return fetch(url, init).then(function (res) {
      var contentType = res.headers.get('content-type') || '';
      var parse;
      if (contentType.indexOf('application/json') >= 0) {
        parse = res.json().catch(function () {
          return null;
        });
      } else {
        parse = res.text().then(function (raw) {
          return { error: raw ? String(raw).replace(/\s+/g, ' ').slice(0, 300) : '' };
        });
      }
      return parse.then(function (data) {
        if (res.status === 401) {
          throw httpError('登录已过期，请刷新页面重新登录', 401);
        }
        if (!res.ok) {
          var message = (data && (data.error || data.detail)) || ('请求失败（HTTP ' + res.status + '）');
          if (typeof message !== 'string') {
            try {
              message = JSON.stringify(message);
            } catch (err) {
              message = '请求失败（HTTP ' + res.status + '）';
            }
          }
          throw httpError(String(message), res.status);
        }
        if (data && data.ok === false) {
          throw httpError(String(data.error || data.detail || '操作失败'), res.status);
        }
        return data || {};
      });
    }, function () {
      throw httpError('网络连接失败，请检查网络后重试', 0);
    });
  }

  function consoleUrl() {
    var projectId = state.ctx && state.ctx.project && state.ctx.project.id;
    if (!projectId) {
      return '';
    }
    return '/api/projects/' + encodeURIComponent(String(projectId)) + '/console';
  }

  function fetchConsole() {
    var url = consoleUrl();
    if (!url) {
      return Promise.reject(httpError('缺少项目 ID，无法加载控制台', 0));
    }
    return requestJSON(url, { method: 'GET' });
  }

  function saveOrder(order) {
    var url = consoleUrl();
    if (!url) {
      return Promise.reject(httpError('缺少项目 ID，无法保存轨道顺序', 0));
    }
    return requestJSON(url, { method: 'POST', body: { order: order } });
  }

  // ================================================================ 状态

  var state = {
    container: null,
    ctx: null,
    root: null,
    refs: {},
    data: null,
    phase: 'idle',        // idle | loading | error | empty | tracks
    error: null,
    loading: false,
    token: 0,
    destroyed: false,

    selectedKey: '',
    clipEls: {},

    audio: null,
    playing: null,        // { key, clip, el, pct }

    dragModule: '',
    dropTarget: null,
    orderToken: 0,
    savedOrder: []
  };

  // ================================================================ 数据归一化

  function moduleOrder(tracks) {
    return tracks.map(function (track) {
      return String(track.module);
    });
  }

  function normalize(raw) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var tracksRaw = Array.isArray(src.tracks) ? src.tracks : [];
    var tracks = [];
    var maxEnd = 0;
    var total = 0;

    tracksRaw.forEach(function (item, trackIndex) {
      if (!item || typeof item !== 'object') {
        return;
      }
      var moduleId = String(item.module || '');
      var trackKind = kindName(item.kind || 'section');
      var clips = [];
      var clipsRaw = Array.isArray(item.clips) ? item.clips : [];
      clipsRaw.forEach(function (rawClip, clipIndex) {
        if (!rawClip || typeof rawClip !== 'object') {
          return;
        }
        var meta = (rawClip.meta && typeof rawClip.meta === 'object' && !Array.isArray(rawClip.meta))
          ? rawClip.meta : {};
        var start = Math.max(0, num(rawClip.start, 0));
        var end = num(rawClip.end, start);
        if (end < start) {
          end = start;
        }
        var clipId = rawClip.id === 0 || rawClip.id
          ? String(rawClip.id)
          : ('clip-' + trackIndex + '-' + clipIndex);
        clips.push({
          module: String(rawClip.module || moduleId),
          id: clipId,
          label: String(rawClip.label || '未命名片段'),
          start: start,
          end: end,
          kind: kindName(rawClip.kind || trackKind),
          meta: meta
        });
        maxEnd = Math.max(maxEnd, end);
        total += 1;
      });
      if (!clips.length) {
        return;
      }
      tracks.push({
        module: moduleId,
        label: String(item.label || moduleId || '轨道'),
        kind: trackKind,
        clips: clips
      });
    });

    var transportRaw = (src.transport && typeof src.transport === 'object') ? src.transport : {};
    var duration = num(transportRaw.duration, 0);
    if (!(duration > 0)) {
      duration = maxEnd;
    }
    if (!(duration > 0) && total > 0) {
      duration = 1;
    }
    var clipsCount = num(transportRaw.clips, NaN);
    if (!isFinite(clipsCount) || clipsCount < 0) {
      clipsCount = total;
    }
    var bpm = num(transportRaw.bpm, 0);
    if (!(bpm > 0)) {
      bpm = 120;
    }

    return {
      transport: { bpm: bpm, duration: duration, clips: clipsCount },
      duration: duration,
      tracks: tracks,
      notes: String(src.notes || '').trim()
    };
  }

  // ================================================================ 音频试听

  function setPlayVisual(clipEl, playing) {
    if (!clipEl) {
      return;
    }
    if (playing) {
      clipEl.classList.add('is-playing');
    } else {
      clipEl.classList.remove('is-playing');
    }
    var btn = clipEl.querySelector('.cn-play');
    if (btn) {
      btn.textContent = playing ? '⏸' : '▶';
      var label = clipEl.getAttribute('data-label') || '片段';
      btn.setAttribute('aria-label', (playing ? '暂停试听：' : '试听：') + label);
    }
  }

  function setClipProgress(clipEl, percent) {
    if (!clipEl) {
      return;
    }
    clipEl.style.setProperty('--cn-progress', clamp(percent, 0, 100).toFixed(2) + '%');
  }

  function onTimeUpdate() {
    var playing = state.playing;
    var audio = state.audio;
    if (!playing || !audio) {
      return;
    }
    var duration = num(audio.duration, 0);
    var pct;
    if (duration > 0) {
      pct = (num(audio.currentTime, 0) / duration) * 100;
    } else {
      var clipLength = playing.clip.end - playing.clip.start;
      pct = clipLength > 0 ? (num(audio.currentTime, 0) / clipLength) * 100 : 0;
    }
    playing.pct = clamp(pct, 0, 100);
    setClipProgress(playing.el, playing.pct);
  }

  function onAudioEnded() {
    stopAudio();
  }

  function onAudioError() {
    notify('试听失败：音频无法加载，可能文件被移动或格式不支持', 'error');
    stopAudio();
  }

  function detachAudio(audio) {
    if (!audio) {
      return;
    }
    try {
      audio.pause();
    } catch (err) { /* ignore */ }
    try {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onAudioEnded);
      audio.removeEventListener('error', onAudioError);
    } catch (err) { /* ignore */ }
    audio = null;
  }

  function stopAudio() {
    detachAudio(state.audio);
    state.audio = null;
    if (state.playing) {
      if (state.playing.el) {
        setPlayVisual(state.playing.el, false);
        setClipProgress(state.playing.el, 0);
      }
      state.playing = null;
    }
  }

  function startAudio(clip) {
    var projectId = state.ctx && state.ctx.project && state.ctx.project.id;
    var clipEl = state.clipEls[clipKey(clip)];
    if (!projectId || !clipEl) {
      return;
    }
    stopAudio();
    var url = '/api/projects/' + encodeURIComponent(String(projectId)) +
      '/file?path=' + encodeURIComponent(String(clip.meta.path));
    var audio;
    try {
      audio = new Audio(url);
    } catch (err) {
      notify('当前浏览器不支持音频试听', 'warn');
      return;
    }
    audio.preload = 'metadata';
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onAudioEnded);
    audio.addEventListener('error', onAudioError);
    state.audio = audio;
    state.playing = { key: clipKey(clip), clip: clip, el: clipEl, pct: 0 };
    setPlayVisual(clipEl, true);
    setClipProgress(clipEl, 0);
    var promise;
    try {
      promise = audio.play();
    } catch (err) {
      onAudioError();
      return;
    }
    if (promise && typeof promise.catch === 'function') {
      promise.catch(function () {
        if (state.playing && state.audio === audio) {
          notify('试听失败：音频暂时无法播放', 'warn');
          stopAudio();
        }
      });
    }
  }

  function togglePlayback(clip) {
    var key = clipKey(clip);
    if (state.audio && state.playing && state.playing.key === key) {
      if (state.audio.paused) {
        var resume;
        try {
          resume = state.audio.play();
        } catch (err) {
          onAudioError();
          return;
        }
        if (resume && typeof resume.catch === 'function') {
          resume.catch(function () {
            onAudioError();
          });
        }
        setPlayVisual(state.playing.el, true);
      } else {
        try {
          state.audio.pause();
        } catch (err) { /* ignore */ }
        setPlayVisual(state.playing.el, false);
      }
      return;
    }
    startAudio(clip);
  }

  // ================================================================ 片段交互

  function dispatchJump(clip) {
    var detail = {
      module: clip.module,
      id: clip.id,
      kind: clip.kind,
      meta: clip.meta
    };
    var event;
    try {
      event = new CustomEvent('studio:jump', { detail: detail });
    } catch (err) {
      event = document.createEvent('CustomEvent');
      event.initCustomEvent('studio:jump', false, false, detail);
    }
    document.dispatchEvent(event);
  }

  function selectClip(clip, clipEl) {
    var key = clipKey(clip);
    if (state.selectedKey && state.clipEls[state.selectedKey]) {
      var prev = state.clipEls[state.selectedKey];
      prev.classList.remove('is-selected');
      prev.setAttribute('aria-pressed', 'false');
    }
    state.selectedKey = key;
    state.clipEls[key] = clipEl;
    if (clipEl) {
      clipEl.classList.add('is-selected');
      clipEl.setAttribute('aria-pressed', 'true');
    }
  }

  function activateClip(clip, clipEl) {
    selectClip(clip, clipEl);
    dispatchJump(clip);
    if (isPlayable(clip)) {
      togglePlayback(clip);
    }
  }

  // ================================================================ 渲染

  function buildRuler(duration) {
    var ruler = el('div', 'cn-ruler');
    ruler.setAttribute('aria-hidden', 'true');
    ruler.appendChild(el('div', 'cn-ruler-gap'));
    var lane = el('div', 'cn-ruler-lane');
    var fractions = [0, 0.25, 0.5, 0.75, 1];
    fractions.forEach(function (frac, index) {
      var tick = el('span', 'cn-tick', fmtDuration(duration * frac));
      if (index === 0) {
        tick.className += ' cn-tick--first';
      } else if (index === fractions.length - 1) {
        tick.className += ' cn-tick--last';
      }
      tick.style.left = (frac * 100) + '%';
      lane.appendChild(tick);
    });
    ruler.appendChild(lane);
    return ruler;
  }

  function buildClip(clip, duration) {
    var key = clipKey(clip);
    var playable = isPlayable(clip);
    var timeText = fmtDuration(clip.start) + ' – ' + fmtDuration(clip.end);
    var labelText = clip.label || '未命名片段';

    var clipEl = el('div', 'cn-clip ' + kindClass(clip.kind));
    clipEl.setAttribute('role', 'button');
    clipEl.tabIndex = 0;
    clipEl.setAttribute('data-clip-id', clip.id);
    clipEl.setAttribute('data-module', clip.module);
    clipEl.setAttribute('data-label', labelText);
    clipEl.setAttribute('aria-pressed', key === state.selectedKey ? 'true' : 'false');
    clipEl.title = labelText + ' · ' + kindName(clip.kind) + ' · ' + timeText +
      (playable ? '（点击试听）' : '');
    clipEl.setAttribute('aria-label', labelText + '，' + kindName(clip.kind) + ' 片段，' + timeText);
    if (key === state.selectedKey) {
      clipEl.className += ' is-selected';
    }

    // 按 start/end 定位：left = start/duration，width = (end-start)/duration
    var leftPct = duration > 0 ? clamp((clip.start / duration) * 100, 0, 100) : 0;
    var widthPct = duration > 0
      ? clamp(((clip.end - clip.start) / duration) * 100, 0, 100 - leftPct)
      : 100;
    clipEl.style.left = leftPct.toFixed(3) + '%';
    clipEl.style.width = widthPct.toFixed(3) + '%';

    clipEl.appendChild(el('span', 'cn-clip-label', labelText));

    if (playable) {
      var playBtn = el('button', 'cn-play', '▶');
      playBtn.type = 'button';
      playBtn.title = '试听 / 暂停';
      playBtn.setAttribute('aria-label', '试听：' + labelText);
      playBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        selectClip(clip, clipEl);
        togglePlayback(clip);
      });
      clipEl.appendChild(playBtn);
      var progress = el('span', 'cn-clip-progress');
      progress.setAttribute('aria-hidden', 'true');
      clipEl.appendChild(progress);
    }

    clipEl.addEventListener('click', function (event) {
      if (event.target && event.target.closest && event.target.closest('.cn-play')) {
        return;
      }
      activateClip(clip, clipEl);
    });
    clipEl.addEventListener('keydown', function (event) {
      if (event.target !== clipEl) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        activateClip(clip, clipEl);
      }
    });

    state.clipEls[key] = clipEl;
    return clipEl;
  }

  function clearDropIndicators() {
    if (!state.root) {
      return;
    }
    var rows = state.root.querySelectorAll('.cn-track');
    for (var i = 0; i < rows.length; i += 1) {
      rows[i].classList.remove('is-drop-before');
      rows[i].classList.remove('is-drop-after');
      rows[i].classList.remove('is-dragging');
    }
  }

  function reorderTracks(order) {
    if (!state.data) {
      return;
    }
    var byModule = {};
    state.data.tracks.forEach(function (track) {
      byModule[String(track.module)] = track;
    });
    var next = [];
    order.forEach(function (moduleId) {
      var key = String(moduleId);
      if (byModule[key]) {
        next.push(byModule[key]);
        delete byModule[key];
      }
    });
    Object.keys(byModule).forEach(function (leftover) {
      next.push(byModule[leftover]);
    });
    state.data.tracks = next;
    renderTracks();
  }

  function postOrder(order) {
    var token = ++state.orderToken;
    var previous = state.savedOrder.slice();
    state.savedOrder = order.slice();
    saveOrder(order).then(function (data) {
      if (state.destroyed || token !== state.orderToken) {
        return;
      }
      var serverOrder = data && data.console && Array.isArray(data.console.order)
        ? data.console.order.map(String) : null;
      if (serverOrder && serverOrder.length) {
        var current = moduleOrder(state.data ? state.data.tracks : []);
        if (serverOrder.join('|') !== current.join('|')) {
          reorderTracks(serverOrder);
        }
        state.savedOrder = serverOrder;
      }
      notify('轨道顺序已保存', 'ok');
    }).catch(function (err) {
      if (state.destroyed || token !== state.orderToken) {
        return;
      }
      notify('保存轨道顺序失败：' + (err && err.message ? err.message : '未知错误'), 'error');
      state.savedOrder = previous;
      if (previous.length) {
        reorderTracks(previous);
      }
    });
  }

  function applyDrop(fromModule, target) {
    var data = state.data;
    if (!data) {
      return;
    }
    var moving = String(fromModule);
    if (target && String(target.module) === moving) {
      // 拖到自己身上：不处理
      clearDropIndicators();
      state.dragModule = '';
      state.dropTarget = null;
      return;
    }
    var order = moduleOrder(data.tracks);
    var from = order.indexOf(moving);
    if (from < 0) {
      clearDropIndicators();
      return;
    }
    order.splice(from, 1);
    if (!target || !target.module) {
      order.push(moving);
    } else {
      var index = order.indexOf(String(target.module));
      if (index < 0) {
        order.push(moving);
      } else {
        order.splice(target.before ? index : index + 1, 0, moving);
      }
    }
    clearDropIndicators();
    state.dragModule = '';
    state.dropTarget = null;
    if (moduleOrder(data.tracks).join('|') === order.join('|')) {
      return;
    }
    reorderTracks(order);
    postOrder(order);
  }

  function bindTrackDrag(row, track) {
    row.addEventListener('dragstart', function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('.cn-clip, .cn-play, .cn-track-open')) {
        event.preventDefault();
        return;
      }
      state.dragModule = String(track.module);
      state.dropTarget = null;
      row.classList.add('is-dragging');
      try {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(track.module));
      } catch (err) { /* ignore */ }
    });

    row.addEventListener('dragend', function () {
      state.dragModule = '';
      state.dropTarget = null;
      clearDropIndicators();
    });

    row.addEventListener('dragover', function (event) {
      if (!state.dragModule) {
        return;
      }
      event.preventDefault();
      try {
        event.dataTransfer.dropEffect = 'move';
      } catch (err) { /* ignore */ }
      var rect = row.getBoundingClientRect();
      var before = (event.clientY - rect.top) < (rect.height / 2);
      clearDropIndicators();
      row.classList.add(before ? 'is-drop-before' : 'is-drop-after');
      state.dropTarget = { module: String(track.module), before: before };
    });

    row.addEventListener('dragleave', function () {
      row.classList.remove('is-drop-before');
      row.classList.remove('is-drop-after');
    });

    row.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (!state.dragModule) {
        return;
      }
      var rect = row.getBoundingClientRect();
      var before = (event.clientY - rect.top) < (rect.height / 2);
      applyDrop(state.dragModule, { module: String(track.module), before: before });
    });
  }

  function buildTrack(track, duration) {
    var row = el('div', 'cn-track');
    row.setAttribute('role', 'listitem');
    row.setAttribute('data-module', track.module);
    row.draggable = true;

    var head = el('div', 'cn-track-head');
    var handle = el('span', 'cn-drag');
    handle.setAttribute('aria-hidden', 'true');
    handle.title = '拖动调整轨道顺序';
    head.appendChild(handle);

    var labelBtn = el('button', 'cn-track-open', track.label);
    labelBtn.type = 'button';
    labelBtn.title = '打开「' + track.label + '」插件';
    labelBtn.setAttribute('aria-label', '打开插件：' + track.label);
    labelBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      openModule(track.module);
    });
    head.appendChild(labelBtn);

    var badge = el('span', 'cn-kind ' + kindClass(track.kind), kindName(track.kind));
    badge.title = '片段类型：' + kindName(track.kind);
    head.appendChild(badge);
    row.appendChild(head);

    var lane = el('div', 'cn-lane');
    lane.setAttribute('role', 'group');
    lane.setAttribute('aria-label', track.label + ' 时间线');
    track.clips.forEach(function (clip) {
      lane.appendChild(buildClip(clip, duration));
    });
    row.appendChild(lane);

    bindTrackDrag(row, track);
    return row;
  }

  function restorePlayingVisual() {
    if (!state.playing) {
      return;
    }
    var clipEl = state.clipEls[state.playing.key];
    if (!clipEl) {
      stopAudio();
      return;
    }
    state.playing.el = clipEl;
    setPlayVisual(clipEl, !(state.audio && state.audio.paused));
    setClipProgress(clipEl, state.playing.pct || 0);
  }

  function renderTracks() {
    var body = state.refs.body;
    if (!body || !state.data) {
      return;
    }
    clear(body);
    var duration = state.data.duration || 0;
    body.appendChild(buildRuler(duration));

    var list = el('div', 'cn-tracks');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', '轨道时间线');

    state.data.tracks.forEach(function (track) {
      list.appendChild(buildTrack(track, duration));
    });
    body.appendChild(list);

    // 拖到轨道行之间的空白处 → 移到末尾
    list.addEventListener('dragover', function (event) {
      if (state.dragModule) {
        event.preventDefault();
      }
    });
    list.addEventListener('drop', function (event) {
      if (!state.dragModule) {
        return;
      }
      event.preventDefault();
      applyDrop(state.dragModule, null);
    });

    if (state.data.notes) {
      var notes = el('div', 'cn-notes', state.data.notes);
      notes.title = '控制台备注';
      body.appendChild(notes);
    }
    state.phase = 'tracks';
    restorePlayingVisual();
  }

  function renderEmpty() {
    var body = state.refs.body;
    clear(body);
    var box = el('div', 'cn-empty');
    box.appendChild(el('p', 'cn-empty-text', '这个项目还没有可编排的片段，去插件里创建'));
    box.appendChild(el('p', 'cn-empty-hint', '控制台会把插件里生成的片段聚合成一条时间线。'));
    body.appendChild(box);
    state.phase = 'empty';
  }

  function renderLoading() {
    var body = state.refs.body;
    clear(body);
    body.appendChild(el('div', 'cn-loading', '读取中…'));
    state.phase = 'loading';
  }

  function renderError(err) {
    var body = state.refs.body;
    clear(body);
    var box = el('div', 'cn-error');
    var message = (err && err.status === 401)
      ? '登录已过期，请刷新页面重新登录'
      : ('控制台读取失败：' + (err && err.message ? err.message : '未知错误'));
    box.appendChild(el('span', 'cn-error-text', message));
    var retry = el('button', 'cn-btn cn-btn--ghost', '重试');
    retry.type = 'button';
    retry.addEventListener('click', function () {
      load();
    });
    box.appendChild(retry);
    body.appendChild(box);
    state.phase = 'error';
    state.error = err || null;
    if (err && err.status === 401) {
      notify('登录已过期，请刷新页面重新登录', 'warn');
    }
  }

  function paintMetrics() {
    var refs = state.refs;
    var data = state.data;
    refs.bpm.textContent = data ? fmtBpm(data.transport.bpm) : '—';
    refs.duration.textContent = data ? fmtDuration(data.transport.duration) : '—';
    refs.clips.textContent = data ? String(data.transport.clips) : '—';
  }

  function setRefreshBusy(busy) {
    var btn = state.refs.refresh;
    if (!btn) {
      return;
    }
    btn.disabled = !!busy;
    btn.textContent = busy ? '刷新中…' : '刷新';
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function metric(label, valueEl, title) {
    var wrap = el('span', 'cn-metric');
    if (title) {
      wrap.title = title;
    }
    wrap.appendChild(el('span', 'cn-metric-label', label));
    wrap.appendChild(valueEl);
    return wrap;
  }

  function renderShell() {
    clear(state.root);
    var refs = state.refs;
    refs.bpm = el('b', 'cn-metric-value', '—');
    refs.duration = el('b', 'cn-metric-value', '—');
    refs.clips = el('b', 'cn-metric-value', '—');

    var head = el('div', 'cn-head');
    var left = el('div', 'cn-head-main');
    left.appendChild(el('span', 'cn-title', '控制台'));
    var transport = el('div', 'cn-transport');
    transport.appendChild(metric('BPM', refs.bpm, '速度（每分钟拍数）'));
    transport.appendChild(metric('时长', refs.duration, '时间线总时长'));
    transport.appendChild(metric('片段', refs.clips, '片段总数'));
    left.appendChild(transport);

    var actions = el('div', 'cn-head-actions');
    var refresh = el('button', 'cn-btn cn-refresh', '刷新');
    refresh.type = 'button';
    refresh.title = '重新读取控制台数据';
    refresh.setAttribute('aria-label', '刷新控制台');
    refresh.addEventListener('click', function () {
      if (state.loading) {
        return;
      }
      load();
    });
    refs.refresh = refresh;
    actions.appendChild(refresh);

    head.appendChild(left);
    head.appendChild(actions);

    refs.body = el('div', 'cn-body');
    state.root.appendChild(head);
    state.root.appendChild(refs.body);
  }

  // ================================================================ 加载

  function load() {
    if (!state.root) {
      return;
    }
    var token = ++state.token;
    state.loading = true;
    stopAudio();
    setRefreshBusy(true);
    renderLoading();
    fetchConsole().then(function (raw) {
      if (state.destroyed || token !== state.token) {
        return;
      }
      state.loading = false;
      state.data = normalize(raw);
      state.savedOrder = moduleOrder(state.data.tracks);
      paintMetrics();
      setRefreshBusy(false);
      if (!state.data.tracks.length) {
        renderEmpty();
      } else {
        renderTracks();
      }
    }).catch(function (err) {
      if (state.destroyed || token !== state.token) {
        return;
      }
      state.loading = false;
      state.data = null;
      paintMetrics();
      setRefreshBusy(false);
      renderError(err);
    });
  }

  function onConsoleRefresh() {
    if (!state.root || state.loading) {
      return;
    }
    load();
  }

  function openModule(moduleId) {
    var ctx = state.ctx;
    if (!ctx || typeof ctx.openModule !== 'function') {
      return;
    }
    try {
      ctx.openModule(String(moduleId));
    } catch (err) { /* 打开失败不影响时间线 */ }
  }

  // ================================================================ 对外接口

  function render(container, ctx) {
    if (!container || container.nodeType !== 1) {
      return null;
    }
    destroy();
    state.destroyed = false;
    state.container = container;
    state.ctx = (ctx && typeof ctx === 'object') ? ctx : {};
    ensureStyles();

    // 清掉同一容器里残留的旧控制台（避免重复渲染）
    var stale = container.querySelectorAll('[data-cn-root]');
    for (var i = 0; i < stale.length; i += 1) {
      if (stale[i].parentNode === container) {
        container.removeChild(stale[i]);
      }
    }

    state.root = el('div', 'cn-console');
    state.root.setAttribute('data-cn-root', '1');
    state.root.setAttribute('role', 'region');
    state.root.setAttribute('aria-label', '控制台时间线');
    container.appendChild(state.root);

    document.addEventListener('studio:console-refresh', onConsoleRefresh);
    renderShell();
    load();
    return state.root;
  }

  function destroy() {
    state.token += 1;
    state.destroyed = true;
    document.removeEventListener('studio:console-refresh', onConsoleRefresh);
    stopAudio();
    clearDropIndicators();
    if (state.root && state.root.parentNode) {
      state.root.parentNode.removeChild(state.root);
    }
    if (state.container) {
      var leftovers = state.container.querySelectorAll('[data-cn-root]');
      for (var i = 0; i < leftovers.length; i += 1) {
        if (leftovers[i].parentNode === state.container) {
          state.container.removeChild(leftovers[i]);
        }
      }
    }
    state.container = null;
    state.ctx = null;
    state.root = null;
    state.refs = {};
    state.data = null;
    state.phase = 'idle';
    state.error = null;
    state.loading = false;
    state.selectedKey = '';
    state.clipEls = {};
    state.playing = null;
    state.audio = null;
    state.dragModule = '';
    state.dropTarget = null;
    state.orderToken += 1;
    state.savedOrder = [];
  }

  window.StudioConsole = {
    render: render,
    destroy: destroy
  };
}());
