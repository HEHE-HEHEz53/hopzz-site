const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9356',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cp7','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9356/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const errs = []; const netFail = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errs.push((d.exception && (d.exception.description || d.exception.value)) || d.text); }
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) { netFail.push(m.params.response.status + ' ' + m.params.response.url); }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(6500);

  console.log('StudioPanels 存在:', await ev("typeof window.StudioPanels"));
  await ev("document.getElementById('workbench-btn').click()");
  await sleep(700);
  console.log('点击发布 tab:', await ev("var t=Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='publish';}); t ? (t.click(),'ok') : 'no-tab'"));
  await sleep(2500);
  console.log('激活 tab:', await ev("(document.querySelector('.ws-tab.is-active')||{}).textContent || '(无)'"));
  console.log('body 文本前 120:', await ev("(document.querySelector('.ws-body')||{}).innerText ? document.querySelector('.ws-body').innerText.slice(0,120).replace(/\\n/g,' | ') : '(空)'"));
  console.log('body 子节点:', await ev("var b=document.querySelector('.ws-body'); b ? b.children.length : -1"));
  console.log('第一子节点 class:', await ev("var b=document.querySelector('.ws-body'); b && b.children[0] ? b.children[0].className : '(无)'"));
  console.log('JS 异常:', JSON.stringify(errs.slice(0, 4)));
  console.log('HTTP 失败:', JSON.stringify(netFail.slice(0, 6)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
