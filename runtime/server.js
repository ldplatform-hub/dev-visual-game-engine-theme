// freebuff 本地底座服务器。零依赖，Windows / macOS / Linux 通用。
// 启动： node runtime/server.js
// 底层不加内容审查、不加行为拦截。工具白名单只管权限，不管内容。

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CFG = readJson(path.join(__dirname, 'freebuff.config.json'));
const REPO = path.resolve(ROOT, CFG.repo.path);
const PORT = process.env.FREEBUFF_PORT || CFG.server.port;
// 默认只绑本机。只有显式设了环境变量才改，方便临时调试。
const HOST = process.env.FREEBUFF_HOST || CFG.server.host;
const TOKEN_FILE = path.join(__dirname, CFG.server.tokenFile || '.access-token');
const TOKEN = loadToken();
// 外网访问要单独的口令：本机口令不能给公网用。
const REMOTE_ACCESS = (() => {
  const v = String(process.env.FREEBUFF_REMOTE || '').trim().toLowerCase();
  if (['1', 'true', 'on'].includes(v)) return true;
  if (['0', 'false', 'off'].includes(v)) return false;
  return CFG.server.remoteAccess === true;
})();
const REMOTE_TOKEN_FILE = path.join(__dirname, CFG.server.remoteTokenFile || '.remote-token');
const REMOTE_TOKEN = REMOTE_ACCESS ? loadRemoteToken() : '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

// ---------- 本地口令 ----------
// 跑命令、写文件、提交这类接口要口令。口令存在 runtime/.access-token，只生成一次。
// 外网访问口令存在 runtime/.remote-token，可用 FREEBUFF_REMOTE_TOKEN 覆盖。

function loadSecret(envName, envMin, file, fileMin) {
  const fromEnv = (process.env[envName] || '').trim();
  if (fromEnv.length >= envMin) return fromEnv;
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved.length >= fileMin) return saved;
  } catch {}
  const fresh = crypto.randomBytes(24).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, fresh + '\n', { mode: 0o600 });
  return fresh;
}

function loadToken() {
  return loadSecret('FREEBUFF_TOKEN', 24, TOKEN_FILE, 24);
}

function loadRemoteToken() {
  return loadSecret('FREEBUFF_REMOTE_TOKEN', 16, REMOTE_TOKEN_FILE, 16);
}

// 经过隧道或反向代理时，连接都来自 127.0.0.1。所以看代理头判断真实来源。
function viaProxy(req) {
  const h = req.headers;
  return Boolean(h['cf-connecting-ip'] || h['x-real-ip'] || h['x-forwarded-for'] || h['forwarded']);
}

function normIp(raw) {
  let ip = String(raw || '').trim();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  return ip.replace(/^::ffff:/i, '');
}

function clientIp(req) {
  const h = req.headers;
  const forwarded = String(h['x-forwarded-for'] || '').split(',')[0];
  const raw = String(h['cf-connecting-ip'] || h['x-real-ip'] || forwarded).trim();
  return raw ? normIp(raw) : normIp(req.socket.remoteAddress);
}

// 只认本机回环地址。带代理头的请求一律当成外网。
function isLoopback(req) {
  if (viaProxy(req)) return false;
  const ip = normIp(req.socket.remoteAddress);
  return ip === '127.0.0.1' || ip === '::1';
}

