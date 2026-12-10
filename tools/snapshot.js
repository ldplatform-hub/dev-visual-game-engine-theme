// 生成 snapshot.html：把界面、样式、脚本、数据、头像全部打进一个文件。
// 用途：手机或别的设备只读查看地图。不带口令，不能跑命令、不能写文件。
// 用法：先启动 node runtime/server.js，再 node tools/snapshot.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PORT = process.env.FREEBUFF_PORT || 3000;

async function main() {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/state`);
  if (!res.ok) throw new Error(`取不到 /api/state：HTTP ${res.status}`);
  const state = await res.json();

  const css = read('app.css');
  const buildings = read('buildings.js');
  const app = read('app.js');
  let html = read('index.html');

  const portrait = fs.readFileSync(path.join(ROOT, 'assets/img/chameleon.jpg')).toString('base64');

  const stub = `
window.__SNAPSHOT__ = true;
const __SNAP_STATE = ${JSON.stringify(state)};
window.fetch = function (u) {
  const s = String(u);
  const ok = (body) => Promise.resolve(new Response(JSON.stringify(body), {
    status: 200, headers: { 'content-type': 'application/json' },
  }));
  if (s.indexOf('/api/session') >= 0) return ok({ token: 'snapshot' });
  if (s.indexOf('/api/state') >= 0) return ok(__SNAP_STATE);
  return Promise.resolve(new Response(JSON.stringify({ error: '只读快照，不能跑命令或写文件' }), {
    status: 403, headers: { 'content-type': 'application/json' },
  }));
};
`;

  const extraCss = `
#snapbar{position:fixed;left:0;right:0;bottom:0;z-index:99;background:#1b1408;color:#ffcf7a;
  font:12px/1.6 "Microsoft YaHei",sans-serif;padding:7px 12px;border-top:1px solid #6b5220;text-align:center}
.toolbox,.composer{display:none!important}
#app{padding-bottom:34px}
`;

  html = html.replace('<link rel="stylesheet" href="app.css">', `<style>\n${css}\n${extraCss}\n</style>`);
  html = html.replace('assets/img/chameleon.jpg', `data:image/jpeg;base64,${portrait}`);
  html = html.replace('<script src="buildings.js"></script>', `<script>\n${buildings}\n</script>`);
  html = html.replace('<script src="app.js"></script>', `<script>\n${stub}\n${app}\n</script>`);
  html = html.replace('</body>', '<div id="snapbar">只读快照 · 手机查看用 · 跑命令和改文件请在本机打开</div>\n</body>');

  const out = path.join(ROOT, 'snapshot.html');
  fs.writeFileSync(out, html, 'utf8');
  console.log(`已生成 snapshot.html：${(Buffer.byteLength(html) / 1024).toFixed(0)} KB，物件 ${state.items.length} 个`);
}

main().catch((e) => {
  console.error('生成失败：' + e.message);
  process.exit(1);
});
