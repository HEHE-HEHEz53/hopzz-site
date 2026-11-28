// 全面测试 stylekit-plus 的 9 个工具
const { spawn } = require('node:child_process');
const entry = process.argv[2];
const child = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });

let buf = '';
let id = 0;
const results = [];

child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id === 1) return;
    if (!msg.result) { results.push([msg.id, 'ERR ' + JSON.stringify(msg.error || msg.result)]); return; }
    const text = ((msg.result.content || [{}])[0].text || '').replace(/\n+/g, ' | ');
    results.push([msg.id, (msg.result.isError ? 'ISERR ' : '') + text.slice(0, 200)]);
  }
});

child.stderr.on('data', (c) => {
  const t = c.toString('utf8').trim();
  if (t && !t.startsWith('[stylekit-plus] v')) console.log('stderr:', t.slice(0, 160));
});

function send(method, params, cb) {
  id += 1;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  if (cb) cb(id);
}

send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'probe', version: '1' } });
setTimeout(() => send('notifications/initialized', {}), 200);

const calls = [
  ['stylekit_get_style', { slug: 'watercolor-style', include: ['tokens'] }],
  ['stylekit_get_style', { slug: 'editorial', include: ['recipe'], component: 'button' }],
  ['stylekit_lint_code', { slug: 'neumorphism', code: '<button class="shadow-lg rounded-none bg-white text-black">x</button>', checkRequired: ['button'] }],
  ['stylekit_compare', { slugs: ['watercolor-style', 'editorial', 'ukiyo-e-digital'] }],
  ['stylekit_search_styles', { query: 'glass', limit: 3 }],
  ['stylekit_save_css', { slug: 'ukiyo-e-digital', path: 'shots/stylekit-test.css' }],
  ['stylekit_list_assets', { kind: 'style', limit: 2 }],
  ['stylekit_get_asset', { kind: 'style', id: 'editorial' }],
];

calls.forEach(([name, args], idx) => {
  setTimeout(() => send('tools/call', { name, arguments: args }), 500 + idx * 900);
});

setTimeout(() => {
  console.log('=== 工具结果 ===');
  results.forEach(([rid, text]) => console.log(`#${rid} ${text}\n`));
  child.kill();
  process.exit(0);
}, 12000);
