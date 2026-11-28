const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const password = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\files';
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9382',
  '--user-data-dir=D:\\DSH\\work\\shots\\files-cp3','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9382/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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
  const media = (scheme) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await media('light');
  await send('Page.navigate', { url: 'https://f.hopzz.top/' });
  await sleep(2500);
  await shot('11-login-light');

  await ev(`(() => {
    var input = document.getElementById('password');
    input.value = ${JSON.stringify(password)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('loginForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  await sleep(2000);
  await shot('12-home-light');

  await ev("document.getElementById('filesEntry').click()");
  await sleep(1800);
  await shot('13-files-light');
  console.log('条目:', await ev("document.querySelectorAll('.entry-row').length"));
  console.log('计算样式-卡片背景:', await ev("getComputedStyle(document.querySelector('.entry-list')).backgroundColor"));

  // 进「发布」看有没有图片可预览
  await ev(`(() => {
    var rows = Array.prototype.slice.call(document.querySelectorAll('.entry-row'));
    var t = rows.filter(function (r) { return /发布/.test(r.innerText); })[0];
    if (t) t.click();
  })()`);
  await sleep(1600);
  await shot('14-publish-light');

  // 手机视图
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(1200);
  await shot('15-files-mobile-light');

  // 暗色
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await media('dark');
  await sleep(900);
  await shot('16-files-dark');

  console.log('JS 异常:', JSON.stringify(errs.slice(0, 5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