function sameToken(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  if (!expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// 口令错误限速：同一来源 10 分钟内错 10 次就停一会。
const FAIL_LIMIT = 10;
const FAIL_WINDOW = 10 * 60 * 1000;
const FAIL_MAX = 1000;
const FAILS = new Map();
function pruneFails(now) {
  for (const [ip, rec] of FAILS) if (now - rec.at > FAIL_WINDOW) FAILS.delete(ip);
  if (FAILS.size > FAIL_MAX) {
    const old = [...FAILS.entries()].sort((a, b) => a[1].at - b[1].at);
    for (let i = 0; i < old.length - FAIL_MAX; i++) FAILS.delete(old[i][0]);
  }
}
function failBlocked(ip) {
  const now = Date.now();
  pruneFails(now);
  const rec = FAILS.get(ip);
  if (!rec) return false;
  if (now - rec.at > FAIL_WINDOW) { FAILS.delete(ip); return false; }
  return rec.n >= FAIL_LIMIT;
}
function noteFail(ip) {
  const now = Date.now();
  pruneFails(now);
  const rec = FAILS.get(ip);
  if (!rec || now - rec.at > FAIL_WINDOW) FAILS.set(ip, { n: 1, at: now });
  else rec.n += 1;
}

function guard(req, res) {
  if (isLoopback(req)) {
    if (!sameToken(req.headers['x-local-token'], TOKEN)) {
      json(res, 401, { error: '缺少本地口令，拒绝执行', code: 'NO_TOKEN' });
      return false;
    }
    return true;
  }
  if (!REMOTE_ACCESS) {
    json(res, 403, { error: '只接受本机请求。远程用要把 server.remoteAccess 设为 true。' });
    return false;
  }
  const ip = clientIp(req);
  if (failBlocked(ip)) {
    json(res, 429, { error: '口令错误次数太多，等 10 分钟再试' });
    return false;
  }
  if (!sameToken(req.headers['x-local-token'], REMOTE_TOKEN)) {
    noteFail(ip);
    json(res, 401, { error: '访问口令不对', code: 'NO_TOKEN', remote: true });
    return false;
  }
  FAILS.delete(ip);
  return true;
}

function readText(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return '';
  }
}

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function body(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('请求体太大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('请求体不是 JSON'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- 仓库 ----------

function inRepo(rel) {
  const p = path.resolve(REPO, rel || '.');
  const norm = p.toLowerCase();
  const base = REPO.toLowerCase();
  if (norm !== base && !norm.startsWith(base + path.sep)) {
    throw new Error('路径越界：只能操作仓库内的文件');
  }
  return p;
}

function ensureRepo() {
  fs.mkdirSync(REPO, { recursive: true });
  if (!fs.existsSync(path.join(REPO, '.git'))) {
    runSync('git init -b main');
    runSync(`git config user.name "${CFG.repo.gitUserName}"`);
    runSync(`git config user.email "${CFG.repo.gitUserEmail}"`);
    fs.writeFileSync(path.join(REPO, 'README.md'), '# 本地开发仓库\n\n开发基地的成果都落在这里。\n');
    runSync('git add -A');
    runSync('git commit -m "初始化本地开发仓库"');
  }
}

function shell() {
  return process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
}

function runSync(cmd) {
  const { execSync } = require('child_process');
  return execSync(cmd, {
    cwd: REPO,
    shell: shell(),
    stdio: 'pipe',
    encoding: 'utf8',
    timeout: CFG.runtime.timeoutMs,
  });
}

function run(cmd) {
  return new Promise((resolve) => {
    const started = Date.now();
    exec(
      cmd,
      {
        cwd: REPO,
        shell: shell(),
        encoding: CFG.runtime.encoding,
        timeout: CFG.runtime.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0,
          stdout: (stdout || '').slice(0, 20000),
          stderr: (stderr || '').slice(0, 8000),
          ms: Date.now() - started,
        });
      },
    );
  });
}

// ---------- Agent / 角色 ----------

function loadAgents() {
  const doc = readJson(path.join(__dirname, 'agents.json'));
  const roles = readJson(path.join(ROOT, CFG.chameleon.rolesFile));

  const agents = doc.agents.map((a) => {
    const entry = { ...a, boundaryText: readText(path.join(ROOT, a.boundary)) };
    // 变色龙的 modes 写在 runtime/roles.json，不写在注册表里。
    if (entry.id === CFG.chameleon.id) {
      entry.boundaryText = readText(path.join(ROOT, 'agents/chameleon-npc.md'));
      entry.modes = roles.modes;
      entry.defaultMode = roles.defaultMode;
    }
    return entry;
  });

  const chameleon = agents.find((a) => a.id === CFG.chameleon.id) || null;

  return { doc, agents, roles, chameleon };
}

function findAgent(agentId) {
  return loadAgents().agents.find((a) => a.id === agentId);
}

function buildSystem(agent, modeId) {
  const parts = [`# 边界\n${agent.boundaryText.trim()}`];
  if (agent.modes) {
    const mode = agent.modes.find((m) => m.id === modeId) || agent.modes[0];
    parts.push(`# 当前角色\n${mode.name}（${mode.badge}）\n${mode.boundary}`);
    parts.push(`# 可用工具\n${mode.tools.join(', ')}`);
    if (!mode.canEdit) parts.push('# 模式限制\n当前模式不能改文件、不能跑命令。');
  } else {
    parts.push(`# 可用工具\n${(agent.tools || []).join(', ')}`);
  }
  parts.push(`# 维护的本地仓库\n${REPO}\n运行环境：Windows（命令用 cmd 语法）。`);
  return parts.join('\n\n');
}

async function ollamaChat(messages, model, temperature) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CFG.model.timeoutMs);
  try {
    const res = await fetch(`${CFG.model.endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false, options: { temperature } }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Ollama ${res.status}`);
    const data = await res.json();
    return data.message?.content ?? '';
  } finally {
    clearTimeout(timer);
  }
}

