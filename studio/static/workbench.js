/* 工作台（整合层）：把控制台、发布、系统、合并、仓库收进一个全屏面板
   与 app.js 风格保持一致：原生 JS、无依赖
*/
(function () {
  'use strict';

  var TABS = [
    { key: 'console', label: '控制台', needProject: true },
    { key: 'arrange', label: '编曲', needProject: true },
    { key: 'repo', label: '仓库', needProject: true },
    { key: 'publish', label: '发布', needProject: false },
    { key: 'merge', label: '合并', needProject: false },
    { key: 'system', label: '系统', needProject: false }
  ];

  var overlay = null;
  var body = null;
  var tabBar = null;
  var currentTab = 'console';

  function ui() {
    return window.StudioUI || {};
  }

  function toast(message, level) {
    var api = ui();
    if (api.toast) api.toast(message, level || 'info');
  }

  function currentProject() {
    var api = ui();
    return api.getProject ? api.getProject() : null;
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'class') node.className = attrs[key];
        else if (key === 'text') node.textContent = attrs[key];
        else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), attrs[key]);
        else node.setAttribute(key, attrs[key]);
      });
    }
    (children || []).forEach(function (child) {
      if (child) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function build() {
    if (overlay) return;

    tabBar = el('div', { class: 'ws-tabs', role: 'tablist' });
    TABS.forEach(function (tab) {
      var button = el('button', {
        class: 'ws-tab',
        type: 'button',
        role: 'tab',
        'data-tab': tab.key,
        text: tab.label
      });
      button.addEventListener('click', function () { open(tab.key); });
      tabBar.appendChild(button);
    });

    var closeBtn = el('button', {
      class: 'ws-close btn btn-ghost btn-icon',
      type: 'button',
      'aria-label': '关闭工作台',
      title: '关闭'
    }, ['×']);
    closeBtn.addEventListener('click', close);

    var head = el('header', { class: 'ws-head' }, [
      el('div', { class: 'ws-brand' }, [
        el('span', { class: 'ws-dot' }),
        el('strong', { text: '工作台' })
      ]),
      tabBar,
      closeBtn
    ]);

    body = el('div', { class: 'ws-body' });

    var panel = el('div', { class: 'ws-panel' }, [head, body]);
    overlay = el('div', { class: 'ws-overlay' }, [panel]);
    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) close();
    });
    document.body.appendChild(overlay);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && overlay && overlay.classList.contains('is-open')) {
        close();
      }
    });
  }

  function markTab(key) {
    if (!tabBar) return;
    Array.prototype.forEach.call(tabBar.children, function (node) {
      node.classList.toggle('is-active', node.getAttribute('data-tab') === key);
    });
  }

  function emptyHint(text) {
    return el('div', { class: 'ws-empty' }, [el('p', { text: text })]);
  }

  function open(tabKey) {
    build();
    currentTab = tabKey || currentTab;
    markTab(currentTab);
    overlay.classList.add('is-open');
    document.body.classList.add('ws-locked');
    render();
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove('is-open');
    document.body.classList.remove('ws-locked');
    if (window.StudioConsole && window.StudioConsole.destroy) {
      try { window.StudioConsole.destroy(); } catch (err) { /* ignore */ }
    }
    if (window.StudioArrange && window.StudioArrange.destroy) {
      try { window.StudioArrange.destroy(); } catch (err) { /* ignore */ }
    }
  }

  function render() {
    if (!body) return;
    if (window.StudioArrange && window.StudioArrange.destroy) {
      try { window.StudioArrange.destroy(); } catch (err) { /* ignore */ }
    }
    body.textContent = '';
    var project = currentProject();
    var tab = TABS.filter(function (item) { return item.key === currentTab; })[0] || TABS[0];

    if (tab.needProject && !project) {
      body.appendChild(emptyHint('先打开一个项目，再回到这里用「' + tab.label + '」。'));
      return;
    }

    var ctx = {
      project: project,
      toast: toast,
      openProject: function (projectId) {
        close();
        location.hash = '#/p/' + projectId;
      }
    };

    if (currentTab === 'console') {
      if (!window.StudioConsole) { body.appendChild(emptyHint('控制台脚本还没加载。')); return; }
      window.StudioConsole.render(body, ctx);
    } else if (currentTab === 'arrange') {
      if (!window.StudioArrange) { body.appendChild(emptyHint('编曲脚本还没加载。')); return; }
      window.StudioArrange.render(body, ctx);
    } else if (currentTab === 'repo') {
      if (!window.StudioPanels || !window.StudioPanels.renderRepo) { body.appendChild(emptyHint('仓库脚本还没加载。')); return; }
      window.StudioPanels.renderRepo(body, ctx);
    } else if (currentTab === 'publish') {
      if (!window.StudioPanels) { body.appendChild(emptyHint('发布脚本还没加载。')); return; }
      window.StudioPanels.renderPublish(body, ctx);
    } else if (currentTab === 'merge') {
      if (!window.StudioPanels) { body.appendChild(emptyHint('合并脚本还没加载。')); return; }
      window.StudioPanels.renderMerge(body, ctx);
    } else if (currentTab === 'system') {
      if (!window.StudioPanels) { body.appendChild(emptyHint('系统脚本还没加载。')); return; }
      window.StudioPanels.renderSystem(body, ctx);
    }
  }

  // 控制台点片段 → 跳到对应插件区块
  function focusModule(detail) {
    var moduleKey = detail && detail.module;
    if (!moduleKey) return;
    var project = currentProject();
    var installed = (project && project.modules) || [];
    if (installed.indexOf(moduleKey) < 0) {
      toast('这个项目没装「' + (detail.moduleLabel || moduleKey) + '」插件', 'warn');
      return;
    }
    var target = document.getElementById('module-' + moduleKey);
    if (!target) {
      // 不在项目详情页：先跳过去，稍后再滚动
      if (project && project.id) {
        location.hash = '#/p/' + project.id;
        setTimeout(function () { focusModule(detail); }, 700);
        return;
      }
      toast('找不到对应插件区块', 'warn');
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.add('is-flash');
    setTimeout(function () { target.classList.remove('is-flash'); }, 1400);
    if (detail.label) toast('定位到 ' + (detail.moduleLabel || moduleKey) + ' · ' + detail.label);
  }

  function bind() {
    var button = document.getElementById('workbench-btn');
    if (button) {
      button.addEventListener('click', function () { open(currentTab); });
    }
    document.addEventListener('studio:jump', function (event) {
      close();
      setTimeout(function () { focusModule(event.detail || {}); }, 80);
    });
    document.addEventListener('studio:open-workbench', function (event) {
      var detail = event.detail || {};
      open(detail.tab || 'console');
    });
    document.addEventListener('studio:console-refresh', function () {
      if (currentTab === 'console' && overlay && overlay.classList.contains('is-open')) render();
    });
  }

  window.StudioWorkbench = {
    open: open,
    close: close,
    focusModule: focusModule
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
