/* acct 前端小工具：API 调用、提示、人机验证渲染 */
(function () {
  'use strict';

  var cfg = null;

  function el(id) { return document.getElementById(id); }

  function showMsg(text, ok) {
    var box = el('msg');
    if (!box) return;
    box.textContent = text || '';
    box.className = 'msg ' + (ok ? 'ok' : 'err');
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
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok || data.ok === false) {
      var err = new Error(data.error || ('HTTP ' + res.status));
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function loadConfig() {
    if (cfg) return cfg;
    cfg = await api('/api/config');
    return cfg;
  }

  function captchaToken() {
    if (window.__turnstileToken) return window.__turnstileToken;
    if (window.hcaptcha && typeof window.hcaptcha.getResponse === 'function') {
      return window.hcaptcha.getResponse() || '';
    }
    return '';
  }

  async function mountCaptcha() {
    var c = await loadConfig();
    var provider = c.captcha && c.captcha.provider;
    var key = c.captcha && c.captcha.site_key;
    var holder = el('captcha');
    if (!provider || provider === 'none' || !key || !holder) return;

    if (provider === 'turnstile') {
      window.__turnstileToken = '';
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = function () {
        window.turnstile.render(holder, {
          sitekey: key,
          callback: function (token) { window.__turnstileToken = token; },
        });
      };
      document.head.appendChild(s);
    } else if (provider === 'hcaptcha') {
      var h = document.createElement('script');
      h.src = 'https://js.hcaptcha.com/1/api.js?render=explicit';
      h.async = true;
      h.onload = function () {
        window.hcaptcha.render(holder, { sitekey: key });
      };
      document.head.appendChild(h);
    }
  }

  function requireLogin() {
    return api('/api/me').catch(function () {
      location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search);
      throw new Error('redirect');
    });
  }

  window.K = { el: el, api: api, showMsg: showMsg, mountCaptcha: mountCaptcha, captchaToken: captchaToken, requireLogin: requireLogin, config: loadConfig };
  document.addEventListener('DOMContentLoaded', function () { mountCaptcha().catch(function () {}); });
})();
