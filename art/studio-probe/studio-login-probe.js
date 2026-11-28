const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9401',
  '--user-data-dir=D:\\DSH\\work\\shots\\neu-cp7','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9401/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  const responses = []; const logs = []; const exceptions = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Network.responseReceived') {
      const r = m.params.response;
      responses.push(r.status + ' ' + r.url.replace('https://studio.hopzz.top', '').slice(0, 70));
    } else if (m.method === 'Log.entryAdded') {
      logs.push(m.params.entry.level + ': ' + m.params.entry.text.slice(0, 160));
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      exceptions.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };

  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(28000);

  console.log('readyState:', await ev('document.readyState'));
  console.log('脚本数:', await ev("document.querySelectorAll('script').length"));
  console.log('login hidden:', await ev("document.getElementById('login-view') ? document.getElementById('login-view').hidden : 'no-el'"));
  console.log('login 卡片 rect:', await ev("JSON.stringify((function(){var e=document.querySelector('.login-card');if(!e)return null;var r=e.getBoundingClientRect();var s=getComputedStyle(e);return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),opacity:s.opacity,visibility:s.visibility,display:s.display,color:s.color,bg:s.backgroundColor};})())"));
  console.log('body 子节点:', await ev("Array.prototype.map.call(document.body.children, function(n){return n.tagName+'.'+(n.className||'').toString().slice(0,24);}).join(' | ')"));
  console.log('--- 资源（前 12）---');
  responses.slice(0, 30).forEach((r) => console.log('  ', r));
  console.log('--- 日志 ---');
  logs.slice(0, 8).forEach((l) => console.log('  ', l));
  console.log('--- 异常 ---', JSON.stringify(exceptions.slice(0, 4)));
  const s = await send('Page.captureScreenshot', { format: 'png' });
  if (s.result && s.result.data) { fs.writeFileSync('D:\\DSH\\work\\shots\\neumorphism\\studio-login.png', Buffer.from(s.result.data, 'base64')); console.log('shot studio-login'); }
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