async function ollamaOnline() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`${CFG.model.endpoint}/api/tags`, { signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// 模型不在时，变色龙仍能用离线讲解顶上，不留空白界面。
function offlineReply(agent, modeId, userText) {
  const mode = Array.isArray(agent.modes) ? agent.modes.find((m) => m.id === modeId) : null;
  if (!mode) return '';
  const map = readJson(path.join(__dirname, 'map-theme.json'));
  const buildings = map.items.filter((i) => i.kind === '建筑');
  const hit = buildings.find((b) => userText.includes(b.mapProp) || userText.includes(b.externalTool));
  const head = `（离线讲解模式，Ollama 没连上）我是变色龙，当前角色：${mode.name}。`;
  if (hit) {
    return `${head}\n${hit.mapProp} 对应外部工具 ${hit.externalTool}，颜色 ${hit.color}，占地 ${hit.footprint}。\n外观：${hit.appearance}`;
  }
  return `${head}\n地图上有 ${map.items.length} 个物件，其中 ${buildings.length} 栋建筑：${buildings.map((b) => b.mapProp).join('、')}。\n问其中一个名字，我给你讲它对应的工具。`;
}

// ---------- 路由 ----------

async function apiState(res) {
  const { agents, roles, chameleon } = loadAgents();
  const map = readJson(path.join(__dirname, 'map-theme.json'));
  json(res, 200, {
    config: {
      name: CFG.name,
      status: CFG.status,
      noGuard: CFG.noGuard,
      os: CFG.runtime.os,
      repoPath: REPO,
      host: HOST,
      port: PORT,
      localOnly: !REMOTE_ACCESS,
      remoteAccess: REMOTE_ACCESS,
    },
    model: {
      name: CFG.model.name,
      endpoint: CFG.model.endpoint,
      online: await ollamaOnline(),
    },
    nations: map.nations,
    items: map.items,
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      externalTool: a.externalTool,
      gameName: a.gameName,
      role: a.role,
      nation: a.nation,
      color: a.color,
      tools: a.tools,
    })),
    chameleon: {
      id: chameleon.id,
      name: chameleon.name,
      portrait: CFG.chameleon.portrait,
      defaultMode: roles.defaultMode,
      modes: roles.modes.map((m) => ({ id: m.id, name: m.name, badge: m.badge, color: m.color, canEdit: m.canEdit, tools: m.tools, greeting: m.greeting })),
      colors: CFG.chameleon.colorByMode,
    },
  });
}

async function apiChat(req, res) {
  if (!guard(req, res)) return;
  const b = await body(req);
  const agent = findAgent(b.agentId || CFG.chameleon.id);
  if (!agent) return json(res, 404, { error: '没有这个 Agent' });
  const messages = Array.isArray(b.messages) ? b.messages : [];
  if (!messages.length) return json(res, 400, { error: '消息为空' });

  const modeId = b.modeId || CFG.chameleon.defaultMode;
  const system = { role: 'system', content: buildSystem(agent, modeId) };
  const last = messages[messages.length - 1]?.content || '';
  const online = await ollamaOnline();

  if (!online) {
    return json(res, 200, { text: offlineReply(agent, modeId, last), offline: true, model: CFG.model.name });
  }
  try {
    const text = await ollamaChat([system, ...messages], CFG.model.name, CFG.model.temperature);
    return json(res, 200, { text, offline: false, model: CFG.model.name });
  } catch (err) {
    return json(res, 200, { text: offlineReply(agent, modeId, last), offline: true, error: err.message });
  }
}

