const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9425','--user-data-dir=D:\\\\DSH\\\\work\\\\shots\\\\kagae-newui-cp','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9425/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : null; };
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); if (s.result && s.result.data) { fs.writeFileSync('D:\\DSH\\work\\shots\\neumorphism\\' + name + '.png', Buffer.from(s.result.data, 'base64')); console.log('shot', name); } };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 880, deviceScaleFactor: 1, mobile: false });

  await send('Page.navigate', { url: 'https://kagae.hopzz.top/' }); await sleep(2500); await shot('K9-home-light');
  await send('Page.navigate', { url: 'https://acct.hopzz.top/login' }); await sleep(2000); await shot('K10-login-light');

  await send('Network.setCookie', { name: 'kagae_chat_session', value: 'Fc71qmXTwDXbmTemKBPg345OnOV7opbET7CaBTFJUSU', domain: 'kagae.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://kagae.hopzz.top/chat/' }); await sleep(3000);
  await ev("document.getElementById('input').value='你好，你是哪个型号？'; document.getElementById('composer').dispatchEvent(new Event('submit'))");
  await sleep(2500); await shot('K11-chat-light');

  await send('Network.setCookie', { name: 'kagae_b_session', value: 'Omxmuq-NlNqhlZviRaA6NN_hKwamHSSVOaDaOk2JaX0', domain: 'kagae.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://kagae.hopzz.top/api' }); await sleep(2500);
  await ev("document.querySelector('[data-tab=\\\"billing\\\"]').click()"); await sleep(2000); await shot('K12-portal-billing');
  console.log('done');
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });