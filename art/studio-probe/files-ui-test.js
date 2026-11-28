const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9380','--user-data-dir=D:\\\\DSH\\\\work\\\\shots\\\\files-cp','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9380/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://f.hopzz.top/' });
  await sleep(3500);
  let s = await send('Page.captureScreenshot', { format: 'png' });
  if (s.result && s.result.data) { fs.writeFileSync('D:\\\\DSH\\\\work\\\\shots\\\\files-login.png', Buffer.from(s.result.data, 'base64')); console.log('shot login'); }
  console.log('登录页内容:', await ev("(document.body.innerText||'').replace(/\\n+/g,' | ').slice(0,120)"));
  console.log('JS 异常:', JSON.stringify(errs.slice(0,3)));
  // 登录
  console.log('登录结果:', await ev("fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:'7St73By3liYOJi'})}).then(r=>r.json()).then(d=>JSON.stringify(d))"));
  await sleep(500);
  await send('Page.reload');
  await sleep(4000);
  console.log('登录后页面:', await ev("(document.body.innerText||'').replace(/\\n+/g,' | ').slice(0,200)"));
  s = await send('Page.captureScreenshot', { format: 'png' });
  if (s.result && s.result.data) { fs.writeFileSync('D:\\\\DSH\\\\work\\\\shots\\\\files-browse.png', Buffer.from(s.result.data, 'base64')); console.log('shot browse'); }
  console.log('JS 异常2:', JSON.stringify(errs.slice(0,5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });