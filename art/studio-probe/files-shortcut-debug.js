const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const password = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9383',
  '--user-data-dir=D:\\DSH\\work\\shots\\files-cp4','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9383/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'https://f.hopzz.top/' });
  await sleep(2500);
  console.log('资源版本:', await ev("Array.prototype.map.call(document.querySelectorAll('script,link'), function(n){return n.getAttribute('src')||n.getAttribute('href');}).filter(Boolean).join(' ')"));
  console.log('homeShortcuts 元素:', await ev("!!document.getElementById('homeShortcuts')"));
  await ev(`(() => {
    var input = document.getElementById('password');
    input.value = ${JSON.stringify(password)};
    document.getElementById('loginForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  await sleep(2600);
  console.log('home 显示:', await ev("!document.getElementById('homeView').hidden"));
  console.log('快捷区 hidden:', await ev("var el=document.getElementById('homeShortcuts'); el ? el.hidden : 'no-el'"));
  console.log('快捷区子节点:', await ev("var el=document.getElementById('homeShortcuts'); el ? el.children.length : -1"));
  console.log('快捷区 innerText:', await ev("var el=document.getElementById('homeShortcuts'); el ? el.innerText.replace(/\\n/g,' | ') : '-'"));
  console.log('手动 fetch /api/list:', await ev("fetch('/api/list?path=%2F').then(r=>r.json()).then(d=>JSON.stringify({ok:d.ok, n:(d.entries||[]).length}))"));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
