const { spawn } = require('node:child_process');
const fs = require('node:fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const cookie = process.argv[2];
const projectId = process.argv[3];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const outDir = 'D:\\DSH\\work\\shots\\studio';

const child = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--remote-debugging-port=9360',
  '--autoplay-policy=no-user-gesture-required','--user-data-dir=D:\\DSH\\work\\shots\\studio-cpa','about:blank'], { stdio: 'ignore' });

(async () => {
  let target;
  for (let i = 0; i < 80; i++) { await sleep(300);
    try { const list = await (await fetch('http://127.0.0.1:9360/json')).json(); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const errs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errs.push((d.exception && (d.exception.description || d.exception.value)) || d.text); }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const send = (m, p) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'ERR:' + r.result.exceptionDetails.text : null); };
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    if (s.result && s.result.data) { fs.writeFileSync(outDir + '\\' + name + '.png', Buffer.from(s.result.data, 'base64')); console.log('  shot', name); }
  };

  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Network.setCookie', { name: 'hopzz_studio', value: cookie, domain: 'studio.hopzz.top', path: '/', secure: true, httpOnly: true });
  await send('Page.navigate', { url: 'https://studio.hopzz.top/' });
  await sleep(6500);

  // 进入项目
  await ev("location.hash = '#/p/" + projectId + "'");
  await sleep(3500);
  console.log('项目页模块:', await ev("Array.prototype.map.call(document.querySelectorAll('[data-module-key]'), function(n){return n.getAttribute('data-module-key');}).join(',')"));

  // 打开工作台 → 编曲
  await ev("document.getElementById('workbench-btn').click()");
  await sleep(800);
  await ev("Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='arrange';}).click()");
  await sleep(2200);

  console.log('编曲面板:', await ev("!!document.querySelector('.ag')"));
  console.log('素材片段数:', await ev("document.querySelectorAll('.ag-chip').length"));
  console.log('片段名:', await ev("Array.prototype.map.call(document.querySelectorAll('.ag-chip-label'), function(n){return n.textContent;}).join(', ')"));
  await shot('05-arrange-empty');

  // 模拟拖拽：chip → track 的 4 秒位置
  const dragResult = await ev(`(() => {
    var chip = document.querySelector('.ag-chip');
    var track = document.querySelector('.ag-track');
    if (!chip || !track) return 'missing ' + !!chip + ' ' + !!track;
    var dt = new DataTransfer();
    chip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    var rect = track.getBoundingClientRect();
    var x = rect.left + 4 * 42; // 4 秒（默认 42px/s）
    track.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt, clientX: x, clientY: rect.top + 40 }));
    track.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt, clientX: x, clientY: rect.top + 40 }));
    return 'dropped';
  })()`);
  console.log('拖拽:', dragResult);
  await sleep(1500);
  console.log('歌曲轨片段数:', await ev("document.querySelectorAll('.ag-item').length"));
  console.log('片段位置/宽度:', await ev("var n=document.querySelector('.ag-item'); n ? n.style.left + ' / ' + n.style.width : '(无)'"));
  console.log('状态:', await ev("(document.querySelector('.ag-status')||{}).textContent || '(无)'"));
  await shot('06-arrange-dropped');

  // 试听
  await ev("document.querySelector('[data-act=\"play\"]').click()");
  await sleep(1800);
  console.log('播放状态:', await ev("(document.querySelector('.ag-status')||{}).textContent || '(无)'"));
  console.log('播放头位置:', await ev("(document.querySelector('.ag-playhead')||{}).style ? document.querySelector('.ag-playhead').style.left : '(无)'"));
  await shot('07-arrange-playing');
  await ev("Array.prototype.find.call(document.querySelectorAll('.ag-btn'), function(n){return n.textContent.indexOf('停止')>=0;}).click()");
  await sleep(500);

  // 校验持久化
  console.log('持久化校验:', await ev("fetch('/api/projects/" + projectId + "/arrangement',{credentials:'same-origin'}).then(function(r){return r.json();}).then(function(d){return d.items.length + ' 条, 首条 start=' + (d.items[0] ? d.items[0].start : '-');})"));
  console.log('JS 异常:', JSON.stringify(errs.slice(0, 4)));
  ws.close(); child.kill();
})().catch(e => { console.error(e); child.kill(); });
