const { spawn } = require('node:child_process');
const CHROME = 'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9399','--user-data-dir=D:\\\\DSH\\\\work\\\\shots\\\\neu-cp5','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9399/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const errs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') { errs.push(m.params.exceptionDetails.text); }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setCookie', { name: 'hopzz_studio', value: '1795871871.2.06ed153dda4909627c7bce930d8bce8a9a278e4cc2f721153c5749329d1fd622', domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(6000);
  console.log('login hidden:', await ev("document.getElementById('login-view') ? document.getElementById('login-view').hidden : 'no-el'"));
  console.log('main hidden:', await ev("document.getElementById('main-view') ? document.getElementById('main-view').hidden : 'no-el'"));
  console.log('body color/bg:', await ev("getComputedStyle(document.body).color + ' / ' + getComputedStyle(document.body).backgroundColor"));
  console.log('topbar rect:', await ev("JSON.stringify((function(){var e=document.getElementById('topbar'); if(!e) return null; var r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,display:getComputedStyle(e).display,opacity:getComputedStyle(e).opacity,visibility:getComputedStyle(e).visibility};})())"));
  console.log('heading 文本:', await ev("(document.querySelector('.page-title, .brand-text, .project-card')||{}).textContent || '(无)'"));
  console.log('可见元素数:', await ev("document.querySelectorAll('body *').length"));
  console.log('异常:', JSON.stringify(errs.slice(0,3)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });