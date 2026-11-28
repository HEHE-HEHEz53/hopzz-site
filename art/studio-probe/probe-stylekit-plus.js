// 直接和 stylekit-plus 服务握手，验证 9 个工具与扩展工具的真实返回
const { spawn } = require('node:child_process');

const entry = process.argv[2];
const child = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });

let buf = '';
const seen = [];

child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id === 1) console.log('initialize →', JSON.stringify(msg.result && msg.result.serverInfo));
    if (msg.id === 2) {
      const tools = (msg.result && msg.result.tools) || [];
      console.log('tools/list →', tools.length, '个');
      tools.forEach((t) => console.log('  -', t.name));
    }
    if (msg.id === 3) {
      const text = ((msg.result && msg.result.content) || [{}])[0].text || '';
      console.log('stylekit_css → 前 220 字:\n' + text.slice(0, 220));
    }
    if (msg.id === 4) {
      const text = ((msg.result && msg.result.content) || [{}])[0].text || '';
      console.log('stylekit_status →\n' + text.slice(0, 400));
    }
    seen.push(msg.id);
  }
});

child.stderr.on('data', (c) => {
  const t = c.toString('utf8').trim();
  if (t) console.log('stderr:', t.slice(0, 200));
});

function send(o) { child.stdin.write(JSON.stringify(o) + '\n'); }

send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'probe', version: '1' } } });
setTimeout(() => send({ jsonrpc: '2.0', method: 'notifications/initialized' }), 300);
setTimeout(() => send({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), 600);
setTimeout(() => send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'stylekit_css', arguments: { slug: 'neumorphism' } } }), 900);
setTimeout(() => send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'stylekit_status', arguments: {} } }), 1500);
setTimeout(() => {
  console.log('收到响应 id:', seen.join(','));
  child.kill();
  process.exit(seen.includes(3) ? 0 : 1);
}, 12000);
