// 本地静态服务器：用于在没有后端的情况下验证纯前端样式
// 用法: node serve-static.js <rootDir> <port> <mode:studio|site>
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const url = require('node:url');

const root = process.argv[2];
const port = Number(process.argv[3] || 8080);
const mode = process.argv[4] || 'studio';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2'
};

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url);
  const pathname = decodeURIComponent(parsed.pathname || '/');

  if (pathname.startsWith('/api/')) {
    if (mode === 'studio') {
      if (pathname === '/api/me' || pathname === '/api/session') return json(res, 401, { ok: false });
      if (pathname === '/api/modules') return json(res, 200, { ok: true, modules: [] });
      if (pathname === '/api/projects') return json(res, 200, { ok: true, projects: [], total: 0 });
      return json(res, 200, { ok: true });
    }
    if (mode === 'music') {
      if (pathname.indexOf('/api/track/') === 0) {
        return json(res, 200, { ok: true, track: {
          id: 'local', title: '不器用なピアノ', artist: 'HEHEz53', album: 'HEHEz53',
          duration: 220, hasCover: true, hasLyrics: true, audioUrl: ''
        }});
      }
      if (pathname.indexOf('/api/lyrics/') === 0) {
        return json(res, 200, { ok: true, meta: {}, hasTranslation: true, lines: [
          { time: 20.14, text: '窓辺に置いた　冷めかけの紅茶' },
          { time: 24.26, text: '言えなかった言葉が　まだ胸にある' },
          { time: 29.87, text: '君が笑うたび　少し困るんだ' },
          { time: 33.94, text: 'いつもの帰り道　遠回りしよう' },
          { time: 39.32, text: '歩幅を合わせて　坂を下りたら' }
        ], translation: [
          { time: 20.14, text: '窗边放着的 那杯渐渐冷却的红茶' },
          { time: 24.26, text: '没能说出口的话 还留在胸口' },
          { time: 29.87, text: '每次你笑起来 我都有些不知所措' },
          { time: 33.94, text: '就走平时的回家路 绕一点远路吧' },
          { time: 39.32, text: '把脚步放慢与你并肩 走下那段坡道' }
        ] });
      }
      if (pathname.indexOf('/api/cover/') === 0) {
        const cover = path.join(root, '_local', 'cover.jpg');
        if (fs.existsSync(cover)) {
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
          fs.createReadStream(cover).pipe(res);
          return;
        }
      }
      return json(res, 200, { ok: true });
    }
    if (mode === 'site') {
      if (pathname === '/api/works') return json(res, 200, { ok: true, works: [] });
      if (pathname === '/api/publications') return json(res, 200, { ok: true, publications: [] });
      if (pathname === '/api/live' || pathname === '/api/stats') return json(res, 200, { ok: true });
      return json(res, 200, { ok: true });
    }
    return json(res, 200, { ok: true });
  }

  // 前端页面用绝对路径 /static/xxx，本地把前缀剥掉
  let relPath = pathname;
  if (relPath === '/' || relPath === '') {
    relPath = mode === 'music' ? '/player.html' : '/index.html';
  } else if (relPath.indexOf('/static/') === 0) {
    relPath = relPath.slice('/static'.length);
  } else if (mode === 'music' && /^\/player\/[^/]+\/?$/.test(relPath)) {
    relPath = '/player.html';
  }
  let target = path.join(root, relPath);
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  if (!fs.existsSync(target)) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(target).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`local static server: http://127.0.0.1:${port}/  root=${root} mode=${mode}`);
});
