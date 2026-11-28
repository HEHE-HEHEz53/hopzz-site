const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const password = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\files';
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9381',
  '--user-data-dir=D:\\DSH\\work\\shots\\files-cp2','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9381/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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
  await send('Page.navigate', { url: 'https://f.hopzz.top/' });
  await sleep(2500);
  await shot('01-login');

  // 登录
  await ev(`(() => {
    var input = document.getElementById('password');
    input.value = ${JSON.stringify(password)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('loginForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  await sleep(2200);
  console.log('登录后可见屏:', await ev("Array.prototype.map.call(document.querySelectorAll('.screen'), function(s){return s.id + ':' + (s.hidden ? 'hidden' : 'show');}).join(', ')"));
  await shot('02-home');

  // 进入网盘
  await ev("document.getElementById('filesEntry').click()");
  await sleep(2000);
  console.log('目录条目数:', await ev("document.querySelectorAll('.entry-row').length"));
  console.log('面包屑:', await ev("(document.getElementById('breadcrumb').innerText || '').replace(/\\s+/g, ' ').trim()"));
  await shot('03-files');

  // 进「工作站」
  await ev(`(() => {
    var rows = Array.prototype.slice.call(document.querySelectorAll('.entry-row'));
    var target = rows.filter(function (r) { return /工作站/.test(r.innerText); })[0];
    if (target) target.click();
  })()`);
  await sleep(2000);
  console.log('工作站条目数:', await ev("document.querySelectorAll('.entry-row').length"));
  console.log('路径:', await ev("(document.getElementById('breadcrumb').innerText || '').replace(/\\s+/g, ' ').trim()"));
  await shot('04-subdir');

  // 返回上一层
  await ev(`(() => {
    var crumbs = Array.prototype.slice.call(document.querySelectorAll('.crumb'));
    if (crumbs.length > 1) crumbs[crumbs.length - 2].click();
  })()`);
  await sleep(1200);

  // 手机视图
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(1200);
  await shot('05-mobile-files');

  console.log('JS 异常:', JSON.stringify(errs.slice(0, 5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
