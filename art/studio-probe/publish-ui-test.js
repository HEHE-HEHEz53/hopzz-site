const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9354',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cp5','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9354/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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

  // 打开工作台 → 发布
  await ev("document.getElementById('workbench-btn').click()");
  await sleep(800);
  await ev("(Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='publish';})).click()");
  await sleep(1500);

  const before = await ev("document.querySelectorAll('.wb-pub-card').length");
  console.log('发布前卡片数:', before);

  // 点「新建发布」
  console.log('点新建:', await ev("(Array.prototype.find.call(document.querySelectorAll('button'), function(n){return n.textContent.indexOf('新建发布')>=0;})||{click:function(){}}).click ? 'ok':'no-btn'"));
  await sleep(600);
  console.log('表单出现:', await ev("!!document.querySelector('.wb-pub-form')"));

  // 填标题 + 创建
  await ev("var f=document.querySelector('.wb-pub-form'); var ti=f&&f.querySelector('input[type=text],input:not([type])'); if(ti){ti.value='工作台自动测试'; ti.dispatchEvent(new Event('input',{bubbles:true}));}");
  await sleep(200);
  console.log('点创建:', await ev("Array.prototype.find.call(document.querySelectorAll('.wb-pub-form button'), function(n){return /创建|保存/.test(n.textContent);}).click(); 'ok'"));
  await sleep(2500);
  const after = await ev("document.querySelectorAll('.wb-pub-card').length");
  console.log('发布后卡片数:', after);
  console.log('最新卡片标题:', await ev("var c=document.querySelector('.wb-pub-card'); c ? c.innerText.split('\\n')[0] : '(无)'"));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