async function apiTool(req, res) {
  if (!guard(req, res)) return;
  const b = await body(req);
  const agent = findAgent(b.agentId || CFG.chameleon.id);
  if (!agent) return json(res, 404, { error: '没有这个 Agent' });
      const mode = Array.isArray(agent.modes) ? agent.modes.find((m) => m.id === (b.modeId || CFG.chameleon.defaultMode)) : null;
  const allowed = mode ? mode.tools : agent.tools || [];
  if (!allowed.includes(b.tool)) {
    return json(res, 403, { error: `当前角色没有 ${b.tool} 权限`, allowed });
  }
  if (mode && !mode.canEdit && ['fs.write', 'shell.run', 'git.commit'].includes(b.tool)) {
    return json(res, 403, { error: '讲解员模式不能改文件或跑命令' });
  }

  const args = b.args || {};
  try {
    switch (b.tool) {
      case 'fs.list': {
        const dir = inRepo(args.path || '.');
        const list = fs.readdirSync(dir, { withFileTypes: true }).map((d) => {
          const full = path.join(dir, d.name);
          let size = 0;
          try {
            size = d.isFile() ? fs.statSync(full).size : 0;
          } catch {}
          return { name: d.name, type: d.isDirectory() ? 'dir' : 'file', size };
        });
        return json(res, 200, { ok: true, path: args.path || '.', list });
      }
      case 'fs.read': {
        const p = inRepo(args.path);
        if (!fs.existsSync(p)) return json(res, 404, { error: '文件不存在' });
        return json(res, 200, { ok: true, path: args.path, content: fs.readFileSync(p, 'utf8').slice(0, 200000) });
      }
      case 'fs.write': {
        const p = inRepo(args.path);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, args.content ?? '', 'utf8');
        return json(res, 200, { ok: true, path: args.path, bytes: Buffer.byteLength(args.content ?? '') });
      }
      case 'shell.run':
        return json(res, 200, await run(args.cmd || 'echo 空命令'));
      case 'git.status':
        return json(res, 200, await run('git status --short && git log --oneline -5'));
      case 'git.commit':
        return json(res, 200, await run(`git add -A && git commit -m "${String(args.message || '开发基地提交').replace(/"/g, '')}"`));
      case 'ollama.tags': {
        const online = await ollamaOnline();
        return json(res, 200, { ok: true, online, endpoint: CFG.model.endpoint });
      }
      case 'map.read': {
        const map = readJson(path.join(__dirname, 'map-theme.json'));
        return json(res, 200, { ok: true, nations: map.nations, items: map.items });
      }
      default:
        return json(res, 400, { error: '未知工具' });
    }
  } catch (err) {
    return json(res, 400, { error: err.message });
  }
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const p = path.join(ROOT, decodeURIComponent(rel));
  if (!p.toLowerCase().startsWith(ROOT.toLowerCase())) {
    res.writeHead(403).end('越界');
    return;
  }
  // 不给点开头的文件：口令文件、.git 之类。
  if (path.relative(ROOT, p).split(path.sep).some((s) => s.startsWith('.'))) {
    res.writeHead(403).end('不可访问');
    return;
  }
  fs.readFile(p, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('找不到');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/session') {
      res.setHeader('Cache-Control', 'no-store');
      // 本机：直接给本机口令。外网：只说「要口令」，永远不发口令。
      if (isLoopback(req)) return json(res, 200, { token: TOKEN, host: HOST, remote: false });
      if (!REMOTE_ACCESS) return json(res, 403, { error: '只接受本机请求' });
      return json(res, 200, { remote: true, needToken: true, host: HOST });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      if (!guard(req, res)) return;
      return await apiState(res);
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') return await apiChat(req, res);
    if (req.method === 'POST' && url.pathname === '/api/tool') return await apiTool(req, res);
    if (req.method === 'GET' && url.pathname === '/api/health') {
      // 没口令只回最小信息，不暴露路径。
      const open = isLoopback(req) || (REMOTE_ACCESS && sameToken(req.headers['x-local-token'], REMOTE_TOKEN));
      if (!open) return json(res, 200, { ok: true });
      return json(res, 200, { ok: true, repo: REPO, os: CFG.runtime.os, host: HOST, localToken: true, remoteAccess: REMOTE_ACCESS });
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: '没有这个接口' });
    if (req.method !== 'GET') return json(res, 405, { error: '不支持的方法' });
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    json(res, 500, { error: err.message });
  }
});

ensureRepo();

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    const shown = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
    console.log(`开发基地已启动： http://${shown}:${PORT}`);
    console.log(`只监听： ${HOST}${HOST === '0.0.0.0' ? '（已放开，注意同网段可访问）' : '（仅本机）'}`);
    console.log(`本地仓库： ${REPO}`);
    console.log(`本地口令： ${path.relative(ROOT, TOKEN_FILE)}（跑命令、写文件要它）`);
    if (REMOTE_ACCESS) {
      console.log(`外网访问： 已开（口令在 ${path.relative(ROOT, REMOTE_TOKEN_FILE)}）`);
      console.log('  口令用 node tools/remote-password.js 查看或修改。不要外传。');
    } else {
      console.log('外网访问： 关（只认本机）');
    }
    console.log(`模型： ${CFG.model.name} @ ${CFG.model.endpoint}`);
    console.log('按 Ctrl+C 停止。');
  });
}

module.exports = { server, CFG, REPO };
