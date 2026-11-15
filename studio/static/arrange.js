/*!
 * 工作室 · 编曲台（歌曲轨）
 * © 2026 贺嘉（HEHEz53 / Hopzz）
 *
 * 把各插件 / 各项目的片段拖进一条「歌曲轨」，手动排成一首歌。
 * - 素材池：本项目 + 合并来源项目的所有片段（后端 /clips 已聚合）
 * - 拖拽：从素材池拖到时间轴、或拖动已有片段改位置
 * - 试听：WebAudio 现场合成 MIDI 音符，音频片段按位置播放
 * - 持久化：/api/projects/{id}/arrangement
 */
(function () {
  'use strict';

  var state = null;

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'style') node.setAttribute('style', value);
        else if (key.indexOf('on') === 0 && typeof value === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else node.setAttribute(key, value);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function uid(prefix) {
    return (prefix || 'a') + '-' + Math.random().toString(36).slice(2, 8);
  }

  function fmtTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function api(path, options) {
    return fetch(path, Object.assign({
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }
    }, options || {})).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.ok === false) {
          var detail = data && (data.detail || data.error);
          throw new Error(detail || ('HTTP ' + res.status));
        }
        return data;
      });
    });
  }

  // ---------------------------------------------------------------- 渲染

  function render(container, ctx) {
    destroy();
    var project = ctx.project;
    if (!project) {
      container.appendChild(h('div', { class: 'ag-empty', text: '先打开一个项目。' }));
      return;
    }

    state = {
      container: container,
      ctx: ctx,
      projectId: project.id,
      clips: [],
      items: [],
      selected: '',
      bpm: 120,
      pxPerSec: 42,
      snap: true,
      playing: false,
      audioCtx: null,
      nodes: [],
      timers: [],
      audioEls: [],
      raf: 0,
      startAt: 0,
      saveTimer: 0,
      showPool: true,
      lanes: 4,
      hoverTime: 0
    };

    var root = h('div', { class: 'ag' });
    state.root = root;
    container.appendChild(root);

    state.headEl = h('div', { class: 'ag-head' });
    state.poolEl = h('aside', { class: 'ag-pool' });
    state.laneEl = h('div', { class: 'ag-lane' });
    state.statusEl = h('span', { class: 'ag-status', text: '' });

    root.appendChild(state.headEl);
    root.appendChild(h('div', { class: 'ag-body' }, [state.poolEl, state.laneEl]));

    buildHead();
    load();
  }

  function buildHead() {
    var head = state.headEl;
    head.textContent = '';

    var title = h('div', { class: 'ag-title' }, [
      h('strong', { text: '编曲' }),
      h('span', { class: 'ag-sub', text: '把片段拖进歌曲轨，手动排歌' })
    ]);

    var bpmBox = h('label', { class: 'ag-field' }, [
      h('span', { text: 'BPM' }),
      h('input', {
        class: 'ag-input', type: 'number', min: '40', max: '240', step: '1', value: String(state.bpm),
        oninput: function (event) {
          var value = parseInt(event.target.value, 10);
          if (value >= 40 && value <= 240) { state.bpm = value; paintLane(); }
        }
      })
    ]);

    var snapBox = h('label', { class: 'ag-check' }, [
      h('input', {
        type: 'checkbox', checked: state.snap ? 'checked' : null,
        onchange: function (event) { state.snap = event.target.checked; }
      }),
      h('span', { text: '吸附到拍' })
    ]);

    var zoomOut = h('button', { class: 'ag-btn', type: 'button', title: '缩小', text: '−', onclick: function () { zoom(-0.25); } });
    var zoomIn = h('button', { class: 'ag-btn', type: 'button', title: '放大', text: '＋', onclick: function () { zoom(0.25); } });

    var playBtn = h('button', { class: 'ag-btn ag-btn--primary', type: 'button', 'data-act': 'play', text: '▶ 试听', onclick: togglePlay });
    var stopBtn = h('button', { class: 'ag-btn', type: 'button', text: '■ 停止', onclick: stopPlayback });
    var clearBtn = h('button', { class: 'ag-btn', type: 'button', text: '清空', onclick: clearAll });

    var poolToggle = h('button', { class: 'ag-btn ag-btn--ghost', type: 'button', text: '素材池', onclick: function () {
      state.showPool = !state.showPool;
      state.poolEl.style.display = state.showPool ? '' : 'none';
    } });

    head.appendChild(title);
    head.appendChild(h('div', { class: 'ag-head-actions' }, [bpmBox, snapBox, zoomOut, zoomIn, poolToggle, playBtn, stopBtn, clearBtn, state.statusEl]));
  }

  function zoom(delta) {
    state.pxPerSec = Math.max(14, Math.min(160, Math.round(state.pxPerSec * (1 + delta))));
    paintLane();
  }

  function load() {
    state.poolEl.textContent = '';
    state.poolEl.appendChild(h('p', { class: 'ag-hint', text: '读取片段…' }));
    api('/api/projects/' + encodeURIComponent(state.projectId) + '/clips')
      .then(function (data) {
        state.clips = data.clips || [];
        state.items = (data.arrangement || []).map(function (item) { return Object.assign({}, item); });
        if (data.bpm) state.bpm = data.bpm;
        buildHead();
        paintPool();
        paintLane();
        setStatus('已载入 ' + state.clips.length + ' 个片段');
      })
      .catch(function (err) {
        state.poolEl.textContent = '';
        state.poolEl.appendChild(h('p', { class: 'ag-hint', text: '片段读取失败：' + err.message }));
      });
  }

  // ---------------------------------------------------------------- 素材池

  function clipByKey(key) {
    for (var i = 0; i < state.clips.length; i += 1) {
      if (state.clips[i].key === key) return state.clips[i];
    }
    return null;
  }

  function paintPool() {
    var pool = state.poolEl;
    pool.textContent = '';
    if (!state.clips.length) {
      pool.appendChild(h('p', { class: 'ag-hint', text: '这个项目还没有可编排的片段。去钢琴卷帘写点东西，或合并几个项目再回来。' }));
      return;
    }

    var groups = {};
    state.clips.forEach(function (clip) {
      var key = clip.source.id + '|' + clip.source.name;
      (groups[key] = groups[key] || []).push(clip);
    });

    Object.keys(groups).forEach(function (key) {
      var list = groups[key];
      var name = list[0].source.name;
      var isSelf = list[0].source.id === state.projectId;
      pool.appendChild(h('div', { class: 'ag-group-name' }, [
        h('span', { text: name }),
        h('em', { text: isSelf ? '本项目' : '合并来源' })
      ]));
      list.forEach(function (clip) {
        var chip = h('div', {
          class: 'ag-chip ag-kind--' + clip.kind,
          draggable: 'true',
          title: clip.label + ' · ' + clip.duration.toFixed(1) + 's（拖到右侧歌曲轨）',
          'data-key': clip.key
        }, [
          h('span', { class: 'ag-chip-icon', text: kindIcon(clip.kind) }),
          h('span', { class: 'ag-chip-label', text: clip.label }),
          h('span', { class: 'ag-chip-dur', text: clip.duration ? clip.duration.toFixed(1) + 's' : '—' })
        ]);
        chip.addEventListener('dragstart', function (event) {
          event.dataTransfer.setData('text/ag-clip', clip.key);
          event.dataTransfer.effectAllowed = 'copy';
          chip.classList.add('is-dragging');
        });
        chip.addEventListener('dragend', function () { chip.classList.remove('is-dragging'); });
        chip.addEventListener('dblclick', function () { addClip(clip, currentPlayheadOr(0)); });
        pool.appendChild(chip);
      });
    });
  }

  function kindIcon(kind) {
    return { midi: '♪', section: '▤', audio: '◍', delivery: '★', shot: '▢', event: '◇' }[kind] || '◇';
  }

  // ---------------------------------------------------------------- 歌曲轨

  function snapSeconds() {
    return state.snap ? 60 / state.bpm : 0.05;
  }

  function snapValue(seconds) {
    var step = snapSeconds();
    if (!step) return Math.max(0, seconds);
    return Math.round(seconds / step) * step;
  }

  function totalSeconds() {
    var end = 16;
    state.items.forEach(function (item) {
      end = Math.max(end, Number(item.start || 0) + Number(item.duration || 0));
    });
    return end + 8;
  }

  function paintLane() {
    var lane = state.laneEl;
    lane.textContent = '';

    var seconds = totalSeconds();
    var width = Math.max(720, seconds * state.pxPerSec);

    // 标尺
    var ruler = h('div', { class: 'ag-ruler', style: 'width:' + width + 'px' });
    var beat = 60 / state.bpm;
    var stepSec = state.pxPerSec > 60 ? beat : beat * 2;
    for (var t = 0; t <= seconds; t += stepSec) {
      var tick = h('div', { class: 'ag-tick', style: 'left:' + (t * state.pxPerSec) + 'px' }, [
        h('span', { text: t % (beat * 4) < 0.01 ? fmtTime(t) : '' })
      ]);
      ruler.appendChild(tick);
    }

    var laneHeight = 56;
    var laneTop = 30;
    var canvasHeight = laneTop + state.lanes * laneHeight + 12;
    var rows = [];
    for (var laneIndex = 0; laneIndex < state.lanes; laneIndex += 1) {
      rows.push(h('div', {
        class: 'ag-track',
        'data-lane': String(laneIndex),
        style: 'top:' + (laneTop + laneIndex * laneHeight) + 'px',
        ondragover: function (event) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          var rect = event.currentTarget.getBoundingClientRect();
          var at = snapValue(Math.max(0, (event.clientX - rect.left) / state.pxPerSec));
          state.hoverTime = at;
          ghost.style.display = 'block';
          ghost.style.left = (at * state.pxPerSec) + 'px';
          ghost.style.top = (event.currentTarget.offsetTop + 6) + 'px';
          ghost.style.height = (laneHeight - 14) + 'px';
          ghost.dataset.lane = event.currentTarget.getAttribute('data-lane');
        },
        ondragleave: function () { ghost.style.display = 'none'; },
        ondrop: function (event) {
          event.preventDefault();
          ghost.style.display = 'none';
          var rect = event.currentTarget.getBoundingClientRect();
          var at = snapValue(Math.max(0, (event.clientX - rect.left) / state.pxPerSec));
          var laneRow = parseInt(event.currentTarget.getAttribute('data-lane'), 10) || 0;

          // 移动已有片段
          var movingId = event.dataTransfer.getData('text/ag-move');
          if (movingId) {
            state.items.forEach(function (item) {
              if (item.id !== movingId) return;
              item.start = Math.max(0, Math.round(at * 1000) / 1000);
              item.lane = laneRow;
            });
            state.selected = movingId;
            paintLane();
            scheduleSave();
            return;
          }

          // 从素材池拖入
          var clip = clipByKey(event.dataTransfer.getData('text/ag-clip'));
          if (!clip) return;
          addClip(clip, at, laneRow);
        }
      }));
    }

    var scroll = h('div', { class: 'ag-scroll' }, [
      h('div', { class: 'ag-canvas', style: 'width:' + width + 'px;height:' + canvasHeight + 'px' }, [ruler].concat(rows).concat([ghost]))
    ]);
    lane.appendChild(scroll);

    var stack = scroll.querySelector('.ag-canvas');
    state.items.forEach(function (item) { stack.appendChild(buildItemNode(item, laneHeight, laneTop)); });

    // 播放头
    state.playheadEl = h('div', { class: 'ag-playhead', style: 'left:0px' });
    scroll.querySelector('.ag-canvas').appendChild(state.playheadEl);

    if (!state.items.length) {
      track.appendChild(h('div', { class: 'ag-track-hint', text: '把左边的片段拖到这里 →' }));
    }
  }

  var ghost = h('div', { class: 'ag-ghost', style: 'display:none' });

  function buildItemNode(item, laneHeight, laneTop) {
    var left = Number(item.start || 0) * state.pxPerSec;
    var width = Math.max(24, Number(item.duration || 1) * state.pxPerSec);
    var rowTop = (laneTop || 30) + (Number(item.lane || 0) * (laneHeight || 56)) + 8;
    var node = h('div', {
      class: 'ag-item ag-kind--' + (item.kind || 'midi') + (item.id === state.selected ? ' is-selected' : ''),
      style: 'left:' + left + 'px;width:' + width + 'px;top:' + rowTop + 'px',
      'data-id': item.id,
      draggable: 'true',
      title: item.label + ' · ' + fmtTime(item.start) + ' → ' + fmtTime(Number(item.start || 0) + Number(item.duration || 0))
    }, [
      h('span', { class: 'ag-item-label', text: item.label }),
      h('span', { class: 'ag-item-handle', 'data-role': 'resize' })
    ]);

    node.addEventListener('dragstart', function (event) {
      event.dataTransfer.setData('text/ag-move', item.id);
      event.dataTransfer.effectAllowed = 'move';
      node.classList.add('is-dragging');
    });
    node.addEventListener('dragend', function () { node.classList.remove('is-dragging'); });
    node.addEventListener('dragend', function () { node.classList.remove('is-dragging'); });
    node.addEventListener('click', function (event) {
      event.stopPropagation();
      state.selected = item.id;
      paintLane();
    });
    node.addEventListener('dblclick', function () { removeItem(item.id); });

    // 拖右侧改长度
    var handle = node.querySelector('.ag-item-handle');
    handle.addEventListener('mousedown', function (event) {
      event.preventDefault();
      event.stopPropagation();
      var startX = event.clientX;
      var baseWidth = width;
      function onMove(moveEvent) {
        var next = Math.max(0.25, (baseWidth + (moveEvent.clientX - startX)) / state.pxPerSec);
        item.duration = Math.round(next * 100) / 100;
        node.style.width = Math.max(24, item.duration * state.pxPerSec) + 'px';
      }
      function onUp() {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        scheduleSave();
        paintLane();
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });

    return node;
  }

  function currentPlayheadOr(fallback) {
    return fallback;
  }

  function addClip(clip, at, lane) {
    var duration = clip.duration > 0 ? clip.duration : 8;
    var item = {
      id: uid('it'),
      key: clip.key,
      sourceId: clip.source.id,
      module: clip.module,
      clipId: clip.id,
      label: clip.label,
      kind: clip.kind,
      lane: Math.max(0, Math.min(state.lanes - 1, parseInt(lane, 10) || 0)),
      start: Math.max(0, Math.round(at * 1000) / 1000),
      duration: Math.round(Math.min(duration, 600) * 1000) / 1000
    };
    state.items.push(item);
    state.selected = item.id;
    paintLane();
    scheduleSave();
    setStatus('加入：' + clip.label);
  }

  function removeItem(id) {
    state.items = state.items.filter(function (item) { return item.id !== id; });
    paintLane();
    scheduleSave();
  }

  function clearAll() {
    if (!state.items.length) return;
    if (!window.confirm('清空歌曲轨上的所有片段？（不会删除插件里的原始数据）')) return;
    state.items = [];
    paintLane();
    scheduleSave();
  }

  function scheduleSave() {
    state.statusEl.textContent = '保存中…';
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      api('/api/projects/' + encodeURIComponent(state.projectId) + '/arrangement', {
        method: 'POST',
        body: JSON.stringify({ items: state.items, bpm: state.bpm })
      }).then(function () {
        setStatus('已保存 · ' + state.items.length + ' 个片段');
      }).catch(function (err) {
        setStatus('保存失败：' + err.message);
      });
    }, 500);
  }

  function setStatus(text) {
    if (state && state.statusEl) state.statusEl.textContent = text;
  }

  // ---------------------------------------------------------------- 试听（WebAudio）

  function ensureCtx() {
    if (!state.audioCtx) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new Ctor();
      state.master = state.audioCtx.createGain();
      state.master.gain.value = 0.22;
      state.master.connect(state.audioCtx.destination);
    }
    return state.audioCtx;
  }

  function noteFreq(pitch) {
    return 440 * Math.pow(2, (pitch - 69) / 12);
  }

  function scheduleMidi(clip, item, t0) {
    if (!clip.notes || !clip.notes.length) return;
    var unit = (60 / state.bpm) / 4;   // 1 格 = 1/4 拍
    var ctxAudio = state.audioCtx;
    clip.notes.forEach(function (note) {
      var when = Number(item.start) + Number(note.start || 0) * unit;
      var dur = Math.max(0.06, Number(note.len || 1) * unit * 0.92);
      var osc = ctxAudio.createOscillator();
      var gain = ctxAudio.createGain();
      osc.type = 'triangle';
      osc.frequency.value = noteFreq(Number(note.pitch || 60));
      var startAt = t0 + when;
      var vel = Math.min(1, Math.max(0.15, Number(note.vel || 100) / 127));
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.5 * vel, startAt + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
      osc.connect(gain);
      gain.connect(state.master);
      osc.start(startAt);
      osc.stop(startAt + dur + 0.05);
      state.nodes.push(osc, gain);
    });
  }

  function scheduleAudio(clip, item, t0) {
    var path = clip.path;
    if (!path) return;
    var url = '/api/projects/' + encodeURIComponent(clip.source.id) + '/file?path=' + encodeURIComponent(path);
    var audio = new Audio(url);
    audio.preload = 'auto';
    state.audioEls.push(audio);
    var delay = Math.max(0, item.start * 1000);
    var stopAfter = Math.max(0.3, item.duration);
    state.timers.push(setTimeout(function () {
      audio.currentTime = 0;
      audio.play().catch(function () { /* 需要用户手势或文件不支持 */ });
    }, delay));
    state.timers.push(setTimeout(function () {
      try { audio.pause(); } catch (err) { /* ignore */ }
    }, delay + stopAfter * 1000));
  }

  function togglePlay() {
    if (state.playing) { stopPlayback(); return; }
    if (!state.items.length) { setStatus('歌曲轨是空的，先拖几个片段进来'); return; }

    var ctxAudio = ensureCtx();
    if (ctxAudio.state === 'suspended') ctxAudio.resume();
    state.playing = true;
    state.nodes = [];
    state.timers = [];
    state.audioEls = [];

    var t0 = ctxAudio.currentTime + 0.12;
    state.startAt = t0;

    state.items.forEach(function (item) {
      var clip = clipByKey(item.key);
      if (!clip) {
        // 合并来源的片段可能在池里换了 key，用 module/clipId 兜底
        clip = findClipFallback(item);
      }
      if (!clip) return;
      if (clip.kind === 'midi') scheduleMidi(clip, item, t0);
      else scheduleAudio(clip, item, t0);
    });

    var playBtn = state.headEl.querySelector('[data-act="play"]');
    if (playBtn) { playBtn.textContent = '❚❚ 暂停'; }
    setStatus('播放中…');
    tick();
  }

  function findClipFallback(item) {
    for (var i = 0; i < state.clips.length; i += 1) {
      var clip = state.clips[i];
      if (clip.source.id === item.sourceId && clip.module === item.module && clip.id === item.clipId) return clip;
    }
    return null;
  }

  function tick() {
    if (!state.playing) return;
    var ctxAudio = state.audioCtx;
    var now = ctxAudio.currentTime - state.startAt;
    if (now < 0) now = 0;
    if (state.playheadEl) {
      state.playheadEl.style.left = (now * state.pxPerSec) + 'px';
    }
    var end = 0;
    state.items.forEach(function (item) { end = Math.max(end, Number(item.start) + Number(item.duration)); });
    if (now > end + 1.2) { stopPlayback(); return; }
    state.raf = requestAnimationFrame(tick);
  }

  function stopPlayback() {
    if (!state) return;
    state.playing = false;
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
    state.timers.forEach(function (id) { clearTimeout(id); });
    state.timers = [];
    state.audioEls.forEach(function (audio) {
      try { audio.pause(); audio.src = ''; } catch (err) { /* ignore */ }
    });
    state.audioEls = [];
    state.nodes.forEach(function (node) {
      try { if (node.stop) node.stop(); } catch (err) { /* ignore */ }
      try { node.disconnect(); } catch (err) { /* ignore */ }
    });
    state.nodes = [];
    if (state.playheadEl) state.playheadEl.style.left = '0px';
    var playBtn = state.headEl.querySelector('[data-act="play"]');
    if (playBtn) playBtn.textContent = '▶ 试听';
    setStatus('已停止');
  }

  function destroy() {
    if (!state) return;
    stopPlayback();
    if (state.audioCtx) {
      try { state.audioCtx.close(); } catch (err) { /* ignore */ }
    }
    state = null;
  }

  // 键盘：Delete 删除选中片段
  document.addEventListener('keydown', function (event) {
    if (!state || !state.selected) return;
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    var tag = (event.target && event.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    event.preventDefault();
    removeItem(state.selected);
    state.selected = '';
  });

  window.StudioArrange = { render: render, destroy: destroy };
})();
