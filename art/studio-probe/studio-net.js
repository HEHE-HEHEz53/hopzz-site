const { spawn } = require('node:child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9400',
  '--user-data-dir=D:\\DSH\\work\\shots\\neu-cp6','about:blank'], { stdio: 'ignore' });
(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9400/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  const responses = []; const logs = []; const exceptions = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Network.responseReceived') {
      const r = m.params.response;
      if (r.url.indexOf('/api/') >= 0 || r.status >= 400) responses.push(r.status + ' ' + r.url.replace('https://studio.hopzz.top', ''));
    } else if (m.method === 'Log.entryAdded') {
      logs.push(m.params.entry.level + ': ' + m.params.entry.text);
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      exceptions.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };

  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(7000);

  console.log('main hidden:', await ev("document.getElementById('main-view').hidden"));
  console.log('login hidden:', await ev("document.getElementById('login-view').hidden"));
  console.log('toast 文本:', await ev("(document.querySelector('.toast')||{}).textContent || '(无)'"));
  console.log('API 响应:');
  responses.slice(0, 15).forEach((r) => console.log('  ', r));
  console.log('日志:', JSON.stringify(logs.slice(0, 8)));
  console.log('异常:', JSON.stringify(exceptions.slice(0, 5)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
