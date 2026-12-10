/* ============================================================
   开发基地 · DEV BASE COMMAND
   Isometric base builder: buildings = permanent dev environments,
   units = consumable dev tasks, attack = release to production.
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- constants ---------------- */
  const TW = 64, TH = 32;
  const MAP_W = 26, MAP_H = 26;
  const PAD = 170;
  const MAX_UNITS = 30;
  const PLAYER_BASE = { x: 7, y: 17 };
  const ENEMY_TARGET = { x: 21, y: 5 };

  const canvas = document.getElementById('map');
  const ctx = canvas.getContext('2d');
  const viewportEl = document.getElementById('viewport');
  const hintEl = document.getElementById('hintbar');
  const toastEl = document.getElementById('toast');

  /* ---------------- small utils ---------------- */
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];

  function hex2rgb(h) {
    h = h.replace('#', '');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function shade(hex, f) {
    const c = hex2rgb(hex);
    const t = f > 0 ? 255 : 0;
    const p = Math.min(1, Math.abs(f));
    return 'rgb(' + Math.round(c.r + (t - c.r) * p) + ',' +
      Math.round(c.g + (t - c.g) * p) + ',' + Math.round(c.b + (t - c.b) * p) + ')';
  }

  /* ---------------- iso helpers ---------------- */
  function isoC(tx, ty) { return { x: (tx - ty) * TW / 2, y: (tx + ty) * TH / 2 }; }
  function gp(gx, gy) { return { x: (gx - gy) * TW / 2, y: (gx + gy - 1) * TH / 2 }; }
  function screenToTile(wx, wy) {
    const a = wx / (TW / 2), b = wy / (TH / 2);
    return { tx: (a + b) / 2, ty: (b - a) / 2 };
  }
  function poly(pts, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* box; returns raised corners + ground corners */
  function prism(tx, ty, w, h, height, pal, lift) {
    lift = lift || 0;
    const T = gp(tx, ty), R = gp(tx + w, ty), B = gp(tx + w, ty + h), L = gp(tx, ty + h);
    const up = (p) => ({ x: p.x, y: p.y - height - lift });
    const T2 = up(T), R2 = up(R), B2 = up(B), L2 = up(L);
    poly([L2, B2, B, L], pal.left);
    poly([B2, R2, R, B], pal.right);
    poly([T2, R2, B2, L2], pal.top);
    ctx.strokeStyle = 'rgba(0,0,0,.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(T2.x, T2.y); ctx.lineTo(R2.x, R2.y); ctx.lineTo(B2.x, B2.y); ctx.lineTo(L2.x, L2.y); ctx.closePath();
    ctx.stroke();
    return { T: T2, R: R2, B: B2, L: L2, g: { T, R, B, L }, cx: (T2.x + B2.x) / 2, cy: (T2.y + B2.y) / 2 };
  }

  function bandOnFace(a, b, qa, qb, f1, f2, color, n) {
    for (let i = 0; i < n; i++) {
      const s0 = (i + 0.14) / n, s1 = (i + 0.86) / n;
      const P = (f, s) => ({
        x: lerp(lerp(a.x, b.x, s), lerp(qa.x, qb.x, s), f),
        y: lerp(lerp(a.y, b.y, s), lerp(qa.y, qb.y, s), f)
      });
      poly([P(f1, s0), P(f1, s1), P(f2, s1), P(f2, s0)], color);
    }
  }

  /* ---------------- game data ---------------- */
  const BUILDINGS = {
    hq: { name: '总指挥中心', role: '架构师蓝图 · 项目根目录', cost: 0, w: 3, h: 3, height: 46, color: '#5d6a72', power: 60, income: 8 },
    power: { name: '核能电厂', role: '电源 · 环境依赖', cost: 700, w: 2, h: 2, height: 32, color: '#4f6b52', power: 140, income: 2 },
    barracks: { name: '兵营', role: '前端配置 · Agent 营地', cost: 600, w: 2, h: 2, height: 26, color: '#6a6247', power: -20, income: 2, makes: ['soldier', 'dog'] },
    factory: { name: '战车工厂', role: 'Docker · 后台容器线', cost: 1300, w: 3, h: 2, height: 30, color: '#5b6166', power: -60, income: 3, makes: ['tank', 'recon'] },
    engineer: { name: '工程师营地', role: 'CI/CD 流水线', cost: 950, w: 2, h: 2, height: 24, color: '#4d6270', power: -20, income: 2, bonus: 0.06 },
    radar: { name: '雷达站', role: '测试 · 监控 · 日志', cost: 800, w: 2, h: 2, height: 18, color: '#566069', power: -40, income: 1, bonus: 0.05 }
  };

  const UNITS = {
    soldier: { name: '士兵', role: '小任务 · 工程师', cost: 120, dur: 2.4, from: 'barracks', atk: 1.0, color: '#c9b978', scale: 2.6 },
    dog: { name: '巡逻犬', role: '巡检 · 测试用例', cost: 90, dur: 2.0, from: 'barracks', atk: 0.6, color: '#a8845c', scale: 2.3 },
    tank: { name: '远程坦克', role: '后端服务', cost: 320, dur: 4.4, from: 'factory', atk: 2.6, color: '#8ea08f', scale: 1.9 },
    recon: { name: '高空侦察车', role: '前端页面 · 需求侦察', cost: 260, dur: 3.6, from: 'factory', atk: 1.6, color: '#7f9fb0', scale: 1.95 }
  };

  const MISSIONS = [
    { name: '门户站点', desc: '敌方测试基地 · 攻陷后本阶段开发上线', base: 0.55, reward: 900 },
    { name: '集成站', desc: '敌方构建集群 · 攻陷后本阶段构建通过', base: 0.50, reward: 1300 },
    { name: '发布站', desc: '敌方部署节点 · 攻陷后本阶段发布成功', base: 0.45, reward: 1900 },
    { name: '网关堡垒', desc: '敌方网关与鉴权 · 攻陷后打通线上链路', base: 0.40, reward: 2700 },
    { name: '天穹主基地', desc: '敌方核心 · 攻陷后全部开发任务完成', base: 0.34, reward: 4000 }
  ];

  const TILE_RGB = {
    grass: [60, 72, 41],
    dirt: [84, 70, 46],
    sand: [106, 91, 54],
    water: [30, 60, 70],
    concrete: [65, 70, 75],
    enemy: [57, 48, 47]
  };
  function tileColor(type, v) {
    const b = TILE_RGB[type];
    const k = 0.92 + v * 0.16;
    return 'rgb(' + Math.round(b[0] * k) + ',' + Math.round(b[1] * k) + ',' + Math.round(b[2] * k) + ')';
  }

  /* ---------------- state ---------------- */
  const state = {
    credits: 6000,
    stage: 0,
    buildings: [],
    units: [],
    queue: [],
    effects: [],
    decos: [],
    tiles: [],
    buildMode: null,
    hover: null,
    selected: null,
    phase: 'idle',
    battleT: 0,
    time: 0,
    uid: 1
  };

  const cam = { s: 1, cx: 0, cy: 400, w: 0, h: 0 };
  let dpr = 1;
  let terrainCanvas = null;
  let terrainOX = 0, terrainOY = 0;

  /* ---------------- terrain ---------------- */
  function hash2(x, y) {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  }
  function noise(x, y, sc) {
    const gx = x / sc, gy = y / sc;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(x0, y0), b = hash2(x0 + 1, y0), c = hash2(x0, y0 + 1), d = hash2(x0 + 1, y0 + 1);
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  }

  function generateTerrain() {
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const n = 0.62 * noise(tx, ty, 7.5) + 0.38 * noise(tx + 11, ty + 7, 3.4);
        let type = n < 0.36 ? 'grass' : n < 0.56 ? 'dirt' : 'sand';
        const dp = Math.hypot(tx - 19.5, ty - 19.5);
        if (dp < 3.1) type = 'water';
        else if (Math.hypot(tx - PLAYER_BASE.x, ty - PLAYER_BASE.y) < 6.3) type = 'concrete';
        if (Math.hypot(tx - 21, ty - 5) < 4.6) type = 'enemy';
        const v = hash2(tx * 3 + 1, ty * 7 + 5) * 0.7 + hash2(tx * 13 + 9, ty * 5 + 3) * 0.3;
        state.tiles[ty * MAP_W + tx] = { type, v, col: tileColor(type, v) };
        if (type === 'grass' && hash2(tx + 31, ty + 17) > 0.86) state.decos.push({ tx, ty, kind: 'tree', s: hash2(tx, ty) });
        if ((type === 'dirt' || type === 'sand') && hash2(tx + 71, ty + 23) > 0.95) state.decos.push({ tx, ty, kind: 'rock', s: hash2(tx + 5, ty) });
      }
    }
  }

  function buildTerrainTexture() {
    const minX = -(MAP_H * TW / 2), maxX = MAP_W * TW / 2;
    const minY = -TH, maxY = (MAP_W + MAP_H) * TH / 2;
    const w = maxX - minX, h = maxY - minY;
    terrainOX = PAD - minX;
    terrainOY = PAD - minY;
    terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = Math.ceil(w + PAD * 2);
    terrainCanvas.height = Math.ceil(h + PAD * 2);
    const c = terrainCanvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, terrainOX, terrainOY);

    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = state.tiles[ty * MAP_W + tx];
        const col = t.col;
        const p0 = gp(tx, ty), p1 = gp(tx + 1, ty), p2 = gp(tx + 1, ty + 1), p3 = gp(tx, ty + 1);
        c.beginPath();
        c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.lineTo(p2.x, p2.y); c.lineTo(p3.x, p3.y);
        c.closePath();
        c.fillStyle = col; c.fill();
        c.strokeStyle = 'rgba(0,0,0,.10)'; c.lineWidth = 1; c.stroke();
        if (t.type === 'water' && t.v > 0.72) {
          c.strokeStyle = 'rgba(140,200,215,.18)'; c.beginPath();
          c.moveTo((p0.x + p3.x) / 2 - 6, (p0.y + p3.y) / 2 + 4);
          c.lineTo((p0.x + p3.x) / 2 + 6, (p0.y + p3.y) / 2 + 8);
          c.stroke();
        }
      }
    }

    // decorations sorted for simple depth
    const decos = state.decos.slice().sort((a, b) => (a.tx + a.ty) - (b.tx + b.ty));
    for (const d of decos) {
      const p = isoC(d.tx, d.ty);
      c.fillStyle = 'rgba(0,0,0,.22)';
      c.beginPath(); c.ellipse(p.x + 2, p.y + 3, 9, 4, 0, 0, 7); c.fill();
      if (d.kind === 'tree') {
        const s = 0.85 + d.s * 0.4;
        c.strokeStyle = '#3a2a1c'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(p.x, p.y + 2); c.lineTo(p.x, p.y - 10 * s); c.stroke();
        c.fillStyle = '#2f4426';
        c.beginPath(); c.arc(p.x - 4 * s, p.y - 14 * s, 7 * s, 0, 7); c.fill();
        c.beginPath(); c.arc(p.x + 4 * s, p.y - 14 * s, 7 * s, 0, 7); c.fill();
        c.fillStyle = '#3d5730';
        c.beginPath(); c.arc(p.x, p.y - 19 * s, 8 * s, 0, 7); c.fill();
        c.fillStyle = 'rgba(150,190,120,.25)';
        c.beginPath(); c.arc(p.x - 3 * s, p.y - 21 * s, 3.4 * s, 0, 7); c.fill();
      } else {
        c.fillStyle = '#5b5852';
        c.beginPath(); c.moveTo(p.x - 8, p.y + 1); c.lineTo(p.x - 3, p.y - 6); c.lineTo(p.x + 3, p.y - 4); c.lineTo(p.x + 8, p.y + 1); c.closePath(); c.fill();
        c.fillStyle = '#6e6a63';
        c.beginPath(); c.moveTo(p.x - 3, p.y - 6); c.lineTo(p.x + 3, p.y - 4); c.lineTo(p.x + 1, p.y - 2); c.lineTo(p.x - 4, p.y - 3); c.closePath(); c.fill();
      }
    }
  }

  /* ---------------- buildings ---------------- */
  function addBuilding(type, tx, ty, kind) {
    const def = BUILDINGS[type];
    state.buildings.push({ id: state.uid++, type, tx, ty, w: def.w, h: def.h, kind: kind || 'player', t: Math.random() * 10 });
  }

  function footprintFree(tx, ty, w, h, ignore) {
    for (const b of state.buildings) {
      if (b === ignore) continue;
      if (tx < b.tx + b.w && tx + w > b.tx && ty < b.ty + b.h && ty + h > b.ty) return false;
    }
    return true;
  }

  function canPlace(type, tx, ty) {
    const def = BUILDINGS[type];
    if (tx < 0 || ty < 0 || tx + def.w > MAP_W || ty + def.h > MAP_H) return '超出地图范围';
    if (!footprintFree(tx, ty, def.w, def.h)) return '该位置已有建筑';
    const cx = tx + def.w / 2, cy = ty + def.h / 2;
    if (Math.hypot(cx - ENEMY_TARGET.x, cy - ENEMY_TARGET.y) < 6) return '敌方火力覆盖区';
    let near = false;
    for (const b of state.buildings) {
      const bx = b.tx + b.w / 2, by = b.ty + b.h / 2;
      if (Math.hypot(cx - bx, cy - by) < 8) { near = true; break; }
    }
    if (!near) return '必须靠近已有基地建筑';
    if (state.credits < def.cost) return '资金不足';
    return null;
  }

  /* ---------------- units ---------------- */
  function spawnUnit(type) {
    const t = UNITS[type];
    const bx = PLAYER_BASE.x + rand(-2.5, 2.5);
    const by = PLAYER_BASE.y + rand(-2, 2.5);
    const u = {
      id: state.uid++, type: type, tx: bx, ty: by,
      wTx: PLAYER_BASE.x + rand(-3, 3), wTy: PLAYER_BASE.y + rand(-2, 3),
      speed: 0.7, face: 1, bug: false, bugT: 0, wanderT: rand(1, 4), moving: false
    };
    state.units.push(u);
    return u;
  }

  function stepUnit(u, dt) {
    const dx = u.wTx - u.tx, dy = u.wTy - u.ty;
    const d = Math.hypot(dx, dy);
    if (d < 0.06) { u.moving = false; return true; }
    const k = Math.min(d, u.speed * dt) / d;
    u.tx += dx * k; u.ty += dy * k;
    u.face = (dx - dy) < 0 ? -1 : 1;
    u.moving = true;
    return false;
  }

  function squadPower() {
    let p = 0;
    for (const u of state.units) if (!u.bug) p += UNITS[u.type].atk;
    return p;
  }

  function powerStats() {
    let cap = 0, use = 0;
    for (const b of state.buildings) {
      const p = BUILDINGS[b.type].power;
      if (p > 0) cap += p; else use -= p;
    }
    return { cap, use, ok: use <= cap };
  }

  function missionChance() {
    const m = MISSIONS[Math.min(state.stage, MISSIONS.length - 1)];
    let bonus = 0;
    for (const b of state.buildings) {
      const def = BUILDINGS[b.type];
      if (def.bonus) bonus += def.bonus;
    }
    const ps = powerStats();
    let c = m.base + squadPower() * 0.018 + bonus - (ps.ok ? 0 : 0.06);
    return clamp(c, 0.12, 0.94);
  }

  /* ---------------- UI build ---------------- */
  function buildUI() {
    const bg = $('build-grid');
    bg.innerHTML = '';
    for (const key in BUILDINGS) {
      if (key === 'hq') continue;
      const def = BUILDINGS[key];
      const btn = document.createElement('button');
      btn.className = 'card';
      btn.dataset.key = key;
      btn.innerHTML =
        '<span class="nm"><i style="background:' + def.color + ';color:' + def.color + '"></i>' + def.name + '</span>' +
        '<span class="rl">' + def.role + '</span>' +
        '<span class="ct">$' + def.cost + '</span>';
      btn.addEventListener('click', () => setBuildMode(key));
      bg.appendChild(btn);
    }

    const pg = $('prod-grid');
    pg.innerHTML = '';
    for (const key in UNITS) {
      const u = UNITS[key];
      const btn = document.createElement('button');
      btn.className = 'card';
      btn.dataset.unit = key;
      btn.innerHTML =
        '<span class="nm"><i style="background:' + u.color + ';color:' + u.color + '"></i>' + u.name + '</span>' +
        '<span class="rl">' + u.role + '</span>' +
        '<span class="ct">$' + u.cost + '</span>';
      btn.addEventListener('click', () => queueUnit(key));
      pg.appendChild(btn);
    }
  }

  function setBuildMode(key) {
    if (state.buildMode === key) { state.buildMode = null; }
    else {
      const def = BUILDINGS[key];
      if (state.credits < def.cost) { toast('资金不足：' + def.name + ' 需要 $' + def.cost, true); return; }
      state.buildMode = key;
    }
    syncUI(true);
  }

  function queueUnit(key) {
    const u = UNITS[key];
    if (!state.buildings.some((b) => b.type === u.from)) {
      toast('需要先建造：' + BUILDINGS[u.from].name, true);
      return;
    }
    if (state.credits < u.cost) { toast('资金不足：' + u.name, true); return; }
    if (state.queue.length >= 6) { toast('生产队列已满', true); return; }
    state.credits -= u.cost;
    state.queue.push({ key, t: 0, dur: u.dur });
    syncUI(true);
  }

  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toastEl.className = 'toast'; }, 2200);
  }

  function log(msg, kind) {
    const ul = $('log');
    const li = document.createElement('li');
    if (kind) li.className = kind;
    li.innerHTML = '<b>' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + '</b> ' + msg;
    ul.prepend(li);
    while (ul.children.length > 40) ul.removeChild(ul.lastChild);
  }

  /* ---------------- input ---------------- */
  function resize() {
    const r = viewportEl.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(r.width * dpr));
    canvas.height = Math.max(1, Math.floor(r.height * dpr));
    canvas.style.width = r.width + 'px';
    canvas.style.height = r.height + 'px';
    cam.w = r.width; cam.h = r.height;
    const minX = -(MAP_H * TW / 2), maxX = MAP_W * TW / 2;
    const minY = -TH, maxY = (MAP_W + MAP_H) * TH / 2;
    const worldW = maxX - minX, worldH = maxY - minY;
    cam.s = Math.min(r.width / worldW, r.height / worldH) * 0.96;
    cam.s = clamp(cam.s, 0.16, 1.5);
    cam.cx = (minX + maxX) / 2;
    cam.cy = (minY + maxY) / 2;
  }

  function pointerTile(ev) {
    const r = canvas.getBoundingClientRect();
    const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
    const wx = (sx - cam.w / 2) / cam.s + cam.cx;
    const wy = (sy - cam.h / 2) / cam.s + cam.cy;
    return screenToTile(wx, wy);
  }

  function onPointerMove(ev) {
    const t = pointerTile(ev);
    const fx = Math.floor(t.tx), fy = Math.floor(t.ty);
    if (state.buildMode) {
      const def = BUILDINGS[state.buildMode];
      const tx = fx - Math.floor((def.w - 1) / 2);
      const ty = fy - Math.floor((def.h - 1) / 2);
      const err = canPlace(state.buildMode, tx, ty);
      state.hover = { tx, ty, ok: !err, err };
    } else {
      state.hover = { tx: fx, ty: fy, ok: true };
      const b = buildingAt(t.tx, t.ty);
      if (b) {
        const def = BUILDINGS[b.type];
        hintEl.textContent = def.name + ' · ' + def.role + ' · 电力 ' + (def.power > 0 ? '+' : '') + def.power;
        state.selected = b.id;
      } else {
        state.selected = null;
        hintEl.textContent = state.phase === 'idle'
          ? '左键选择建筑或放置工具。右键 / Esc 取消。建筑永久常驻，兵力为消耗品。'
          : '部队交战中……';
      }
    }
  }

  function buildingAt(tx, ty) {
    for (const b of state.buildings) {
      if (tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h) return b;
    }
    return null;
  }

  function onClick(ev) {
    if (ev.button === 2) { state.buildMode = null; syncUI(true); return; }
    if (!state.buildMode) return;
    const h = state.hover;
    if (!h) return;
    const err = canPlace(state.buildMode, h.tx, h.ty);
    if (err) { toast(err, true); return; }
    const def = BUILDINGS[state.buildMode];
    state.credits -= def.cost;
    addBuilding(state.buildMode, h.tx, h.ty);
    log('部署 <b>' + def.name + '</b> 完成 · 永久常驻', 'ok');
    toast(def.name + ' 已部署', false);
    state.buildMode = null;
    syncUI(true);
  }

  /* ---------------- battle ---------------- */
  function startAttack() {
    if (state.phase !== 'idle') return;
    const ready = state.units.filter((u) => !u.bug);
    if (ready.length < 3) { toast('至少需要 3 支部队', true); return; }
    state.phase = 'march';
    state.battleT = 0;
    ready.forEach((u, i) => {
      const ang = (i / ready.length) * Math.PI * 2;
      u.wTx = ENEMY_TARGET.x + Math.cos(ang) * (1.6 + (i % 3) * 0.7);
      u.wTy = ENEMY_TARGET.y + Math.sin(ang) * (1.6 + (i % 3) * 0.7);
      u.speed = 2.2;
    });
    log('部队集结，向 <b>' + MISSIONS[Math.min(state.stage, MISSIONS.length - 1)].name + '</b> 出击');
    syncUI(true);
  }

  function resolveBattle() {
    const m = MISSIONS[Math.min(state.stage, MISSIONS.length - 1)];
    const chance = missionChance();
    const ok = Math.random() < chance;
    const units = state.units.slice();

    if (ok) {
      for (const u of units) {
        boom(isoC(u.tx, u.ty).x, isoC(u.tx, u.ty).y - 8, 1);
        u.dead = true;
      }
      state.units = [];
      state.credits += m.reward;
      state.stage = Math.min(state.stage + 1, MISSIONS.length);
      log('攻陷 <b>' + m.name + '</b>！本阶段开发上线，获得 $' + m.reward, 'ok');
      if (state.stage >= MISSIONS.length) {
        log('<b>全部敌方基地已攻陷，开发任务全部完成。</b>', 'ok');
        toast('全部阶段完成', false);
      } else {
        const nm = MISSIONS[state.stage];
        toast('阶段推进：' + nm.name, false);
      }
      boom(0, 0, 0);
    } else {
      let survivors = 0;
      for (const u of units) {
        if (Math.random() < 0.55) {
          u.bug = true; u.bugT = 6.5; u.speed = 1.5;
          u.wTx = PLAYER_BASE.x + rand(-3, 3);
          u.wTy = PLAYER_BASE.y + rand(-2, 3);
          survivors++;
        } else {
          boom(isoC(u.tx, u.ty).x, isoC(u.tx, u.ty).y - 8, 1);
          u.dead = true;
        }
      }
      state.units = state.units.filter((u) => !u.dead);
      log('进攻失败：测试应用出现 bug。' + survivors + ' 支部队带火焰与警报返航', 'err');
      toast('测试未通过 · 兵力返航', true);
      state.phase = 'retreat';
      state.battleT = 0;
      syncUI(true);
      return;
    }
    state.phase = 'idle';
    state.battleT = 0;
    syncUI(true);
  }

  function boom(x, y, scale) {
    state.effects.push({ kind: 'boom', x, y, t: 0, life: 0.55, s: scale || 1 });
  }

  /* ---------------- update ---------------- */
  function update(dt) {
    state.time += dt;

    // income
    let income = 0;
    for (const b of state.buildings) income += BUILDINGS[b.type].income;
    const ps = powerStats();
    state.credits += income * dt * (ps.ok ? 1 : 0.5);

    // production
    if (state.queue.length && state.units.length < MAX_UNITS) {
      const item = state.queue[0];
      item.t += dt * (ps.ok ? 1 : 0.4);
      if (item.t >= item.dur) {
        state.queue.shift();
        spawnUnit(item.key);
        log('生产完成：<b>' + UNITS[item.key].name + '</b>');
      }
    } else if (state.queue.length && state.units.length >= MAX_UNITS) {
      // hold
    }

    // units
    for (const u of state.units) {
      if (u.bug) {
        u.bugT -= dt;
        if (Math.random() < dt * 26) {
          const p = isoC(u.tx, u.ty);
          state.effects.push({ kind: 'fire', x: p.x + rand(-5, 5), y: p.y - rand(5, 12), t: 0, life: rand(0.5, 0.9), vx: rand(-8, 8), vy: rand(-30, -16), s: rand(2.4, 4.6) });
        }
        if (u.bugT <= 0) {
          u.bug = false;
          log('bug 已修复，兵力恢复正常');
          syncUI(true);
        }
      }
      if (state.phase === 'idle' && !u.bug) {
        u.wanderT -= dt;
        if (u.wanderT <= 0) {
          u.wanderT = rand(2.5, 6);
          u.wTx = PLAYER_BASE.x + rand(-4, 4);
          u.wTy = PLAYER_BASE.y + rand(-3, 3.5);
          u.speed = rand(0.35, 0.7);
        }
      }
      stepUnit(u, dt);
    }

    // combat phases
    if (state.phase === 'march') {
      state.battleT += dt;
      const allThere = state.units.every((u) => Math.hypot(u.wTx - u.tx, u.wTy - u.ty) < 0.3);
      if (allThere || state.battleT > 12) {
        state.phase = 'clash';
        state.battleT = 0;
        for (let i = 0; i < 6; i++) {
          const p = isoC(ENEMY_TARGET.x + rand(-2, 2), ENEMY_TARGET.y + rand(-2, 2));
          boom(p.x, p.y - 10, rand(0.6, 1.3));
        }
      }
    } else if (state.phase === 'clash') {
      state.battleT += dt;
      if (state.battleT > 0.3 && Math.random() < dt * 8) {
        const p = isoC(ENEMY_TARGET.x + rand(-2.5, 2.5), ENEMY_TARGET.y + rand(-2.5, 2.5));
        boom(p.x, p.y - 12, rand(0.5, 1.1));
      }
      if (state.battleT > 1.6) resolveBattle();
    } else if (state.phase === 'retreat') {
      state.battleT += dt;
      const allHome = state.units.every((u) => Math.hypot(u.wTx - u.tx, u.wTy - u.ty) < 0.3);
      if (allHome || state.battleT > 14) {
        state.phase = 'idle';
        for (const u of state.units) u.speed = 0.5;
        log('部队返回基地，兵力恢复正常阶段', 'ok');
        syncUI(true);
      }
    }

    // effects
    for (const e of state.effects) {
      e.t += dt;
      if (e.kind === 'fire') { e.x += e.vx * dt; e.y += e.vy * dt; e.vy += 22 * dt; }
    }
    state.effects = state.effects.filter((e) => e.t < e.life);
  }

  /* ---------------- render ---------------- */
  function render() {
    const cw = cam.w, ch = cam.h;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const grd = ctx.createLinearGradient(0, 0, 0, ch);
    grd.addColorStop(0, '#141b1f');
    grd.addColorStop(1, '#080b0d');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, cw, ch);

    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.scale(cam.s, cam.s);
    ctx.translate(-cam.cx, -cam.cy);

    // terrain
    if (terrainCanvas) {
      ctx.drawImage(terrainCanvas, -(MAP_H * TW / 2) - PAD, -TH - PAD);
    }

    // enemy target marker
    drawTargetMarker(state.time);

    // buildable radius hint
    if (state.buildMode) {
      const c0 = isoC(PLAYER_BASE.x, PLAYER_BASE.y);
      ctx.strokeStyle = 'rgba(255,184,77,.20)';
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.ellipse(c0.x, c0.y, 8 * TW / 2 * 0.86, 8 * TH / 2 * 0.86, 0, 0, 7);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // drawables sorted by depth
    const list = [];
    for (const b of state.buildings) {
      list.push({ k: (b.tx + b.ty) + (b.w - 1) * 0.5 + (b.h - 1) * 0.5, fn: () => drawBuilding(b) });
    }
    for (const u of state.units) {
      list.push({ k: u.tx + u.ty + 0.2, fn: () => drawUnit(u) });
    }
    list.sort((a, b) => a.k - b.k);
    for (const d of list) d.fn();

    // effects
    for (const e of state.effects) drawEffect(e);

    // ghost
    if (state.buildMode && state.hover) drawGhost();

    ctx.restore();
  }

  function drawTargetMarker(t) {
    const p = isoC(ENEMY_TARGET.x, ENEMY_TARGET.y);
    const pulse = 0.55 + Math.sin(t * 2.4) * 0.45;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,90,60,' + (0.25 + pulse * 0.35) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 46 + pulse * 5, 23 + pulse * 2.5, 0, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 22, 11, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(255,90,60,' + (0.12 + pulse * 0.16) + ')';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 22, 11, 0, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawBuilding(b) {
    const def = BUILDINGS[b.type];
    const enemy = b.kind === 'enemy';
    const col = enemy ? '#5a2420' : def.color;
    const pal = { top: shade(col, 0.20), left: shade(col, -0.48), right: shade(col, -0.20) };
    const ctr = isoC(b.tx + (def.w - 1) / 2, b.ty + (def.h - 1) / 2);

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ctx.beginPath();
    ctx.ellipse(ctr.x + 5, ctr.y + 6, (def.w + def.h) * TW / 4 * 0.92, (def.w + def.h) * TH / 4 * 0.92, 0, 0, 7);
    ctx.fill();
    ctx.restore();

    const t = state.time;
    const amberWin = enemy ? 'rgba(255,110,60,.55)' : 'rgba(255,196,90,.8)';
    const LIFT = 4;
    prism(b.tx, b.ty, def.w, def.h, LIFT, { top: '#2f363b', left: '#141a1d', right: '#1e252a' });

    if (b.type === 'hq') {
      const box = prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
      bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.30, 0.46, amberWin, 4);
      bandOnFace(box.g.B, box.g.R, box.B, box.R, 0.30, 0.46, amberWin, 4);
      const core = prism(b.tx + 0.7, b.ty + 0.7, def.w - 1.4, def.h - 1.4, 22, { top: shade(col, 0.34), left: shade(col, -0.42), right: shade(col, -0.08) }, def.height + LIFT);
      // dish
      ctx.save();
      ctx.translate(core.cx, core.cy - 12);
      ctx.rotate(Math.sin(t * 0.7) * 0.35);
      ctx.fillStyle = '#9fb2bb';
      ctx.beginPath(); ctx.ellipse(0, 0, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c7d6dd';
      ctx.beginPath(); ctx.ellipse(0, -2, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7e8f97'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, 12); ctx.stroke();
      ctx.restore();
      // antenna + light
      ctx.strokeStyle = '#b9c6cc'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(core.T.x + 4, core.T.y - 4); ctx.lineTo(core.T.x + 4, core.T.y - 24); ctx.stroke();
      const blink = 0.4 + 0.6 * Math.abs(Math.sin(t * 3));
      ctx.fillStyle = 'rgba(255,90,60,' + blink + ')';
      ctx.beginPath(); ctx.arc(core.T.x + 4, core.T.y - 25, 2.4, 0, 7); ctx.fill();
    } else if (b.type === 'power') {
      const box = prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
      bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.3, 0.44, amberWin, 2);
      bandOnFace(box.g.B, box.g.R, box.B, box.R, 0.3, 0.44, amberWin, 2);
      for (let i = 0; i < 2; i++) {
        const cx = box.cx + (i === 0 ? -14 : 10);
        const cy = box.cy + (i === 0 ? 4 : -2);
        ctx.fillStyle = '#8a9a90';
        ctx.beginPath(); ctx.ellipse(cx, cy - 12, 9, 4, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#6e7f75';
        ctx.fillRect(cx - 9, cy - 12, 18, 12);
        ctx.beginPath(); ctx.ellipse(cx, cy, 9, 4, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(210,225,218,.18)';
        ctx.beginPath(); ctx.ellipse(cx - 2, cy - 13, 5, 2, 0, 0, 7); ctx.fill();
      }
      const glow = 0.35 + 0.35 * Math.sin(t * 2.2);
      ctx.fillStyle = 'rgba(120,255,170,' + glow + ')';
      ctx.beginPath(); ctx.arc(box.cx, box.cy + 10, 2.6, 0, 7); ctx.fill();
    } else if (b.type === 'barracks') {
      const box = prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
      bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.26, 0.40, amberWin, 2);
      bandOnFace(box.g.B, box.g.R, box.B, box.R, 0.26, 0.40, amberWin, 2);
      const roof = prism(b.tx + 0.3, b.ty + 0.3, def.w - 0.6, def.h - 0.6, 10, { top: shade(col, -0.06), left: shade(col, -0.55), right: shade(col, -0.3) }, def.height + LIFT);
      // flag
      ctx.strokeStyle = '#8a8f92'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(roof.T.x + 2, roof.T.y); ctx.lineTo(roof.T.x + 2, roof.T.y - 20); ctx.stroke();
      const wave = Math.sin(t * 4) * 1.6;
      ctx.fillStyle = enemy ? '#c04434' : '#d8a24a';
      ctx.beginPath();
      ctx.moveTo(roof.T.x + 2, roof.T.y - 20);
      ctx.lineTo(roof.T.x + 15, roof.T.y - 17 + wave);
      ctx.lineTo(roof.T.x + 2, roof.T.y - 13);
      ctx.closePath(); ctx.fill();
    } else if (b.type === 'factory') {
      const box = prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
      // big roll door on front-left face
      bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.02, 0.46, shade(col, -0.62), 1);
      bandOnFace(box.g.B, box.g.R, box.B, box.R, 0.02, 0.46, shade(col, -0.55), 1);
      bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.5, 0.6, amberWin, 3);
      // chimney + smoke
      const chx = box.cx + 16, chy = box.cy - 4;
      ctx.fillStyle = '#4c5257';
      ctx.fillRect(chx - 4, chy - 22, 8, 22);
      ctx.fillStyle = '#6a7176';
      ctx.fillRect(chx - 5, chy - 25, 10, 4);
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.5 + i * 0.33) % 1;
        ctx.fillStyle = 'rgba(180,190,195,' + (0.28 * (1 - ph)) + ')';
        ctx.beginPath(); ctx.arc(chx + Math.sin(ph * 6 + i) * 5, chy - 28 - ph * 24, 3 + ph * 6, 0, 7); ctx.fill();
      }
      // crane rail
      ctx.strokeStyle = '#7d878d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(box.L.x + 8, box.L.y + 2); ctx.lineTo(box.R.x - 8, box.R.y + 2); ctx.stroke();
    } else if (b.type === 'engineer') {
      const box = prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
      bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.3, 0.44, 'rgba(130,210,255,.7)', 2);
      bandOnFace(box.g.B, box.g.R, box.B, box.R, 0.3, 0.44, 'rgba(130,210,255,.55)', 2);
      // dome
      ctx.fillStyle = shade(col, 0.22);
      ctx.beginPath(); ctx.ellipse(box.cx, box.cy + 2, 16, 12, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = 'rgba(160,225,255,' + (0.25 + 0.25 * Math.sin(t * 2.6)) + ')';
      ctx.beginPath(); ctx.ellipse(box.cx, box.cy + 2, 7, 5, 0, Math.PI, 0); ctx.fill();
      // crates
      ctx.fillStyle = '#8a7a4f';
      ctx.fillRect(box.B.x - 22, box.B.y - 10, 9, 9);
      ctx.fillStyle = '#9c8b5c';
      ctx.fillRect(box.B.x - 13, box.B.y - 14, 8, 8);
    } else if (b.type === 'radar') {
      const box = prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
      ctx.strokeStyle = '#8f9aa0'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(box.cx, box.cy); ctx.lineTo(box.cx, box.cy - 26); ctx.stroke();
      ctx.save();
      ctx.translate(box.cx, box.cy - 30);
      ctx.rotate(Math.sin(t * 1.1) * 0.6);
      ctx.fillStyle = '#aebbc1';
      ctx.beginPath(); ctx.ellipse(0, 0, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cfdbe0';
      ctx.beginPath(); ctx.ellipse(0, -3, 11, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#dfe8ec'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 4); ctx.stroke();
      ctx.restore();
      const blink = 0.3 + 0.7 * Math.abs(Math.sin(t * 2));
      ctx.fillStyle = 'rgba(255,120,70,' + blink + ')';
      ctx.beginPath(); ctx.arc(box.cx, box.cy - 56, 2.2, 0, 7); ctx.fill();
    } else {
      prism(b.tx, b.ty, def.w, def.h, def.height, pal, LIFT);
    }
  }

  function drawUnit(u) {
    const p = isoC(u.tx, u.ty);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    const sc0 = UNITS[u.type].scale || 1.8;
    ctx.beginPath(); ctx.ellipse(p.x + 1, p.y + 2, 5.5 * sc0, 2.2 * sc0, 0, 0, 7); ctx.fill();
    ctx.translate(p.x, p.y);
    const US = UNITS[u.type].scale || 1.8;
    ctx.scale(US * (u.face < 0 ? -1 : 1), US);
    const col = u.bug ? '#8b7f6a' : UNITS[u.type].color;

    if (u.type === 'soldier') {
      ctx.strokeStyle = '#3b3226'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-1.6, -5); ctx.lineTo(-2.6 + Math.sin(state.time * 6) * 1.5, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(1.6, -5); ctx.lineTo(2.6 - Math.sin(state.time * 6) * 1.5, 0); ctx.stroke();
      ctx.fillStyle = col; rrect(-2.6, -11, 5.2, 7, 1.6); ctx.fill();
      ctx.fillStyle = '#d9b78e'; ctx.beginPath(); ctx.arc(0, -13, 2.4, 0, 7); ctx.fill();
      ctx.fillStyle = shade(col, -0.3); ctx.beginPath(); ctx.arc(0, -13.6, 2.7, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = '#4a4132'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0.6, -8); ctx.lineTo(7, -9.5); ctx.stroke();
    } else if (u.type === 'dog') {
      ctx.strokeStyle = '#4a3626'; ctx.lineWidth = 1.4;
      for (let i = -1; i <= 1; i += 2) {
        ctx.beginPath(); ctx.moveTo(i * 2.4, -3); ctx.lineTo(i * 3.4, 0); ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.ellipse(0, -5.4, 5.6, 3, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(5, -7, 2.7, 0, 7); ctx.fill();
      ctx.fillStyle = shade(col, -0.25);
      ctx.beginPath(); ctx.moveTo(5.6, -9); ctx.lineTo(7.4, -11); ctx.lineTo(7.2, -8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-4.8, -6); ctx.lineTo(-7.4, -9 - Math.sin(state.time * 8) * 1.2); ctx.stroke();
    } else if (u.type === 'tank') {
      ctx.fillStyle = '#242a2e'; rrect(-11, -8, 22, 6, 2); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(-10, -8); ctx.lineTo(9, -8); ctx.lineTo(11, -11); ctx.lineTo(-9, -11); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(col, -0.18); rrect(-4, -13.5, 8, 5, 1.5); ctx.fill();
      ctx.strokeStyle = '#31383d'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(3, -12); ctx.lineTo(17, -12); ctx.stroke();
      ctx.fillStyle = 'rgba(255,200,120,.6)';
      ctx.fillRect(14, -13.2, 3, 2);
    } else {
      // recon car
      ctx.fillStyle = '#232a2e';
      ctx.beginPath(); ctx.arc(-6, -2.6, 3, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(6, -2.6, 3, 0, 7); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(-11, -8.5); ctx.lineTo(9, -8.5); ctx.lineTo(11, -5); ctx.lineTo(-11, -5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(180,225,245,.75)';
      ctx.beginPath(); ctx.moveTo(-1, -8.5); ctx.lineTo(6, -8.5); ctx.lineTo(6, -12); ctx.lineTo(0, -12); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#8c9aa2'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-9, -9); ctx.lineTo(-9, -16); ctx.stroke();
    }
    ctx.restore();

    if (u.bug) {
      const bob = Math.sin(state.time * 9) * 1.5;
      ctx.save();
      ctx.fillStyle = 'rgba(255,70,40,.95)';
      ctx.beginPath(); ctx.arc(p.x + 12, p.y - 30 + bob, 8, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff5ee';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', p.x + 12, p.y - 30 + bob);
      ctx.restore();
    }
  }

  function drawEffect(e) {
    const k = e.t / e.life;
    if (e.kind === 'boom') {
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = 'rgba(255,190,80,.9)';
      ctx.beginPath(); ctx.arc(e.x, e.y, (8 + k * 26) * e.s, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,110,40,.75)';
      ctx.beginPath(); ctx.arc(e.x, e.y, (4 + k * 16) * e.s, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,230,180,.8)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, (6 + k * 34) * e.s, 0, 7); ctx.stroke();
      ctx.restore();
    } else if (e.kind === 'fire') {
      ctx.save();
      ctx.globalAlpha = 1 - k;
      const c = k < 0.4 ? '#ffe58a' : k < 0.75 ? '#ff9a3c' : '#d63c18';
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.s * (1 - k * 0.5), 0, 7); ctx.fill();
      ctx.restore();
    }
  }

  function drawGhost() {
    const def = BUILDINGS[state.buildMode];
    const h = state.hover;
    const T = gp(h.tx, h.ty), R = gp(h.tx + def.w, h.ty), B = gp(h.tx + def.w, h.ty + def.h), L = gp(h.tx, h.ty + def.h);
    ctx.save();
    ctx.globalAlpha = 0.72;
    poly([T, R, B, L], h.ok ? 'rgba(120,220,120,.30)' : 'rgba(255,80,60,.30)',
      h.ok ? 'rgba(150,255,150,.9)' : 'rgba(255,110,90,.9)');
    ctx.strokeStyle = h.ok ? 'rgba(150,255,150,.9)' : 'rgba(255,110,90,.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(T.x, T.y); ctx.lineTo(R.x, R.y); ctx.lineTo(B.x, B.y); ctx.lineTo(L.x, L.y); ctx.closePath();
    ctx.stroke();
    if (h.err) {
      ctx.fillStyle = 'rgba(20,10,8,.85)';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      const w = 200, x = (T.x + B.x) / 2, y = T.y - 12;
      ctx.fillRect(x - w / 2, y - 16, w, 22);
      ctx.fillStyle = '#ffb0a0';
      ctx.fillText(h.err, x, y);
    }
    ctx.restore();
  }

  /* ---------------- UI sync ---------------- */
  let uiTimer = 0;
  function syncUI(force) {
    const ps = powerStats();
    $('credits').textContent = Math.floor(state.credits);
    $('power').textContent = ps.use + ' / ' + ps.cap;
    $('stage').textContent = Math.min(state.stage + 1, MISSIONS.length) + ' / ' + MISSIONS.length;
    $('army').textContent = state.units.length;

    document.querySelectorAll('#build-grid .card').forEach((el) => {
      const def = BUILDINGS[el.dataset.key];
      el.disabled = state.credits < def.cost;
      el.classList.toggle('active', state.buildMode === el.dataset.key);
    });
    document.querySelectorAll('#prod-grid .card').forEach((el) => {
      const u = UNITS[el.dataset.unit];
      const hasB = state.buildings.some((b) => b.type === u.from);
      el.disabled = !hasB || state.credits < u.cost;
    });

    // queue
    const qEl = $('queue');
    if (!state.queue.length) {
      qEl.innerHTML = '<div class="queue-empty">生产队列空闲</div>';
    } else {
      qEl.innerHTML = state.queue.map((it, i) => {
        const pc = Math.floor((it.t / it.dur) * 100);
        return '<div class="q-item"><span class="tt">' + UNITS[it.key].name + '</span>' +
          '<span class="q-bar"><i style="width:' + pc + '%"></i></span>' +
          '<span class="pc">' + (i === 0 ? pc + '%' : '排队') + '</span></div>';
      }).join('');
    }

    // army
    const counts = {};
    let bugs = 0;
    for (const u of state.units) {
      counts[u.type] = (counts[u.type] || 0) + 1;
      if (u.bug) bugs++;
    }
    const aEl = $('army-list');
    const rows = Object.keys(counts).map((k) => {
      const bugRow = state.units.some((u) => u.type === k && u.bug);
      return '<div class="army-row' + (bugRow ? ' bug' : '') + '">' +
        '<i style="background:' + UNITS[k].color + '"></i>' +
        UNITS[k].name + (bugRow ? ' <span style="color:#ff8a70;font-size:9px">BUG</span>' : '') +
        '<span class="cnt">' + counts[k] + '</span></div>';
    });
    aEl.innerHTML = rows.length ? rows.join('') : '<div class="queue-empty">暂无部队</div>';
    $('squad-power').textContent = '战力 ' + squadPower().toFixed(1) + (bugs ? ' · 故障 ' + bugs : '');

    // mission bar
    const m = MISSIONS[Math.min(state.stage, MISSIONS.length - 1)];
    $('mission-name').textContent = m.name;
    $('mission-desc').textContent = m.desc;
    const chance = missionChance();
    $('chance-bar').style.width = Math.round(chance * 100) + '%';
    $('chance-val').textContent = Math.round(chance * 100) + '%';
    $('attack-btn').disabled = state.phase !== 'idle' || state.units.filter((u) => !u.bug).length < 3;
    if (state.phase !== 'idle') $('attack-btn').textContent = state.phase === 'march' ? '部队行进中…' : state.phase === 'clash' ? '交战中…' : '部队返航中…';
    else $('attack-btn').textContent = '出击 · 集结进攻';
  }

  /* ---------------- loop ---------------- */
  let last = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    update(dt);
    render();
    uiTimer += dt;
    if (uiTimer > 0.12) { uiTimer = 0; syncUI(); }
    requestAnimationFrame(frame);
  }

  /* ---------------- boot ---------------- */
  function init() {
    generateTerrain();
    buildTerrainTexture();

    addBuilding('hq', 5, 15);
    addBuilding('power', 9, 14);
    addBuilding('barracks', 8, 17);

    addBuilding('hq', 20, 3, 'enemy');
    addBuilding('factory', 17, 6, 'enemy');
    addBuilding('radar', 23, 7, 'enemy');
    addBuilding('power', 23, 4, 'enemy');

    buildUI();
    resize();

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onClick);
    canvas.addEventListener('pointerleave', () => { state.hover = null; state.selected = null; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { state.buildMode = null; syncUI(true); }
      if (e.key === ' ') { e.preventDefault(); if (!$('attack-btn').disabled) startAttack(); }
    });
    $('attack-btn').addEventListener('click', startAttack);

    log('开发基地已启动 · 部署开发环境，生产开发任务', 'ok');
    syncUI(true);
    requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
  }

  init();
})();
