const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\studio';

const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9370',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cpx','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9370/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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

  // 打开 AI 面板
  console.log('AI 球:', await ev("!!document.querySelector('.sai-ball')"));
  await ev("document.querySelector('.sai-ball').click()");
  await sleep(1200);
  console.log('AI 窗口打开:', await ev("!!document.querySelector('.sai-root.sai-open') || !!document.querySelector('.sai-win')"));

  // 进入设置页
  const opened = await ev(`(() => {
    var btns = Array.prototype.slice.call(document.querySelectorAll('.sai-win button, .sai-head button'));
    var cfg = btns.filter(function (b) { return /设置/.test(b.textContent) || b.title === '设置'; })[0];
    if (!cfg) return 'no-settings-btn:' + btns.map(function(b){return b.textContent.trim()||b.title;}).join('/');
    cfg.click();
    return 'clicked';
  })()`);
  console.log('设置页:', opened);
  await sleep(1200);

  console.log('设置页可见:', await ev("var p=document.querySelector('.sai-cfg-page, .sai-page:not(.sai-hidden)'); p ? p.className : '(无)'"));
  console.log('模型下拉:', await ev("!!document.querySelector('.sai-select')"));
  console.log('分组数:', await ev("document.querySelectorAll('.sai-select optgroup').length"));
  console.log('模型总数:', await ev("document.querySelectorAll('.sai-select option').length - 1"));
  console.log('分组名:', await ev("Array.prototype.map.call(document.querySelectorAll('.sai-select optgroup'), function(g){return g.label;}).join(' | ')"));
  await shot('08-ai-settings');

  // 选一个 preset → 应自动填地址和模型
  const picked = await ev(`(() => {
    var sel = document.querySelector('.sai-select');
    if (!sel) return 'no-select';
    var opt = null;
    for (var i = 0; i < sel.options.length; i += 1) {
      if (sel.options[i].value.indexOf('moonshot') >= 0) { opt = sel.options[i]; break; }
    }
    if (!opt) return 'no-kimi-option';
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    var fields = Array.prototype.slice.call(document.querySelectorAll('.sai-cfg-page input, .sai-page input'));
    return 'picked:' + opt.textContent;
  })()`);
  console.log('选择 Kimi:', picked);
  await sleep(600);
  console.log('自动填充:', await ev(`(() => {
    var inputs = Array.prototype.slice.call(document.querySelectorAll('input'));
    var base = inputs.filter(function(i){return /moonshot|deepseek|openai/.test(i.value);})[0];
    var model = inputs.filter(function(i){return /kimi|moonshot|deepseek-chat/.test(i.value);})[0];
    return (base ? base.value : '(未填)') + ' / ' + (model ? model.value : '(未填)');
  })()`));
  console.log('状态提示:', await ev("(document.querySelector('.sai-cfg-page .sai-status, .sai-page .sai-status')||{}).textContent || '(无)'"));
  await shot('09-ai-preset-picked');

  // 检查设置页头部是否不透明（背景色 alpha=1）
  console.log('页头背景:', await ev(`(() => {
    var head = document.querySelector('.sai-cfg-page .sai-page-head') || document.querySelector('.sai-page:not(.sai-hidden) .sai-page-head');
    if (!head) return '(无)';
    return getComputedStyle(head).backgroundColor + ' / z-index=' + getComputedStyle(head).zIndex;
  })()`));

  console.log('JS 异常:', JSON.stringify(errs.slice(0, 4)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
