const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9398','--user-data-dir=D:\\DSH\\work\\shots\\neu-cp4','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9398/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://music.hopzz.top/player/3f62b628-b19c-43b5-852f-11d58a5190e4/' });
  await sleep(7000);
  console.log('decode 结果:', await ev(`document.querySelector('.cover').decode().then(function(){return 'ok';}).catch(function(e){return 'fail:'+e.message;})`));
  console.log('rect:', await ev(`JSON.stringify((function(){var r=document.querySelector('.cover').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};})())`));
  const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 140, y: 130, width: 440, height: 450, scale: 2 } });
  if (s.result && s.result.data) { fs.writeFileSync('D:\\DSH\\work\\shots\\neumorphism\\cover-clip.png', Buffer.from(s.result.data, 'base64')); console.log('clip shot'); }
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });