const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const studioCookie = process.argv[2] || '';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\neumorphism';
fs.mkdirSync(outDir, { recursive: true });

const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9395',
  '--user-data-dir=D:\\DSH\\work\\shots\\neu-cp','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9395/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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

  if (studioCookie) {
    await send('Network.setCookie', { name: 'hopzz_studio', value: studioCookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  }

  // 1) 工作室
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(5500);
  console.log('工作室 body 背景:', await ev("getComputedStyle(document.body).backgroundColor"));
  await shot('studio-home');

  // 打开工作台看控制台/编曲
  await ev("document.getElementById('workbench-btn') && document.getElementById('workbench-btn').click()");
  await sleep(1200);
  await shot('studio-workbench');

  // 2) 播放器
  const track = '3f62b628-b19c-43b5-852f-11d58a5190e4';
  await send('Page.navigate', { url: 'https://music.hopzz.top/player/' + track + '/' });
  await sleep(4500);
  console.log('播放器 body 背景:', await ev("getComputedStyle(document.body).backgroundColor"));
  await shot('music-player');

  // 3) 主站
  await send('Page.navigate', { url: 'https://hopzz.top/' });
  await sleep(5000);
  console.log('主站 body 背景:', await ev("getComputedStyle(document.body).backgroundColor"));
  await shot('site-hero');
  await ev("var s=document.getElementById('work'); if(s) s.scrollIntoView();");
  await sleep(1200);
  await shot('site-work');

  console.log('JS 异常:', JSON.stringify(errs.slice(0, 6)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
