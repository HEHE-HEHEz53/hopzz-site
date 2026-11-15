const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9358',
  '--user-data-dir=D:\\DSH\\work\\shots\\site-cp','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9358/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : null; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://hopzz.top/' + (process.argv[2] || '') });
  await sleep(7000);
  await ev("var s=document.getElementById('work'); if(s) s.scrollIntoView();");
  await sleep(1500);
  console.log('API works:', await ev("fetch('/api/works').then(function(r){return r.json();}).then(function(d){return (d.works||[]).length;})"));
  console.log('作品卡片数:', await ev("document.querySelectorAll('#worksGrid > *').length"));
  console.log('前两张卡片文本:', await ev("Array.prototype.slice.call(document.querySelectorAll('#worksGrid > *'),0,3).map(function(n){return n.innerText.replace(/\\n/g,' / ').slice(0,60);}).join(' || ')"));
  const s = await send('Page.captureScreenshot', { format: 'png' });
  if (s.result && s.result.data) { fs.writeFileSync('D:\\DSH\\work\\shots\\site-works.png', Buffer.from(s.result.data, 'base64')); console.log('shot site-works.png'); }
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
