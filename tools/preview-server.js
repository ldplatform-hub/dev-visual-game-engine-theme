// 只读查看服务器：给手机或别的设备看地图快照。
// 只发 snapshot.html 一个文件，没有 /api，没有口令，不能跑命令、不能写文件。
// 用法：node tools/preview-server.js   （默认 0.0.0.0:3000）

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'snapshot.html');
const PORT = Number(process.env.PREVIEW_PORT || 3000);
const HOST = process.env.PREVIEW_HOST || '0.0.0.0';

http
  .createServer((req, res) => {
    if (req.method !== 'GET') {
      res.writeHead(405).end('只读');
      return;
    }
    const p = (req.url || '/').split('?')[0];
    if (p !== '/' && p !== '/snapshot.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('只有快照页');
      return;
    }
    fs.readFile(FILE, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('先运行 node tools/snapshot.js 生成快照');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  })
  .listen(PORT, HOST, () => {
    console.log(`只读快照： http://${HOST}:${PORT}  （只有 snapshot.html，没有接口）`);
  });
