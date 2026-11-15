const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9357',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cp8','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9357/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(6500);

  await ev("document.getElementById('workbench-btn').click()");
  await sleep(700);
  await ev("Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='publish';}).click()");
  await sleep(2000);
  console.log('发布前卡片数:', await ev("document.querySelectorAll('.wb-pub-card').length"));

  // 用文本找按钮
  const clickNew = "var b=Array.prototype.find.call(document.querySelectorAll('button'), function(n){return n.textContent.indexOf('新建发布')>=0 && n.offsetParent;}); b ? (b.click(), b.className) : 'not-found'";
  console.log('点新建:', await ev(clickNew));
  await sleep(1000);
  console.log('表单出现:', await ev("!!document.querySelector('.wb-pub-form')"));
  console.log('表单输入框数:', await ev("document.querySelectorAll('.wb-pub-form input').length"));

  await ev("var i=document.querySelector('.wb-pub-form input'); if(i){i.value='工作台自动测试'+Date.now()%10000; i.dispatchEvent(new Event('input',{bubbles:true})); }");
  await sleep(300);
  console.log('点创建:', await ev("var b=Array.prototype.find.call(document.querySelectorAll('.wb-pub-form button'), function(n){return /创建发布/.test(n.textContent);}); b ? (b.click(),'clicked') : 'not-found'"));
  await sleep(3000);
  console.log('发布后卡片数:', await ev("document.querySelectorAll('.wb-pub-card').length"));
  console.log('首卡:', await ev("var c=document.querySelector('.wb-pub-card'); c ? c.innerText.replace(/\\n/g,' | ').slice(0,80) : '(无)'"));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
