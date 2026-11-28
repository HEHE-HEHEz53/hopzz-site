// 直接用 stdio 和 stylekit-mcp 握手，确认 tools/list 能返回
const { spawn } = require('node:child_process');

const entry = process.argv[2];
if (!entry) {
  console.error('用法: node probe-mcp.js <dist/index.js>');
  process.exit(1);
}

const child = spawn(process.execPath, [entry], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env }
});

let buffer = '';
const messages = [];

child.stdout.on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      messages.push(msg);
      if (msg.id === 1) {
        console.log('initialize →', JSON.stringify(msg.result && msg.result.serverInfo || msg.result));
      } else if (msg.id === 2) {
        const tools = (msg.result && msg.result.tools) || [];
        console.log('tools/list →', tools.length, '个工具');
        tools.forEach((tool) => console.log('  -', tool.name, '|', (tool.description || '').slice(0, 60)));
      }
    } catch (err) {
      // 可能是分块协议，忽略解析失败的行
    }
  }
});

child.stderr.on('data', (chunk) => {
  const text = chunk.toString('utf8').trim();
  if (text) console.log('stderr:', text.slice(0, 300));
});

function send(payload) {
  child.stdin.write(JSON.stringify(payload) + '\n');
}

send({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'dsh-probe', version: '1.0.0' }
  }
});

setTimeout(() => send({ jsonrpc: '2.0', method: 'notifications/initialized' }), 600);
setTimeout(() => send({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), 1200);

setTimeout(() => {
  console.log('收到消息总数:', messages.length);
  child.kill();
  process.exit(messages.length ? 0 : 1);
}, 9000);
