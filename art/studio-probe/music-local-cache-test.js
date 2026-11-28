// 本地确定性验证：流式播放 → 后台缓存 → 重载命中 blob
const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const URL_PAGE = 'http://127.0.0.1:8813/player/local/';
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--autoplay-policy=no-user-gesture-required','--remote-debugging-port=9416','--user-data-dir=D:\\DSH\\work\\shots\\music-local-cp','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9416/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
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

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await send('Page.navigate', { url: URL_PAGE });
  await sleep(2500);
  console.log('--- 首次加载 ---');
  console.log('audio.src:', await ev("(document.getElementById('audio').src||'').slice(0,52)"));
  console.log('是 blob:', await ev("(document.getElementById('audio').src||'').startsWith('blob:')"));
  console.log('duration:', await ev("Math.round(document.getElementById('audio').duration)"));
  console.log('badge:', await ev("(document.getElementById('cacheBadge')||{}).textContent || '(无)'"));
  console.log('loading:', await ev("document.getElementById('app').classList.contains('is-loading')"));

  // 等后台缓存（6s 延迟 + 下载）
  await sleep(9000);
  console.log('--- 后台缓存后 ---');
  console.log('缓存条数:', await ev("caches.open('hopzz-music-audio-v1').then(c=>c.keys()).then(k=>k.length)"));
  console.log('badge:', await ev("(document.getElementById('cacheBadge')||{}).textContent || '(无)'"));

  // 重载 → 应走 blob
  await send('Page.navigate', { url: URL_PAGE });
  await sleep(2500);
  console.log('--- 重载 ---');
  console.log('audio.src:', await ev("(document.getElementById('audio').src||'').slice(0,26)"));
  console.log('是 blob:', await ev("(document.getElementById('audio').src||'').startsWith('blob:')"));
  console.log('duration:', await ev("Math.round(document.getElementById('audio').duration)"));
  console.log('badge:', await ev("(document.getElementById('cacheBadge')||{}).textContent || '(无)'"));
  console.log('异常:', JSON.stringify(errs.slice(0, 4)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
