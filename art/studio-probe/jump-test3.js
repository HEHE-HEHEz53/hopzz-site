const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const projectId = process.argv[3] || '';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9353',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cp4','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9353/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });

  // 先打开首页
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(7000);
  console.log('首页 login hidden:', await ev("document.getElementById('login-view').hidden"));
  console.log('首页 main hidden:', await ev("document.getElementById('main-view').hidden"));
  console.log('首页 hash:', await ev("location.hash || '(空)'"));
  console.log('首页 wall 子卡片:', await ev("document.querySelectorAll('.project-card').length"));
  console.log('异常:', JSON.stringify(errors.slice(0,3)));

  // 再跳项目
  await ev("location.hash = '#/p/" + projectId + "'");
  await sleep(4000);
  console.log('--- 项目页 ---');
  console.log('detail hidden:', await ev("document.getElementById('detail-view').hidden"));
  console.log('模块锚点:', await ev("Array.prototype.map.call(document.querySelectorAll('[data-module-key]'), function(n){return n.id;}).join(',') || '(无)'"));
  console.log('getProject:', await ev("(window.StudioUI.getProject()||{}).id || '(null)'"));

  await ev("document.dispatchEvent(new CustomEvent('studio:jump',{detail:{module:'piano-roll',id:'p1',label:'主歌',kind:'midi',meta:{}}}));");
  await sleep(900);
  console.log('flash:', await ev("(document.querySelector('.module-section.is-flash')||{}).id || '(无)'"));
  console.log('scrollY:', await ev("Math.round(window.scrollY)"));
  console.log('异常2:', JSON.stringify(errors.slice(0,5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
