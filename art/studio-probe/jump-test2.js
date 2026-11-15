const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const projectId = process.argv[3];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9352',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cp3','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9352/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/#/p/' + projectId });
  await sleep(6500);

  console.log('login-view hidden:', await ev("var v=document.getElementById('login-view'); v ? v.hidden : 'no-el'"));
  console.log('main-view hidden:', await ev("var v=document.getElementById('main-view'); v ? v.hidden : 'no-el'"));
  console.log('hash:', await ev("location.hash || '(空)'"));
  console.log('detail hidden:', await ev("var v=document.getElementById('detail-view'); v ? v.hidden : 'no-el'"));
  console.log('detail 子节点数:', await ev("var v=document.getElementById('detail-view'); v ? v.children.length : -1"));
  console.log('模块锚点:', await ev("Array.prototype.map.call(document.querySelectorAll('[data-module-key]'), function(n){return n.id;}).join(',') || '(无)'"));
  console.log('getProject:', await ev("(window.StudioUI.getProject()||{}).id || '(null)'"));

  console.log('派发 jump:', await ev("document.dispatchEvent(new CustomEvent('studio:jump',{detail:{module:'piano-roll',id:'p1',label:'主歌',kind:'midi',meta:{}}})); 'ok'"));
  await sleep(1200);
  console.log('flash 元素:', await ev("(document.querySelector('.module-section.is-flash')||{}).id || '(无)'"));
  console.log('滚动位置:', await ev("Math.round(window.scrollY)"));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
