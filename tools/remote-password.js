#!/usr/bin/env node
// 外网访问口令管理。
// 查看： node tools/remote-password.js
// 设置： node tools/remote-password.js 你的口令
// 设置时至少 16 个字符。改完要重启 runtime/server.js 才生效。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime/freebuff.config.json'), 'utf8'));
const FILE = path.join(ROOT, 'runtime', CFG.server.remoteTokenFile || '.remote-token');
const MIN = 16;

const arg = process.argv.slice(2).join(' ').trim();

if (!arg) {
  let saved = '';
  try { saved = fs.readFileSync(FILE, 'utf8').trim(); } catch {}
  if (!saved) {
    saved = crypto.randomBytes(24).toString('hex');
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, saved + '\n', { mode: 0o600 });
    console.log('已生成新口令，写进 ' + path.relative(ROOT, FILE));
  }
  console.log('外网访问口令： ' + saved);
  console.log('远程访问开关： ' + (CFG.server.remoteAccess === true ? '开' : '关（runtime/freebuff.config.json 里 server.remoteAccess）'));
  process.exit(0);
}

if (arg.length < MIN) {
  console.error('口令太短，至少 ' + MIN + ' 个字符。');
  process.exit(1);
}

fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.writeFileSync(FILE, arg + '\n', { mode: 0o600 });
console.log('已更新口令，写进 ' + path.relative(ROOT, FILE));
console.log('重启 runtime/server.js 后生效。');
