/* ============================================================
   studio.hopzz.top — 工作台面板组（panels.js）

   对外接口（全部挂在 window.StudioPanels）：
     renderPublish(container, ctx)   发布管理
     renderSystem(container, ctx)    系统状态（只读）
     renderMerge(container, ctx)     AI 合并项目
     renderRepo(container, ctx)      项目仓库树 + 预览

   ctx = { project: 项目对象或 null, toast(msg, level), openProject(projectId) }

   约定：
   - 原生 JS（var/function），无第三方依赖
   - 所有类名 .wb- 前缀，样式在同目录 panels.css
   - 同源 fetch 自动带 cookie；401 静默返回（外层的登录态由 app.js 处理）
   - 请求错误用 ctx.toast 提示；所有文本用 textContent，不拼 HTML
   ============================================================ */
(function () {
  'use strict';

  if (window.StudioPanels && typeof window.StudioPanels.renderPublish === 'function') {
    return;
  }

  // ================================================================ DOM 工具

  function clear(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  }

  function applyProps(el, props) {
    if (!props) return;
    Object.keys(props).forEach(function (key) {
      var value = props[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'class') {
        el.className = String(value);
        return;
      }
      if (key === 'text') {
        el.textContent = String(value);
        return;
      }
      if (key === 'dataset') {
        Object.keys(value).forEach(function (dataKey) {
          el.dataset[dataKey] = String(value[dataKey]);
        });
        return;
      }
      if (key === 'style') {
        if (typeof value === 'string') {
          el.setAttribute('style', value);
        } else {
          Object.keys(value).forEach(function (styleKey) {
            el.style[styleKey] = String(value[styleKey]);
          });
        }
        return;
      }
      if (key.length > 2 && key.slice(0, 2) === 'on' && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
        return;
      }
      if (key === 'value' || key === 'checked' || key === 'disabled' ||
          key === 'selected' || key === 'download') {
        el[key] = value;
        return;
      }
      el.setAttribute(key, value === true ? '' : String(value));
    });
  }

  function appendAll(el, children) {
    children.forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      if (Array.isArray(child)) {
        appendAll(el, child);
        return;
      }
      if (child instanceof Node) {
        el.appendChild(child);
        return;
      }
      el.appendChild(document.createTextNode(String(child)));
    });
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    applyProps(el, props);
    appendAll(el, Array.prototype.slice.call(arguments, 2));
    return el;
  }

  function setText(el, text) {
    if (el) el.textContent = text === null || text === undefined ? '' : String(text);
  }

  function btn(label, cls, onClick, title) {
    var el = h('button', {
      class: 'wb-btn ' + (cls || ''),
      type: 'button',
      text: label,
      title: title || label,
      'aria-label': title || label
    });
    if (onClick) el.addEventListener('click', onClick);
    return el;
  }

  function field(labelText, control, hint) {
    var box = h('label', { class: 'wb-field' },
      h('span', { class: 'wb-field-label', text: labelText }),
      control
    );
    if (hint) box.appendChild(h('span', { class: 'wb-hint', text: hint }));
    return box;
  }

  function emptyEl(icon, text) {
    return h('div', { class: 'wb-empty' },
      h('span', { class: 'wb-empty-icon', text: icon || '◇' }),
      h('span', { text: text })
    );
  }

  function loadingEl(text) {
    return h('div', { class: 'wb-loading', text: text || '加载中…' });
  }

  function selectEl(options, value, ariaLabel) {
    var select = h('select', { class: 'wb-select', 'aria-label': ariaLabel || '选择' });
    options.forEach(function (option) {
      select.appendChild(h('option', { value: option.value, text: option.label }));
    });
    select.value = String(value === undefined || value === null ? '' : value);
    return select;
  }

  function inputEl(props, value) {
    var input = h('input', Object.assign({ class: 'wb-input' }, props || {}));
    if (value !== undefined && value !== null) input.value = String(value);
    return input;
  }

  // ================================================================ 格式化

  function pad2(num) {
    return num < 10 ? '0' + num : String(num);
  }

  function fmtDateTime(value) {
    if (!value) return '—';
    var date = new Date(value);
    if (isNaN(date.getTime())) return String(value);
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
      ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  function fmtSize(bytes) {
    var num = Number(bytes);
    if (!isFinite(num) || num <= 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var index = 0;
    while (num >= 1024 && index < units.length - 1) {
      num = num / 1024;
      index += 1;
    }
    return (index === 0 ? String(Math.round(num)) : num.toFixed(1)) + ' ' + units[index];
  }

  var IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.bmp', '.svg', '.ico'];
  var AUDIO_EXT = ['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus', '.mid', '.midi'];
  var VIDEO_EXT = ['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.avi'];
  var TEXT_EXT = ['.txt', '.md', '.markdown', '.json', '.yaml', '.yml', '.csv', '.log', '.py',
    '.js', '.ts', '.css', '.html', '.c', '.h', '.cpp', '.java', '.sh', '.ini', '.toml',
    '.xml', '.srt', '.lrc'];

  function extOf(name) {
    var str = String(name || '');
    var index = str.lastIndexOf('.');
    return index < 0 ? '' : str.slice(index).toLowerCase();
  }

  function kindOf(name, hint) {
    if (hint && hint !== 'file' && hint !== 'dir') return String(hint);
    var ext = extOf(name);
    if (IMAGE_EXT.indexOf(ext) >= 0) return 'image';
    if (AUDIO_EXT.indexOf(ext) >= 0) return 'audio';
    if (VIDEO_EXT.indexOf(ext) >= 0) return 'video';
    if (TEXT_EXT.indexOf(ext) >= 0) return 'text';
    return 'file';
  }

  var KIND_ICON = {
    image: '▧',
    audio: '♫',
    video: '▶',
    text: '≡',
    file: '•',
    dir: '▸'
  };

  function kindLabel(kind) {
    var labels = {
      '作品': '作品',
      work: '作品',
      '文件': '文件',
      file: '文件',
      '链接': '链接',
      link: '链接',
      '文本': '文本',
      text: '文本',
      '合集': '合集',
      collection: '合集',
      '其他': '其他',
      other: '其他',
      mixed: '其他'
    };
    var key = String(kind || '').trim();
    return labels[key] || (key || '其他');
  }

  // 只允许安全协议/站内相对路径当作链接，避免 javascript: 之类
  function safeHref(url) {
    var raw = String(url || '').trim();
    if (!raw) return '';
    if (/^(https?:\/\/|mailto:)/i.test(raw)) return raw;
    if (raw.charAt(0) === '/') return raw;
    return '';
  }

  // ================================================================ 网络

  function responseErrorMessage(data, response) {
    if (data && typeof data === 'object') {
      if (typeof data.error === 'string' && data.error) return data.error;
      if (typeof data.detail === 'string' && data.detail) return data.detail;
      if (Array.isArray(data.detail) && data.detail.length) {
        return data.detail.map(function (item) {
          return (item && (item.msg || item.message)) || '';
        }).filter(Boolean).join('；') || '请求失败';
      }
    }
    return '请求失败（' + (response && response.status ? response.status : '?') + '）';
  }

  function request(url, options) {
    var opts = Object.assign({ credentials: 'same-origin' }, options || {});
    return fetch(url, opts).then(function (response) {
      if (response.status === 401) return null; // 401 静默：登录态由外层处理
      return response.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (err) {
          data = text ? { text: text } : null;
        }
        if (!response.ok) {
          throw new Error(responseErrorMessage(data, response));
        }
        return data || {};
      });
    }).catch(function (err) {
      if (err && err.name === 'TypeError') throw new Error('网络连接失败');
      throw err;
    });
  }

  function getJson(url) {
    return request(url, { method: 'GET' });
  }

  function sendJson(method, url, body) {
    return request(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
  }

  function uploadFiles(url, files) {
    var form = new FormData();
    files.forEach(function (file) {
      form.append('files', file, file.name);
    });
    return request(url, { method: 'POST', body: form });
  }

  function fetchText(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (response) {
      if (response.status === 401) return null;
      if (!response.ok) throw new Error('读取失败（' + response.status + '）');
      return response.text();
    });
  }

  function notify(ctx, message, level) {
    if (!message) return;
    try {
      if (ctx && typeof ctx.toast === 'function') {
        ctx.toast(String(message), level || 'info');
        return;
      }
    } catch (err) { /* ignore */ }
  }

  function notifyError(ctx, err, prefix) {
    var message = err && err.message ? err.message : String(err || '未知错误');
    notify(ctx, (prefix || '操作失败') + '：' + message, 'error');
  }

  function fileUrl(projectId, path, download) {
    var url = '/api/projects/' + encodeURIComponent(projectId) + '/file?path=' + encodeURIComponent(path);
    if (download) url += '&download=1';
    return url;
  }

  function publishRawUrl(entryId, path) {
    return '/api/publish/' + encodeURIComponent(entryId) + '/raw?path=' + encodeURIComponent(path);
  }

  // ================================================================ 1. 发布

  var PUBLISH_KINDS = [
    { value: '作品', label: '作品' },
    { value: '文件', label: '文件' },
    { value: '链接', label: '链接' },
    { value: '文本', label: '文本' },
    { value: '合集', label: '合集' },
    { value: '其他', label: '其他' }
  ];

  function renderPublish(container, ctx) {
    clear(container);
    var state = { entries: [], editing: null, busy: false };
    var root = h('div', { class: 'wb-panel wb-publish' });

    var countEl = h('span', { class: 'wb-sub', text: '' });
    var formHost = h('div', { class: 'wb-pub-form-host' });
    var listHost = h('div', { class: 'wb-pub-list' });
    var refreshBtn = btn('刷新', '', function () { load(); });
    var newBtn = btn('＋ 新建发布', 'wb-btn--primary', function () { openForm(null); });

    root.appendChild(h('div', { class: 'wb-head' },
      h('h2', { class: 'wb-title', text: '发布' }),
      countEl,
      h('div', { class: 'wb-actions' }, refreshBtn, newBtn)
    ));
    root.appendChild(h('p', { class: 'wb-hint', text: '发布内容没有必填项：标题留空会显示为「未命名」。' }));
    root.appendChild(formHost);
    root.appendChild(listHost);
    container.appendChild(root);

    function setCount() {
      setText(countEl, state.entries.length ? state.entries.length + ' 条 · 最新在前' : '');
    }

    function load() {
      clear(listHost);
      listHost.appendChild(loadingEl('加载发布列表…'));
      getJson('/api/publish').then(function (data) {
        if (!data) return; // 401 静默
        state.entries = Array.isArray(data.entries) ? data.entries : [];
        renderList();
        setCount();
      }).catch(function (err) {
        clear(listHost);
        listHost.appendChild(emptyEl('!', '发布列表加载失败：' + (err && err.message ? err.message : '未知错误')));
        notifyError(ctx, err, '发布列表加载失败');
      });
    }

    function renderList() {
      clear(listHost);
      if (!state.entries.length) {
        listHost.appendChild(emptyEl('◇', '还没有发布内容，点「新建发布」记录第一个作品。'));
        return;
      }
      state.entries.forEach(function (entry) {
        listHost.appendChild(buildCard(entry));
      });
    }

    function buildCard(entry) {
      var card = h('article', { class: 'wb-pub-card', 'data-id': String(entry.id || '') });
      var previewHost = h('div', { class: 'wb-pub-preview' });
      previewHost.hidden = true;

      card.appendChild(h('div', { class: 'wb-pub-card-head' },
        h('h3', { class: 'wb-pub-name', text: entry.title || '未命名' }),
        h('span', { class: 'wb-badge wb-badge--accent', text: kindLabel(entry.kind) }),
        entry.visible === false
          ? h('span', { class: 'wb-badge', text: '隐藏' })
          : h('span', { class: 'wb-badge wb-badge--ok', text: '可见' })
      ));

      card.appendChild(h('div', { class: 'wb-pub-meta' },
        h('span', { class: 'wb-pub-meta-time', text: '创建 ' + fmtDateTime(entry.createdAt) }),
        h('span', { text: '·' }),
        h('span', { class: 'wb-pub-meta-time', text: '更新 ' + fmtDateTime(entry.updatedAt) })
      ));

      if (entry.summary) {
        card.appendChild(h('p', { class: 'wb-pub-summary', text: entry.summary }));
      }
      if (entry.body) {
        var bodyText = String(entry.body);
        card.appendChild(h('pre', {
          class: 'wb-pub-body',
          text: bodyText.length > 600 ? bodyText.slice(0, 600) + '…' : bodyText
        }));
      }

      var tags = Array.isArray(entry.tags) ? entry.tags : [];
      if (tags.length) {
        var tagRow = h('div', { class: 'wb-pub-tags' });
        tags.forEach(function (tag) {
          tagRow.appendChild(h('span', { class: 'wb-chip', text: String(tag) }));
        });
        card.appendChild(tagRow);
      }

      var links = Array.isArray(entry.links) ? entry.links : [];
      if (links.length) {
        var linkList = h('ul', { class: 'wb-pub-links-view' });
        links.forEach(function (link) {
          var href = safeHref(link && link.url);
          var label = (link && link.label) || (link && link.url) || '';
          var item = h('li', { class: 'wb-pub-link' });
          if (href) {
            item.appendChild(h('a', {
              class: 'wb-pub-link',
              href: href,
              target: '_blank',
              rel: 'noopener noreferrer',
              text: label
            }));
          } else {
            item.appendChild(h('span', { class: 'wb-pub-link-label', text: label }));
          }
          if (link && link.url && label !== link.url) {
            item.appendChild(h('span', { class: 'wb-pub-link-label', text: link.url }));
          }
          linkList.appendChild(item);
        });
        card.appendChild(linkList);
      }

      var files = Array.isArray(entry.files) ? entry.files : [];
      if (files.length) {
        var fileList = h('div', { class: 'wb-pub-files' });
        files.forEach(function (file) {
          var kind = kindOf(file.name || file.path);
          var fileRow = h('div', { class: 'wb-pub-file' },
            h('span', { class: 'wb-file-icon', text: KIND_ICON[kind] || KIND_ICON.file }),
            h('button', {
              class: 'wb-pub-file-name',
              type: 'button',
              text: file.name || file.path,
              title: '点击预览 ' + (file.path || file.name)
            }),
            h('span', { class: 'wb-pub-file-size', text: fmtSize(file.size) }),
            h('a', {
              class: 'wb-pub-file-dl',
              href: publishRawUrl(entry.id, file.path),
              text: '下载',
              target: '_blank',
              rel: 'noopener noreferrer'
            })
          );
          fileRow.querySelector('.wb-pub-file-name').addEventListener('click', function () {
            showPreview(entry, file, previewHost);
          });
          fileList.appendChild(fileRow);
        });
        card.appendChild(fileList);
      }

      card.appendChild(previewHost);

      card.appendChild(h('div', { class: 'wb-pub-actions' },
        btn('编辑', 'wb-btn--sm', function () { openForm(entry); }),
        btn(entry.visible === false ? '设为可见' : '隐藏', 'wb-btn--sm', function () {
          toggleVisible(entry, card);
        }),
        btn('删除', 'wb-btn--sm wb-btn--danger', function () { removeEntry(entry, card); })
      ));
      return card;
    }

    function showPreview(entry, file, host) {
      clear(host);
      host.hidden = false;
      var kind = kindOf(file.name || file.path);
      var url = publishRawUrl(entry.id, file.path);
      var info = h('div', { class: 'wb-pub-meta' },
        h('span', { text: file.name || file.path }),
        h('span', { class: 'wb-pub-file-size', text: fmtSize(file.size) }),
        h('a', {
          class: 'wb-pub-file-dl',
          href: url,
          text: '打开原文件',
          target: '_blank',
          rel: 'noopener noreferrer'
        })
      );
      host.appendChild(info);
      if (kind === 'image') {
        host.appendChild(h('img', { class: 'wb-pub-preview-media', alt: file.name || '', src: url }));
      } else if (kind === 'audio') {
        host.appendChild(h('audio', { controls: true, preload: 'metadata', src: url }));
      } else if (kind === 'video') {
        host.appendChild(h('video', { controls: true, preload: 'metadata', src: url }));
      } else if (kind === 'text') {
        var pre = h('pre', { class: 'wb-pub-body', text: '读取中…' });
        host.appendChild(pre);
        fetchText(url).then(function (text) {
          if (text === null) return;
          var limit = 200 * 1024;
          pre.textContent = text.length > limit
            ? text.slice(0, limit) + '\n\n…（已截断，共 ' + text.length + ' 字符）'
            : (text || '（空文件）');
        }).catch(function (err) {
          pre.textContent = '读取失败：' + (err && err.message ? err.message : '未知错误');
        });
      } else {
        host.appendChild(h('span', { class: 'wb-hint', text: '该类型不支持在线预览，请下载后查看。' }));
      }
    }

    function openForm(entry) {
      state.editing = entry || null;
      clear(formHost);
      formHost.appendChild(buildForm(entry));
      try {
        if (formHost.scrollIntoView) formHost.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (err) { /* ignore */ }
    }

    function closeForm() {
      state.editing = null;
      clear(formHost);
    }

    function buildForm(entry) {
      var links = Array.isArray(entry && entry.links) ? entry.links.slice() : [];
      var files = [];
      var card = h('div', { class: 'wb-card wb-pub-form' });
      card.appendChild(h('h3', { class: 'wb-title', text: entry ? '编辑发布' : '新建发布' }));

      var titleInput = inputEl({ type: 'text', maxlength: '120', placeholder: '标题（可空，空标题会显示为「未命名」）' },
        entry ? entry.title : '');
      var kindSelect = selectEl(PUBLISH_KINDS, entry ? entry.kind : PUBLISH_KINDS[0].value, '发布类型');
      if (entry && entry.kind && !PUBLISH_KINDS.some(function (option) { return option.value === entry.kind; })) {
        kindSelect.appendChild(h('option', { value: String(entry.kind), text: kindLabel(entry.kind) }));
        kindSelect.value = String(entry.kind);
      }
      var summaryInput = inputEl({ type: 'text', maxlength: '2000', placeholder: '一句话摘要（可空）' },
        entry ? entry.summary : '');
      var bodyArea = h('textarea', {
        class: 'wb-textarea', rows: '5', maxlength: '20000', 'aria-label': '正文',
        placeholder: '正文 / 说明（可空）'
      });
      bodyArea.value = entry && entry.body ? String(entry.body) : '';
      var tagsInput = inputEl({ type: 'text', maxlength: '400', placeholder: '用逗号分隔，例如：电子，女声' },
        entry && Array.isArray(entry.tags) ? entry.tags.join('，') : '');
      var visibleCheck = h('input', { type: 'checkbox', checked: !(entry && entry.visible === false) });

      card.appendChild(h('div', { class: 'wb-pub-form-grid' },
        field('标题', titleInput),
        field('类型', kindSelect)
      ));
      card.appendChild(field('摘要', summaryInput));
      card.appendChild(field('正文', bodyArea));
      card.appendChild(field('标签', tagsInput));

      // 链接
      var linkRows = h('div', { class: 'wb-pub-links' });
      function addLinkRow(link) {
        var labelInput = inputEl({ type: 'text', maxlength: '80', placeholder: '链接名称（可空）', class: 'wb-input wb-pub-link-label-input' },
          link && link.label ? link.label : '');
        var urlInput = inputEl({ type: 'text', maxlength: '500', placeholder: 'https://…' },
          link && link.url ? link.url : '');
        var removeBtn = btn('×', 'wb-btn--sm wb-btn--danger', function () {
          if (row.parentNode) row.parentNode.removeChild(row);
        }, '删除这条链接');
        var row = h('div', { class: 'wb-pub-link-row' }, labelInput, urlInput, removeBtn);
        linkRows.appendChild(row);
      }
      links.forEach(addLinkRow);
      var linkBox = field('链接', h('div', {},
        linkRows,
        h('div', { class: 'wb-row' }, btn('＋ 添加链接', 'wb-btn--sm', function () { addLinkRow(null); }))
      ));
      card.appendChild(linkBox);

      // 文件（本次要追加/上传的文件）
      var chosenList = h('div', { class: 'wb-pub-chosen' });
      var fileInput = h('input', { type: 'file', multiple: true, class: 'wb-visually-hidden', 'aria-hidden': 'true', tabindex: '-1' });
      fileInput.addEventListener('change', function () {
        files = Array.prototype.slice.call(fileInput.files || []);
        clear(chosenList);
        files.forEach(function (file) {
          chosenList.appendChild(h('span', { class: 'wb-chip', text: file.name + ' · ' + fmtSize(file.size) }));
        });
      });
      var fileBox = field('文件', h('div', {},
        h('div', { class: 'wb-row' },
          btn('↑ 选择文件（可多选）', 'wb-btn--sm', function () { fileInput.click(); }),
          fileInput,
          entry && Array.isArray(entry.files) && entry.files.length
            ? h('span', { class: 'wb-hint', text: '已附加 ' + entry.files.length + ' 个文件；新选文件会追加' })
            : null
        ),
        chosenList
      ));
      card.appendChild(fileBox);

      card.appendChild(h('label', { class: 'wb-check' }, visibleCheck, h('span', { text: '对外可见' })));

      var statusEl = h('span', { class: 'wb-hint', text: '' });
      var submitBtn = btn(entry ? '保存修改' : '创建发布', 'wb-btn--primary', function () {
        submit();
      });
      var cancelBtn = btn('取消', '', function () { closeForm(); });
      card.appendChild(h('div', { class: 'wb-row' }, submitBtn, cancelBtn, statusEl));

      function readLinks() {
        var result = [];
        Array.prototype.slice.call(linkRows.querySelectorAll('.wb-pub-link-row')).forEach(function (row) {
          var inputs = row.querySelectorAll('input');
          var label = inputs[0] ? inputs[0].value.trim() : '';
          var url = inputs[1] ? inputs[1].value.trim() : '';
          if (url) result.push({ label: label, url: url });
        });
        return result;
      }

      function submit() {
        if (state.busy) return;
        var tags = tagsInput.value.split(/[,，]/).map(function (tag) {
          return tag.trim();
        }).filter(Boolean).slice(0, 20);
        var payload = {
          title: titleInput.value.trim(),
          kind: kindSelect.value,
          summary: summaryInput.value.trim(),
          body: bodyArea.value,
          tags: tags,
          links: readLinks(),
          visible: visibleCheck.checked
        };
        state.busy = true;
        submitBtn.disabled = true;
        setText(statusEl, '保存中…');
        var promise;
        if (entry) {
          promise = sendJson('PATCH', '/api/publish/' + encodeURIComponent(entry.id), payload);
        } else {
          promise = sendJson('POST', '/api/publish', payload);
        }
        promise.then(function (data) {
          if (!data) { // 401
            state.busy = false;
            submitBtn.disabled = false;
            setText(statusEl, '');
            return null;
          }
          var saved = data.entry || {};
          if (!files.length) return saved;
          setText(statusEl, '上传文件…');
          return uploadFiles('/api/publish/' + encodeURIComponent(saved.id) + '/upload', files).then(function (uploadData) {
            if (!uploadData) return saved;
            return uploadData.entry || saved;
          });
        }).then(function (savedEntry) {
          if (!savedEntry) return;
          state.busy = false;
          submitBtn.disabled = false;
          closeForm();
          notify(ctx, entry ? '发布已更新' : '发布已创建', 'ok');
          load();
        }).catch(function (err) {
          state.busy = false;
          submitBtn.disabled = false;
          setText(statusEl, '保存失败：' + (err && err.message ? err.message : '未知错误'));
          notifyError(ctx, err, '保存发布失败');
        });
      }

      return card;
    }

    function toggleVisible(entry, card) {
      var next = entry.visible === false;
      sendJson('PATCH', '/api/publish/' + encodeURIComponent(entry.id), { visible: next }).then(function (data) {
        if (!data) return;
        entry.visible = data.entry && typeof data.entry.visible === 'boolean' ? data.entry.visible : next;
        notify(ctx, entry.visible ? '已设为可见' : '已隐藏', 'ok');
        renderList();
      }).catch(function (err) {
        notifyError(ctx, err, '切换可见失败');
      });
    }

    function removeEntry(entry) {
      var question = '确定删除「' + (entry.title || '未命名') + '」？该发布会连同已上传文件一起删除。';
      var confirmed = true;
      try {
        if (typeof window.confirm === 'function') confirmed = window.confirm(question);
      } catch (err) {
        confirmed = true;
      }
      if (!confirmed) return;
      request('/api/publish/' + encodeURIComponent(entry.id), { method: 'DELETE' }).then(function (data) {
        if (!data) return;
        notify(ctx, '已删除发布', 'ok');
        load();
      }).catch(function (err) {
        notifyError(ctx, err, '删除发布失败');
      });
    }

    load();
  }

  // ================================================================ 2. 系统

  function renderSystem(container, ctx) {
    clear(container);
    var root = h('div', { class: 'wb-panel wb-sys' });
    var bodyHost = h('div', {});
    var refreshBtn = btn('刷新', '', function () { load(); });
    root.appendChild(h('div', { class: 'wb-head' },
      h('h2', { class: 'wb-title', text: '系统' }),
      h('span', { class: 'wb-sub', text: '只读状态' }),
      h('div', { class: 'wb-actions' }, refreshBtn)
    ));
    root.appendChild(bodyHost);
    container.appendChild(root);

    function load() {
      clear(bodyHost);
      bodyHost.appendChild(loadingEl('读取系统状态…'));
      getJson('/api/system').then(function (data) {
        if (!data) return; // 401 静默
        render(data);
      }).catch(function (err) {
        clear(bodyHost);
        bodyHost.appendChild(emptyEl('!', '系统状态读取失败：' + (err && err.message ? err.message : '未知错误')));
        notifyError(ctx, err, '系统状态读取失败');
      });
    }

    function render(data) {
      clear(bodyHost);
      var disk = data.disk || {};
      var loadavg = Array.isArray(data.loadavg) ? data.loadavg : [];
      var services = Array.isArray(data.services) ? data.services : [];

      var cards = h('div', { class: 'wb-sys-cards' },
        h('div', { class: 'wb-kv' },
          h('span', { class: 'wb-kv-label', text: '版本' }),
          h('span', { class: 'wb-kv-value', text: data.version || '—' })
        ),
        h('div', { class: 'wb-kv' },
          h('span', { class: 'wb-kv-label', text: '磁盘' }),
          h('span', { class: 'wb-kv-value', text: (disk.usedPercent !== undefined ? disk.usedPercent + '%' : '—') })
        ),
        h('div', { class: 'wb-kv' },
          h('span', { class: 'wb-kv-label', text: '剩余空间' }),
          h('span', { class: 'wb-kv-value', text: disk.freeGB !== undefined ? disk.freeGB + ' GB' : '—' })
        ),
        h('div', { class: 'wb-kv' },
          h('span', { class: 'wb-kv-label', text: '总空间' }),
          h('span', { class: 'wb-kv-value', text: disk.totalGB !== undefined ? disk.totalGB + ' GB' : '—' })
        )
      );
      bodyHost.appendChild(cards);

      var diskCard = h('div', { class: 'wb-card wb-disk' },
        h('div', { class: 'wb-row' },
          h('span', { class: 'wb-field-label', text: '磁盘使用率' }),
          h('span', { class: 'wb-spacer' }),
          h('span', { class: 'wb-hint', text: (disk.usedPercent !== undefined ? disk.usedPercent : '—') + '%' })
        )
      );
      var fill = h('span', { class: 'wb-bar-fill' });
      fill.style.width = Math.max(0, Math.min(100, Number(disk.usedPercent) || 0)) + '%';
      diskCard.appendChild(h('div', { class: 'wb-bar' }, fill));
      diskCard.appendChild(h('p', {
        class: 'wb-hint',
        text: '剩余 ' + (disk.freeGB !== undefined ? disk.freeGB + ' GB' : '—') +
          ' / 共 ' + (disk.totalGB !== undefined ? disk.totalGB + ' GB' : '—')
      }));
      bodyHost.appendChild(diskCard);

      var loadCard = h('div', { class: 'wb-card' },
        h('div', { class: 'wb-row' },
          h('span', { class: 'wb-field-label', text: '负载（1 / 5 / 15 分钟）' }),
          h('span', { class: 'wb-spacer' }),
          data.musicRoot
            ? h('span', { class: 'wb-hint', text: '曲库：' + String(data.musicRoot) })
            : null
        ),
        h('div', { class: 'wb-loadavg' },
          loadavg.length
            ? loadavg.map(function (value, index) {
              return h('span', { class: 'wb-load-chip', text: [1, 5, 15][index] + 'm ' + value });
            })
            : [h('span', { class: 'wb-hint', text: '暂无负载数据' })]
        )
      );
      bodyHost.appendChild(loadCard);

      var table = h('div', { class: 'wb-svc' },
        h('div', { class: 'wb-svc-row wb-svc-row--head' },
          h('span', { text: '服务' }),
          h('span', { text: '端口' }),
          h('span', { text: 'systemd 单元' }),
          h('span', { text: '地址' }),
          h('span', { text: '状态' })
        )
      );
      if (!services.length) {
        table.appendChild(h('p', { class: 'wb-hint', style: { padding: '14px 12px' }, text: '没有服务信息。' }));
      }
      services.forEach(function (service) {
        var listening = service.listening === true;
        var url = safeHref(service.url);
        table.appendChild(h('div', { class: 'wb-svc-row' },
          h('span', { class: 'wb-svc-name' },
            h('span', { text: service.label || service.key || '—' }),
            service.key ? h('span', { class: 'wb-svc-key', text: service.key }) : null
          ),
          h('span', { class: 'wb-svc-port', text: service.port !== undefined ? String(service.port) : '—' }),
          h('span', { class: 'wb-svc-unit', text: service.unit || '—' }),
          h('span', { class: 'wb-svc-url' },
            url
              ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: service.url })
              : h('span', { text: service.url || '—' })
          ),
          h('span', { class: 'wb-svc-state' },
            h('span', { class: 'wb-dot ' + (listening ? 'wb-dot--on' : 'wb-dot--off') }),
            listening ? '监听中' : '未监听'
          )
        ));
      });
      bodyHost.appendChild(table);
    }

    load();
  }

  // ================================================================ 3. AI 合并

  var TYPE_LABELS = {
    music: '音乐',
    lyrics: '歌词',
    art: '绘画',
    code: '代码',
    video: '视频',
    story: '剧情',
    world: '世界观',
    oc: 'OC',
    other: '其他'
  };

  function renderMerge(container, ctx) {
    clear(container);
    var state = {
      projects: [],
      selected: {},
      query: '',
      merging: false,
      result: null
    };

    var root = h('div', { class: 'wb-panel wb-merge' });
    var listHost = h('div', { class: 'wb-merge-rows' });
    var statusEl = h('div', { class: 'wb-merge-status', text: '' });
    var resultHost = h('div', { class: 'wb-merge-result' });
    var searchInput = inputEl({ type: 'search', placeholder: '搜索项目名 / 类型 / 标签', class: 'wb-input' }, '');
    var nameInput = inputEl({ type: 'text', maxlength: '80', placeholder: '新项目名称（可空，后端自动起名）' }, '');
    var useAiCheck = h('input', { type: 'checkbox', checked: true });
    var mergeBtn = btn('合并选中项目', 'wb-btn--primary', function () { merge(); });
    var selectAllBtn = btn('全选', 'wb-btn--sm', function () {
      filtered().forEach(function (project) { state.selected[project.id] = true; });
      renderRows();
    });
    var clearBtn = btn('清空选择', 'wb-btn--sm', function () {
      state.selected = {};
      renderRows();
    });
    var refreshBtn = btn('刷新', '', function () { loadProjects(); });
    var countEl = h('span', { class: 'wb-sub', text: '' });

    searchInput.addEventListener('input', function () {
      state.query = searchInput.value.trim().toLowerCase();
      renderRows();
    });

    root.appendChild(h('div', { class: 'wb-head' },
      h('h2', { class: 'wb-title', text: 'AI 合并' }),
      countEl,
      h('div', { class: 'wb-actions' }, refreshBtn)
    ));
    root.appendChild(h('p', { class: 'wb-hint', text: '把多个项目合并成一个新项目。原项目不会被修改，合并结果单独保存。' }));

    var layout = h('div', { class: 'wb-merge-layout' });
    layout.appendChild(h('div', { class: 'wb-card wb-merge-list' },
      h('div', { class: 'wb-merge-toolbar' }, searchInput, selectAllBtn, clearBtn),
      listHost
    ));
    layout.appendChild(h('div', { class: 'wb-card wb-merge-side' },
      field('新项目名称', nameInput, '可空；留空时后端按来源项目自动命名'),
      h('label', { class: 'wb-check' }, useAiCheck, h('span', { text: '使用 AI 生成合并建议（useAi）' })),
      h('div', { class: 'wb-row' }, mergeBtn),
      statusEl,
      h('p', { class: 'wb-hint', text: '合并过程会复制来源项目的摘要与文件清单；原项目完全保留，不会被修改。' }),
      resultHost
    ));
    root.appendChild(layout);
    container.appendChild(root);

    function filtered() {
      var query = state.query;
      if (!query) return state.projects;
      return state.projects.filter(function (project) {
        var type = TYPE_LABELS[project.type] || project.type || '';
        var modules = Array.isArray(project.modules) ? project.modules.join(' ') : '';
        var haystack = [project.name, type, project.id, modules].join(' ').toLowerCase();
        return haystack.indexOf(query) >= 0;
      });
    }

    function selectedIds() {
      return Object.keys(state.selected).filter(function (id) {
        return state.selected[id] === true;
      });
    }

    function updateHead() {
      var total = state.projects.length;
      var chosen = selectedIds().length;
      setText(countEl, total ? total + ' 个项目 · 已选 ' + chosen + ' 个' : '');
      mergeBtn.disabled = state.merging || chosen === 0;
    }

    function loadProjects() {
      clear(listHost);
      listHost.appendChild(loadingEl('加载项目列表…'));
      getJson('/api/projects?limit=200').then(function (data) {
        if (!data) return; // 401 静默
        state.projects = Array.isArray(data.projects) ? data.projects : [];
        state.selected = {};
        renderRows();
      }).catch(function (err) {
        clear(listHost);
        listHost.appendChild(emptyEl('!', '项目列表加载失败：' + (err && err.message ? err.message : '未知错误')));
        notifyError(ctx, err, '项目列表加载失败');
      });
    }

    function renderRows() {
      clear(listHost);
      var list = filtered();
      if (!state.projects.length) {
        listHost.appendChild(emptyEl('◇', '还没有可合并的项目。'));
        updateHead();
        return;
      }
      if (!list.length) {
        listHost.appendChild(emptyEl('◇', '没有匹配的项目。'));
        updateHead();
        return;
      }
      list.forEach(function (project) {
        var checked = state.selected[project.id] === true;
        var checkbox = h('input', { type: 'checkbox', checked: checked });
        var row = h('label', {
          class: 'wb-merge-row' + (checked ? ' wb-merge-row--checked' : ''),
          'data-id': String(project.id)
        },
          checkbox,
          h('span', { class: 'wb-merge-main' },
            h('span', { class: 'wb-merge-name', text: project.name || '未命名项目' }),
            h('span', { class: 'wb-merge-meta', text: (TYPE_LABELS[project.type] || project.type || '其他') +
              ' · ' + (Array.isArray(project.modules) ? project.modules.length : 0) + ' 个插件 · ' +
              fmtDateTime(project.updatedAt) })
          )
        );
        function sync() {
          state.selected[project.id] = checkbox.checked;
          row.classList.toggle('wb-merge-row--checked', checkbox.checked);
          updateHead();
        }
        checkbox.addEventListener('change', sync);
        listHost.appendChild(row);
      });
      updateHead();
    }

    function merge() {
      var ids = selectedIds();
      if (!ids.length) {
        notify(ctx, '至少选择一个项目', 'warn');
        return;
      }
      if (state.merging) return;
      state.merging = true;
      mergeBtn.disabled = true;
      setText(statusEl, '合并中…（启用 AI 时可能需要几十秒，请勿关闭页面）');
      statusEl.className = 'wb-merge-status';
      sendJson('POST', '/api/ai/merge-projects', {
        projectIds: ids,
        name: nameInput.value.trim(),
        useAi: useAiCheck.checked
      }).then(function (data) {
        state.merging = false;
        if (!data) { // 401
          setText(statusEl, '');
          updateHead();
          return;
        }
        state.result = data;
        setText(statusEl, '');
        renderResult(data);
        notify(ctx, '合并完成：' + (data.project && data.project.name ? data.project.name : '新项目'), 'ok');
        loadProjects();
      }).catch(function (err) {
        state.merging = false;
        statusEl.className = 'wb-merge-status wb-merge-status--error';
        setText(statusEl, '合并失败：' + (err && err.message ? err.message : '未知错误'));
        updateHead();
        notifyError(ctx, err, '合并失败');
      });
    }

    function renderResult(data) {
      clear(resultHost);
      var project = data.project || {};
      var card = h('div', { class: 'wb-result-card' },
        h('h3', { class: 'wb-result-name', text: project.name || '新项目' }),
        h('div', { class: 'wb-result-meta' },
          h('span', { class: 'wb-result-id', text: 'ID ' + (project.id || '—') }),
          h('span', { text: (Array.isArray(project.modules) ? project.modules.length : 0) + ' 个插件' }),
          h('span', { text: '来源 ' + (data.sourceCount !== undefined ? data.sourceCount : '—') + ' 个' }),
          h('span', { class: 'wb-badge ' + (data.aiUsed ? 'wb-badge--accent' : ''), text: data.aiUsed ? 'AI 已参与' : '结构合并' })
        )
      );
      var openBtn = btn('打开新项目', 'wb-btn--primary', function () {
        if (ctx && typeof ctx.openProject === 'function' && project.id) {
          try {
            ctx.openProject(project.id);
          } catch (err) {
            notifyError(ctx, err, '打开项目失败');
          }
        } else {
          notify(ctx, '无法打开项目：缺少 openProject 或项目 ID', 'warn');
        }
      });
      card.appendChild(h('div', { class: 'wb-row' }, openBtn));
      resultHost.appendChild(card);

      resultHost.appendChild(h('div', { class: 'wb-row' },
        h('span', { class: 'wb-field-label', text: '合并报告' }),
        h('span', { class: 'wb-spacer' }),
        btn('复制报告', 'wb-btn--sm', function () {
          copyText(String(data.report || '')).then(function (ok) {
            notify(ctx, ok ? '报告已复制' : '复制失败，请手动选择', ok ? 'ok' : 'warn');
          });
        })
      ));
      resultHost.appendChild(h('div', { class: 'wb-report' },
        h('pre', { text: String(data.report || '（无报告）') })
      ));
    }

    function copyText(text) {
      return new Promise(function (resolve) {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard &&
              typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(false); });
            return;
          }
        } catch (err) { /* fallthrough */ }
        resolve(false);
      });
    }

    loadProjects();
  }

  // ================================================================ 4. 仓库

  function renderRepo(container, ctx) {
    clear(container);
    var project = ctx && ctx.project ? ctx.project : null;
    var root = h('div', { class: 'wb-panel wb-repo' });
    var bodyHost = h('div', {});
    root.appendChild(h('div', { class: 'wb-head' },
      h('h2', { class: 'wb-title', text: '仓库' }),
      h('span', { class: 'wb-sub', text: project && project.name ? String(project.name) : '' }),
      h('div', { class: 'wb-actions' },
        btn('刷新', '', function () { refresh(); })
      )
    ));
    root.appendChild(bodyHost);
    container.appendChild(root);

    if (!project || !project.id) {
      bodyHost.appendChild(emptyEl('◇', '先在左侧选择一个项目，这里会显示它的仓库文件树。'));
      return;
    }

    var state = {
      rootPath: '',
      currentPath: '',
      cache: {},
      selectedRow: null,
      loading: false
    };

    var crumbsHost = h('div', { class: 'wb-crumbs', 'aria-label': '仓库路径' });
    var pathLabel = h('span', { class: 'wb-hint', text: '' });
    var treeHost = h('div', { class: 'wb-tree' });
    var previewHost = h('div', { class: 'wb-preview' });
    var toolbar = h('div', { class: 'wb-repo-toolbar' }, crumbsHost, pathLabel);
    var layout = h('div', { class: 'wb-repo-body' }, treeHost, previewHost);
    bodyHost.appendChild(toolbar);
    bodyHost.appendChild(layout);

    function treeUrl(path) {
      var url = '/api/projects/' + encodeURIComponent(project.id) + '/tree';
      if (path) url += '?path=' + encodeURIComponent(path);
      return url;
    }

    function refresh() {
      state.cache = {};
      resetTo(state.rootPath || '');
    }

    function resetTo(path) {
      state.rootPath = path;
      state.currentPath = path;
      clearPreview();
      loadRoot();
    }

    function loadRoot() {
      clear(treeHost);
      treeHost.appendChild(loadingEl('读取目录…'));
      getJson(treeUrl(state.rootPath)).then(function (data) {
        if (!data) return; // 401 静默
        state.cache[state.rootPath] = Array.isArray(data.entries) ? data.entries : [];
        clear(treeHost);
        renderEntries(state.cache[state.rootPath], 0, treeHost, state.rootPath);
        renderCrumbs();
      }).catch(function (err) {
        clear(treeHost);
        treeHost.appendChild(emptyEl('!', '目录读取失败：' + (err && err.message ? err.message : '未知错误')));
        notifyError(ctx, err, '目录读取失败');
      });
    }

    function renderCrumbs() {
      clear(crumbsHost);
      var path = state.currentPath || '';
      var parts = path ? path.split('/').filter(Boolean) : [];
      crumbsHost.appendChild(h('button', {
        class: 'wb-crumb',
        type: 'button',
        text: '根目录',
        onclick: function () { resetTo(''); }
      }));
      var acc = '';
      parts.forEach(function (part) {
        acc = acc ? acc + '/' + part : part;
        var target = acc;
        crumbsHost.appendChild(h('span', { class: 'wb-crumb-sep', text: '/' }));
        crumbsHost.appendChild(h('button', {
          class: 'wb-crumb',
          type: 'button',
          text: part,
          onclick: function () { resetTo(target); }
        }));
      });
      setText(pathLabel, path ? '当前：' + path : '当前：根目录');
    }

    function renderEntries(entries, depth, host, parentPath) {
      if (!entries.length) {
        host.appendChild(h('p', { class: 'wb-hint', style: { padding: '10px 8px' }, text: '空文件夹' }));
        return;
      }
      entries.forEach(function (entry) {
        host.appendChild(buildRow(entry, depth, parentPath));
      });
    }

    function buildRow(entry, depth, parentPath) {
      var isDir = entry.type === 'dir';
      var row = h('div', {
        class: 'wb-tree-row' + (isDir ? ' wb-tree-row--dir' : ''),
        'data-path': String(entry.path || '')
      });
      var indent = h('span', { class: 'wb-tree-indent' });
      indent.style.width = (depth * 14) + 'px';
      row.appendChild(indent);

      var childHost = h('div', { class: 'wb-tree-children' });
      childHost.hidden = true;
      var expanded = false;

      if (isDir) {
        var toggle = h('button', {
          class: 'wb-tree-toggle',
          type: 'button',
          text: '▸',
          'aria-label': '展开 / 折叠 ' + (entry.name || ''),
          'aria-expanded': 'false'
        });
        row.appendChild(toggle);

        var childrenLoaded = false;
        function expand() {
          if (!childrenLoaded) {
            row.appendChild(h('span', { class: 'wb-tree-toggle', text: '…' }));
            getJson(treeUrl(entry.path)).then(function (data) {
              var loadingDots = row.querySelectorAll('.wb-tree-toggle')[1];
              if (loadingDots && loadingDots.parentNode) loadingDots.parentNode.removeChild(loadingDots);
              if (!data) return;
              childrenLoaded = true;
              state.cache[entry.path] = Array.isArray(data.entries) ? data.entries : [];
              clear(childHost);
              renderEntries(state.cache[entry.path], depth + 1, childHost, entry.path);
              childHost.hidden = false;
              expanded = true;
              toggle.textContent = '▾';
              toggle.setAttribute('aria-expanded', 'true');
              state.currentPath = entry.path;
              renderCrumbs();
            }).catch(function (err) {
              var loadingDots = row.querySelectorAll('.wb-tree-toggle')[1];
              if (loadingDots && loadingDots.parentNode) loadingDots.parentNode.removeChild(loadingDots);
              notifyError(ctx, err, '读取文件夹失败');
            });
            return;
          }
          expanded = true;
          childHost.hidden = false;
          toggle.textContent = '▾';
          toggle.setAttribute('aria-expanded', 'true');
          state.currentPath = entry.path;
          renderCrumbs();
        }
        function collapse() {
          expanded = false;
          childHost.hidden = true;
          toggle.textContent = '▸';
          toggle.setAttribute('aria-expanded', 'false');
          state.currentPath = parentPath || '';
          renderCrumbs();
        }
        toggle.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (expanded) collapse();
          else expand();
        });
        var dirName = h('button', {
          class: 'wb-tree-name',
          type: 'button',
          text: entry.name || '',
          title: entry.name || ''
        });
        dirName.addEventListener('click', function () {
          if (expanded) collapse();
          else expand();
        });
        row.appendChild(dirName);
        row.appendChild(childHost);
        row.appendChild(h('span', { class: 'wb-tree-meta', text: '文件夹' }));
        childHost.hidden = true;
        // 子节点挂在 row 内会破坏层级缩进，改为 outerHost 统一追加
        return replaceChildrenRow(row, childHost, depth);
      }

      var kind = kindOf(entry.name, entry.kind);
      row.appendChild(h('span', { class: 'wb-file-icon', text: KIND_ICON[kind] || KIND_ICON.file }));
      var fileName = h('button', {
        class: 'wb-tree-name',
        type: 'button',
        text: entry.name || '',
        title: entry.name || ''
      });
      fileName.addEventListener('click', function () {
        selectRow(row);
        previewFile(entry);
        state.currentPath = parentPath || '';
        renderCrumbs();
      });
      row.appendChild(fileName);
      row.appendChild(h('span', {
        class: 'wb-tree-meta',
        text: entry.sizeText || fmtSize(entry.size)
      }));
      return row;
    }

    // 文件夹行 + 子节点：返回一个包裹（父级行 + 子节点容器）
    function replaceChildrenRow(row, childHost, depth) {
      var wrap = h('div', { class: 'wb-tree-node' });
      wrap.appendChild(row);
      wrap.appendChild(childHost);
      row.dataset.depth = String(depth);
      return wrap;
    }

    function selectRow(row) {
      if (state.selectedRow && state.selectedRow.classList) {
        state.selectedRow.classList.remove('wb-tree-row--selected');
      }
      state.selectedRow = row;
      if (row && row.classList) row.classList.add('wb-tree-row--selected');
    }

    function clearPreview() {
      clear(previewHost);
      state.selectedRow = null;
      previewHost.appendChild(h('div', { class: 'wb-preview-empty' },
        h('span', { class: 'wb-preview-icon', text: '▤' }),
        h('span', { text: '点左侧文件在这里预览' })
      ));
    }

    function previewFile(entry) {
      clear(previewHost);
      var kind = kindOf(entry.name, entry.kind);
      var info = h('div', { class: 'wb-preview-meta' },
        h('span', { text: (entry.sizeText || fmtSize(entry.size)) }),
        h('span', { text: '·' }),
        h('span', { text: '修改于 ' + fmtDateTime(entry.mtime) })
      );
      previewHost.appendChild(h('div', { class: 'wb-preview-head' },
        h('h3', { class: 'wb-preview-name', text: entry.name || '' }),
        info
      ));

      var body = h('div', { class: 'wb-preview-body' });
      previewHost.appendChild(body);
      var downloadHref = fileUrl(project.id, entry.path, true);
      var actions = h('div', { class: 'wb-preview-actions' },
        h('a', {
          class: 'wb-btn wb-btn--sm',
          href: downloadHref,
          text: '下载文件',
          download: entry.name || ''
        }),
        h('span', { class: 'wb-hint', text: entry.path || '' })
      );
      previewHost.appendChild(actions);

      if (kind === 'image') {
        body.appendChild(h('img', {
          class: 'wb-preview-media',
          alt: entry.name || '',
          src: fileUrl(project.id, entry.path)
        }));
      } else if (kind === 'audio') {
        body.appendChild(h('audio', { controls: true, preload: 'metadata', src: fileUrl(project.id, entry.path) }));
      } else if (kind === 'video') {
        body.appendChild(h('video', { controls: true, preload: 'metadata', src: fileUrl(project.id, entry.path) }));
      } else if (kind === 'text') {
        var pre = h('pre', { class: 'wb-preview-text', text: '读取文本…' });
        body.appendChild(pre);
        fetchText(fileUrl(project.id, entry.path)).then(function (text) {
          if (text === null) {
            pre.textContent = '';
            return;
          }
          var limit = 200 * 1024;
          pre.textContent = text.length > limit
            ? text.slice(0, limit) + '\n\n…（已截断，仅显示前 200KB）'
            : (text || '（空文件）');
        }).catch(function (err) {
          pre.textContent = '读取失败：' + (err && err.message ? err.message : '未知错误');
          notifyError(ctx, err, '文本读取失败');
        });
      } else {
        body.appendChild(h('div', { class: 'wb-preview-empty' },
          h('span', { class: 'wb-preview-icon', text: KIND_ICON[kind] || KIND_ICON.file }),
          h('span', { text: '该类型不支持在线预览，请下载后查看。' })
        ));
      }
    }

    renderCrumbs();
    clearPreview();
    loadRoot();
  }

  // ================================================================ 对外接口

  window.StudioPanels = {
    renderPublish: renderPublish,
    renderSystem: renderSystem,
    renderMerge: renderMerge,
    renderRepo: renderRepo
  };
})();
