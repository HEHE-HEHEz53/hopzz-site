const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const projectId = process.argv[3] || '';
const outDir = 'D:\\DSH\\work\\shots\\studio';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9350',
  '--user-data-dir=D:\\DSH\\work\\shots\\studio-cp','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9350/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'ERR:' + r.result.exceptionDetails.text;
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    if (s.result && s.result.data) {
      fs.writeFileSync(outDir + '\\' + name + '.png', Buffer.from(s.result.data, 'base64'));
      console.log('  shot', name);
    }
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/#/p/' + projectId });
  await sleep(6000);

  console.log('登录态:', await ev("document.getElementById('main-view') && !document.getElementById('main-view').hidden"));
  console.log('工作台按钮:', await ev("!!document.getElementById('workbench-btn')"));
  await shot('01-project');

  // 打开工作台
  await ev("document.getElementById('workbench-btn').click()");
  await sleep(1500);
  console.log('工作台打开:', await ev("!!document.querySelector('.ws-overlay.is-open')"));
  console.log('控制台轨道数:', await ev("document.querySelectorAll('.cn-track').length || document.querySelectorAll('[class*=\"cn-\"]').length"));
  await shot('02-console');

  const tabs = ['repo', 'publish', 'merge', 'system'];
  for (const tab of tabs) {
    await ev("(Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='" + tab + "';}) || {}).click && Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='" + tab + "';}).click()");
    await sleep(1800);
    console.log('tab ' + tab + ':', await ev("(document.querySelector('.ws-body')||{}).innerText ? document.querySelector('.ws-body').innerText.slice(0,80).replace(/\\n/g,' | ') : '(空)'"));
    await shot('03-' + tab);
  }

  // 回到控制台，点第一个片段 → 应关闭工台并定位到插件
  await ev("(Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='console';})).click()");
  await sleep(1500);
  console.log('点击片段');
  await ev("var c=document.querySelector('.cn-clip'); if(c){c.click();}");
  await sleep(1800);
  console.log('工台已关闭:', await ev("!document.querySelector('.ws-overlay.is-open')"));
  console.log('定位结果:', await ev("(document.querySelector('.module-section.is-flash')||{}).id || '(未定位)'"));
  console.log('当前 hash:', await ev("location.hash"));
  await shot('04-after-jump');
  console.log('JS 异常:', JSON.stringify(errors.slice(0, 5), null, 2));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
