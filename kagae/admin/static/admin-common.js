/* admin 公共：API、提示、人机验证 */
(function () {
  'use strict';
  var cfg = null;

  function msg(text, ok) {
    var box = document.getElementById('msg');
    if (!box) return;
    box.textContent = text || '';
    box.className = 'msg ' + (ok ? 'ok' : 'err');
  }

  function toast(text, ok) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'toast show' + (ok ? '' : ' err');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.className = 'toast'; }, 2600);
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
    if (res.status === 401 && !path.endsWith('/login')) {
      location.href = '/admin/login';
      throw new Error('未登录');
    }
    if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function config() {
    if (cfg) return cfg;
    cfg = await api('/admin/api/config').catch(function () { return { captcha: { provider: 'none' } }; });
    return cfg;
  }

  function captchaToken() {
    if (window.__turnstileToken) return window.__turnstileToken;
    if (window.hcaptcha && window.hcaptcha.getResponse) return window.hcaptcha.getResponse() || '';
    return '';
  }

  async function mountCaptcha() {
    var holder = document.getElementById('captcha');
    if (!holder) return;
    var c = await config();
    var provider = c.captcha && c.captcha.provider;
    var key = c.captcha && c.captcha.site_key;
    if (!provider || provider === 'none' || !key) return;
    if (provider === 'turnstile') {
      window.__turnstileToken = '';
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.onload = function () {
        window.turnstile.render(holder, { sitekey: key, callback: function (t) { window.__turnstileToken = t; } });
      };
      document.head.appendChild(s);
    } else if (provider === 'hcaptcha') {
      var h = document.createElement('script');
      h.src = 'https://js.hcaptcha.com/1/api.js?render=explicit';
      h.onload = function () { window.hcaptcha.render(holder, { sitekey: key }); };
      document.head.appendChild(h);
    }
  }

  window.K = { api: api, msg: msg, toast: toast, esc: esc, captchaToken: captchaToken, mountCaptcha: mountCaptcha, config: config };
})();
