const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\neumorphism';
fs.mkdirSync(outDir, { recursive: true });

const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9405',
  '--user-data-dir=D:\\DSH\\work\\shots\\neu-cp-local4','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9405/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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
  const shot = async (name, clip) => {
    const params = { format: 'png' };
    if (clip) params.clip = clip;
    const s = await send('Page.captureScreenshot', params);
    if (s.result && s.result.data) { fs.writeFileSync(outDir + '\\' + name + '.png', Buffer.from(s.result.data, 'base64')); console.log('  shot', name); }
  };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 1) 工作室登录页
  await send('Page.navigate', { url: 'http://127.0.0.1:8811/' });
  await sleep(4000);
  await shot('L1-studio-login');

  // 强制显示主界面，检查 editorial 外壳
  await ev(`(() => {
    var login = document.getElementById('login-view');
    var main = document.getElementById('main-view');
    if (login) login.hidden = true;
    if (main) main.hidden = false;
  })()`);
  await sleep(800);
  await shot('L2-studio-shell');

  // 2) 主站
  await send('Page.navigate', { url: 'http://127.0.0.1:8812/' });
  await sleep(3000);
  await shot('L3-site-hero');
  await ev("var s=document.getElementById('work'); if(s) s.scrollIntoView();");
  await sleep(800);
  await shot('L4-site-work');
  await ev("var s=document.getElementById('sponsor'); if(s) s.scrollIntoView();");
  await sleep(800);
  await shot('L5-site-sponsor');

  // 3) 播放器
  await send('Page.navigate', { url: 'http://127.0.0.1:8813/player/local/' });
  await sleep(3000);
  await shot('L6-music-player');

  // 手机端
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(900);
  await shot('L7-music-mobile');
  await send('Page.navigate', { url: 'http://127.0.0.1:8812/' });
  await sleep(4000);
  await shot('L8-site-mobile');
  await send('Page.navigate', { url: 'http://127.0.0.1:8811/' });
  await sleep(4000);
  await shot('L9-studio-mobile');

  console.log('异常:', JSON.stringify(errs.slice(0, 5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
