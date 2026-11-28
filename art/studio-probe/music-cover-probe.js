const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9396',
  '--user-data-dir=D:\\DSH\\work\\shots\\neu-cp2','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9396/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://music.hopzz.top/player/3f62b628-b19c-43b5-852f-11d58a5190e4/' });
  await sleep(4500);
  console.log(await ev(`(() => {
    const wrap = document.querySelector('.cover-wrap');
    const img = document.querySelector('.cover');
    const wr = wrap.getBoundingClientRect();
    const ir = img.getBoundingClientRect();
    return JSON.stringify({
      wrap: [Math.round(wr.width), Math.round(wr.height)],
      img: [Math.round(ir.width), Math.round(ir.height)],
      natural: [img.naturalWidth, img.naturalHeight],
      complete: img.complete,
      src: (img.currentSrc || img.src || '').slice(0, 60),
      objectFit: getComputedStyle(img).objectFit,
      defaultView: document.querySelector('.stage') ? 'has-stage' : 'no-stage'
    });
  })()`));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
