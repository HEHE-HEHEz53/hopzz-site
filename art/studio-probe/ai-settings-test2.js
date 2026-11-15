const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\studio';
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9371',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cpy','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9371/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const errs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errs.push((d.exception && (d.exception.description || d.exception.value)) || d.text); }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    if (s.result && s.result.data) { fs.writeFileSync(outDir + '\\' + name + '.png', Buffer.from(s.result.data, 'base64')); console.log('  shot', name); }
  };

  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(6500);

  await ev("document.querySelector('.sai-ball').click()");
  await sleep(1000);

  // 按 title / aria-label 找「AI 服务商设置」
  console.log('点设置:', await ev(`(() => {
    var all = Array.prototype.slice.call(document.querySelectorAll('button'));
    var target = all.filter(function (b) {
      var label = (b.title || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '');
      return /服务商设置|AI 设置/.test(label);
    })[0];
    if (!target) return 'not-found';
    target.click();
    return 'clicked: ' + (target.title || target.getAttribute('aria-label') || target.textContent);
  })()`));
  await sleep(1200);

  console.log('设置页 class:', await ev(`(() => {
    var pages = Array.prototype.slice.call(document.querySelectorAll('.sai-page'));
    var visible = pages.filter(function (p) { return p.offsetParent !== null; })[0];
    return visible ? visible.className : '(无可见页)';
  })()`));

  console.log('页头信息:', await ev(`(() => {
    var pages = Array.prototype.slice.call(document.querySelectorAll('.sai-page'));
    var visible = pages.filter(function (p) { return p.offsetParent !== null; })[0];
    if (!visible) return '(无)';
    var head = visible.querySelector('.sai-page-head');
    if (!head) return '(无头部)';
    var cs = getComputedStyle(head);
    var back = head.querySelector('button');
    return JSON.stringify({
      bg: cs.backgroundColor,
      zIndex: cs.zIndex,
      backText: back ? back.textContent : '(无返回键)',
      backBg: back ? getComputedStyle(back).backgroundColor : '-'
    });
  })()`));

  await shot('08-ai-settings');

  console.log('模型下拉分组:', await ev("document.querySelectorAll('.sai-select optgroup').length"));
  console.log('模型数:', await ev("document.querySelectorAll('.sai-select option').length - 1"));

  const picked = await ev(`(() => {
    var sel = document.querySelector('.sai-select');
    if (!sel) return 'no-select';
    var opt = Array.prototype.slice.call(sel.options).filter(function (o) { return o.value.indexOf('moonshot') >= 0; })[0];
    if (!opt) return 'no-kimi';
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return opt.textContent;
  })()`);
  console.log('选择:', picked);
  await sleep(700);
  console.log('表单值:', await ev(`(() => {
    var labels = Array.prototype.slice.call(document.querySelectorAll('.sai-label'));
    var out = {};
    labels.forEach(function (label) {
      var text = label.textContent.replace(/\\s+/g, ' ').trim().slice(0, 10);
      var field = label.querySelector('input, select');
      if (field) out[text] = field.value;
    });
    return JSON.stringify(out);
  })()`));
  console.log('状态:', await ev("(document.querySelector('.sai-cfg-body .sai-status')||{}).textContent || '(无)'"));
  await shot('09-ai-preset-picked');

  console.log('JS 异常:', JSON.stringify(errs.slice(0, 4)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
