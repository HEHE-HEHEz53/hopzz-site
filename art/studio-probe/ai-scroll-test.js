const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\studio';
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9372',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cpz','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9372/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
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
  await sleep(900);
  await ev(`(() => {
    var all = Array.prototype.slice.call(document.querySelectorAll('button'));
    var t = all.filter(function (b) { return /服务商设置/.test((b.title||'') + (b.getAttribute('aria-label')||'')); })[0];
    if (t) t.click();
  })()`);
  await sleep(1200);

  console.log('滚动容器:', await ev(`(() => {
    var pages = Array.prototype.slice.call(document.querySelectorAll('.sai-page'));
    var page = pages.filter(function (p) { return p.offsetParent !== null; })[0];
    if (!page) return '(无)';
    var body = page.querySelector('.sai-cfg-body');
    if (!body) return '(无 body)';
    return JSON.stringify({
      clientH: body.clientHeight,
      scrollH: body.scrollHeight,
      canScroll: body.scrollHeight > body.clientHeight,
      overflowY: getComputedStyle(body).overflowY
    });
  })()`));

  // 尝试滚到底
  await ev(`(() => {
    var pages = Array.prototype.slice.call(document.querySelectorAll('.sai-page'));
    var page = pages.filter(function (p) { return p.offsetParent !== null; })[0];
    var body = page && page.querySelector('.sai-cfg-body');
    if (body) body.scrollTop = body.scrollHeight;
  })()`);
  await sleep(700);
  console.log('滚到底后 scrollTop:', await ev(`(() => {
    var pages = Array.prototype.slice.call(document.querySelectorAll('.sai-page'));
    var page = pages.filter(function (p) { return p.offsetParent !== null; })[0];
    var body = page && page.querySelector('.sai-cfg-body');
    return body ? body.scrollTop : -1;
  })()`));
  console.log('保存按钮可见:', await ev(`(() => {
    var pages = Array.prototype.slice.call(document.querySelectorAll('.sai-page'));
    var page = pages.filter(function (p) { return p.offsetParent !== null; })[0];
    if (!page) return '(无)';
    var btn = Array.prototype.slice.call(page.querySelectorAll('button')).filter(function (b) { return /保存并测试/.test(b.textContent); })[0];
    if (!btn) return 'not-found';
    var r = btn.getBoundingClientRect();
    var pr = page.getBoundingClientRect();
    return JSON.stringify({ top: Math.round(r.top), pageTop: Math.round(pr.top), pageBottom: Math.round(pr.bottom), visible: r.top >= pr.top && r.bottom <= pr.bottom });
  })()`));
  await shot('10-ai-settings-scrolled');
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
