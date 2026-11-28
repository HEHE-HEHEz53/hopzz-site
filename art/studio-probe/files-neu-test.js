const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\files';
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9390',
  '--user-data-dir=D:\\DSH\\work\\shots\\files-cp5','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9390/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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
  await send('Network.setCookie', { name: 'hopzz_files', value: cookie, domain: 'f.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://f.hopzz.top/' });
  await sleep(3000);
  console.log('当前视图:', await ev("Array.prototype.map.call(document.querySelectorAll('.screen'), function(s){return s.id+':'+(s.hidden?'hidden':'show');}).join(', ')"));
  await shot('21-neu-home');

  // 进入网盘
  await ev("document.getElementById('filesEntry').click()");
  await sleep(2200);
  console.log('条目数:', await ev("document.querySelectorAll('.entry-row').length"));
  console.log('隐藏开关存在:', await ev("!!document.getElementById('hiddenToggle')"));
  await shot('22-neu-files');

  // 进「快速上传」看 .7z
  await ev(`(() => {
    var rows = Array.prototype.slice.call(document.querySelectorAll('.entry-row'));
    var t = rows.filter(function (r) { return /快速上传/.test(r.innerText); })[0];
    if (t) t.click();
  })()`);
  await sleep(1800);
  console.log('快速上传条目:', await ev("Array.prototype.map.call(document.querySelectorAll('.entry-name'), function(n){return n.textContent;}).join(' | ')"));
  console.log('图标类型:', await ev("Array.prototype.map.call(document.querySelectorAll('.entry-icon'), function(n){return n.className.replace('entry-icon ','');}).join(' | ')"));
  await shot('23-neu-7z');

  // 切换隐藏文件
  await ev("document.getElementById('hiddenToggle').click()");
  await sleep(1500);
  console.log('隐藏开关状态:', await ev("document.getElementById('hiddenToggle').classList.contains('is-on')"));
  console.log('切换后条目:', await ev("Array.prototype.map.call(document.querySelectorAll('.entry-name'), function(n){return n.textContent;}).join(' | ')"));
  await shot('24-neu-hidden-on');

  // 手机视图
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(1200);
  await shot('25-neu-mobile');

  console.log('JS 异常:', JSON.stringify(errs.slice(0, 5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
