const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9421','--user-data-dir=D:\\\\DSH\\\\work\\\\shots\\\\kagae-admin-cp','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9421/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setCookie', { name: 'kagae_admin_session', value: 'WlzXccc-NDbVnlaocpqu4t_jnib_Jizept7P6uTXER4', domain: 'kagae.hopzz.top', path: '/', secure: true, httpOnly: true });
  for (const [name, url, tab] of [['K3-admin-models','https://kagae.hopzz.top/admin/','models'],['K4-admin-login','https://kagae.hopzz.top/admin/login','']]) {
    await send('Page.navigate', { url });
    await sleep(3000);
    if (tab) { await send('Runtime.evaluate', { expression: "document.querySelector('[data-tab=\\\"models\\\"]').click()" }); await sleep(1500); }
    const s = await send('Page.captureScreenshot', { format: 'png' });
    if (s.result && s.result.data) { fs.writeFileSync('D:\\DSH\\work\\shots\\neumorphism\\' + name + '.png', Buffer.from(s.result.data, 'base64')); console.log('shot', name); }
  }
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });