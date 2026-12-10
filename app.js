// 开发基地 · 等距地图界面。
// 建筑 = 开发工具/环境，兵种 = 开发任务，工程车队 = Agent，变色龙 = 地图上的 NPC。
// 数据来自 /api/state（runtime/map-theme.json + runtime/agents.json）。

const $ = (id) => document.getElementById(id);

const TW = 64, TH = 32, MAP_W = 40, MAP_H = 40;
const BASE_X = 18, BASE_Y = 18;

const canvas = $('map');
const ctx = canvas.getContext('2d');
const mini = $('mini');
const mctx = mini.getContext('2d');

const state = {
  token: '',
  remote: false,
  data: null,
  items: [],
  buildings: [],
  units: [],
  trucks: [],
  npc: null,
  npcLine: '',
  npcLineAt: 0,
  mode: 'guide',
  messages: [],
  hover: null,
  selected: null,
  time: 0,
  effects: [],
  cam: { s: 1, cx: 0, cy: 0, w: 0, h: 0 },
  drag: null,
  dpr: 1,
};

/* ---------------- 工具 ---------------- */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

function hex2rgb(h) {
  if (typeof h !== 'string' || h[0] !== '#') return { r: 128, g: 128, b: 128 };
  h = h.replace('#', '');
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}
function shade(hex, f) {
  if (typeof hex !== 'string' || hex[0] !== '#') return hex;
  const c = hex2rgb(hex);
  const t = f > 0 ? 255 : 0;
  const p = Math.min(1, Math.abs(f));
  return `rgb(${Math.round(c.r + (t - c.r) * p)},${Math.round(c.g + (t - c.g) * p)},${Math.round(c.b + (t - c.b) * p)})`;
}
function alpha(hex, a) {
  if (typeof hex !== 'string' || hex[0] !== '#') return hex;
  const c = hex2rgb(hex);
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

function gp(tx, ty) { return { x: (tx - ty) * TW / 2, y: (tx + ty) * TH / 2 }; }
function screenToTile(wx, wy) {
  return { tx: (wx / (TW / 2) + wy / (TH / 2)) / 2, ty: (wy / (TH / 2) - wx / (TW / 2)) / 2 };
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

// 立体块。lift 是底面高度，height 是这一段的高度，所以可以一段一段往上叠。
// 返回顶面四角与底面四角，方便在墙面和屋顶挂细节。
function prism(tx, ty, w, h, height, pal, lift) {
  const base = lift || 0;
  const T = gp(tx, ty), R = gp(tx + w, ty), B = gp(tx + w, ty + h), L = gp(tx, ty + h);
  const up = (p) => ({ x: p.x, y: p.y - height - base });
  const dn = (p) => ({ x: p.x, y: p.y - base });
  const T2 = up(T), R2 = up(R), B2 = up(B), L2 = up(L);
  const L0 = dn(L), B0 = dn(B), R0 = dn(R);
  poly([L0, B0, B2, L2], pal.left);
  poly([B0, R0, R2, B2], pal.right);
  poly([T2, R2, B2, L2], pal.top);
  // 描边，让立体块的棱角清楚
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(T2.x, T2.y); ctx.lineTo(R2.x, R2.y); ctx.lineTo(B2.x, B2.y); ctx.lineTo(L2.x, L2.y);
  ctx.closePath(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(L2.x, L2.y); ctx.lineTo(B2.x, B2.y); ctx.lineTo(B0.x, B0.y); ctx.lineTo(L0.x, L0.y);
  ctx.closePath(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(B2.x, B2.y); ctx.lineTo(R2.x, R2.y); ctx.lineTo(R0.x, R0.y); ctx.lineTo(B0.x, B0.y);
  ctx.closePath(); ctx.stroke();
  return {
    T: T2, R: R2, B: B2, L: L2,
    g: { T: dn(T), R: R0, B: B0, L: L0 },
    cx: (T2.x + B2.x) / 2, cy: (T2.y + B2.y) / 2,
  };
}

function bandOnFace(a, b, qa, qb, f1, f2, color, n) {
  for (let i = 0; i < n; i++) {
    const s0 = (i + 0.16) / n, s1 = (i + 0.84) / n;
    const P = (f, s) => ({
      x: lerp(lerp(a.x, b.x, s), lerp(qa.x, qb.x, s), f),
      y: lerp(lerp(a.y, b.y, s), lerp(qa.y, qb.y, s), f),
    });
    poly([P(f1, s0), P(f1, s1), P(f2, s1), P(f2, s0)], color);
  }
}

function windows(box, color) {
  bandOnFace(box.g.L, box.g.B, box.L, box.B, 0.26, 0.48, color, 3);
  bandOnFace(box.g.B, box.g.R, box.B, box.R, 0.26, 0.48, color, 3);
}

/* ---------------- 地形 ---------------- */

const TILE_RGB = {
  grass: [60, 72, 41],
  dirt: [84, 70, 46],
  sand: [106, 91, 54],
  water: [30, 60, 70],
  concrete: [64, 68, 73],
};
function tileColor(type, v) {
  const b = TILE_RGB[type];
  const k = 0.92 + v * 0.16;
  return `rgb(${Math.round(b[0] * k)},${Math.round(b[1] * k)},${Math.round(b[2] * k)})`;
}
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

const tiles = [];
const decos = [];
function generateTerrain() {
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const n = 0.62 * noise(tx, ty, 7.5) + 0.38 * noise(tx + 11, ty + 7, 3.4);
      let type = n < 0.36 ? 'grass' : n < 0.58 ? 'dirt' : 'sand';
      // 基地地面
      if (Math.abs(tx - BASE_X) <= 9 && Math.abs(ty - BASE_Y) <= 7) type = 'concrete';
      // 基地旁的土路
      if (ty >= 16 && ty <= 18 && tx >= 8 && tx <= 27) type = 'concrete';
      // 湖
      if (Math.hypot(tx - 33, ty - 8) < 4.4) type = 'water';
      const v = hash2(tx * 3 + 1, ty * 7 + 5) * 0.7 + hash2(tx * 13 + 9, ty * 5 + 3) * 0.3;
      tiles[ty * MAP_W + tx] = { type, v, col: tileColor(type, v) };
      const far = Math.abs(tx - BASE_X) > 11 || Math.abs(ty - BASE_Y) > 9;
      if (far && type === 'grass' && hash2(tx + 31, ty + 17) > 0.84) decos.push({ tx, ty, kind: 'tree', s: hash2(tx, ty) });
      if (far && (type === 'dirt' || type === 'sand') && hash2(tx + 71, ty + 23) > 0.94) decos.push({ tx, ty, kind: 'rock', s: hash2(tx + 5, ty) });
      if ((tx < 3 || ty < 3 || tx > MAP_W - 4 || ty > MAP_H - 4) && hash2(tx * 7, ty * 3) > 0.72) decos.push({ tx, ty, kind: 'rock', s: hash2(tx, ty) });
    }
  }
}

let terrainCanvas = null;
function buildTerrainTexture() {
  const minX = -(MAP_H * TW / 2), maxX = MAP_W * TW / 2;
  const minY = -TH, maxY = (MAP_W + MAP_H) * TH / 2;
  const PAD = 200;
  terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = Math.ceil(maxX - minX + PAD * 2);
  terrainCanvas.height = Math.ceil(maxY - minY + PAD * 2);
  const c = terrainCanvas.getContext('2d');
  c.setTransform(1, 0, 0, 1, PAD - minX, PAD - minY);

  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const t = tiles[ty * MAP_W + tx];
      const p0 = gp(tx, ty), p1 = gp(tx + 1, ty), p2 = gp(tx + 1, ty + 1), p3 = gp(tx, ty + 1);
      c.beginPath();
      c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.lineTo(p2.x, p2.y); c.lineTo(p3.x, p3.y);
      c.closePath();
      c.fillStyle = t.col; c.fill();
      c.strokeStyle = 'rgba(0,0,0,.10)'; c.lineWidth = 1; c.stroke();
      if (t.type === 'concrete') {
        c.fillStyle = 'rgba(255,255,255,.03)';
        c.fill();
        c.strokeStyle = 'rgba(0,0,0,.18)';
        c.stroke();
      }
      if (t.type === 'water' && t.v > 0.6) {
        c.strokeStyle = 'rgba(140,200,215,.16)';
        c.beginPath();
        c.moveTo((p0.x + p3.x) / 2 - 6, (p0.y + p3.y) / 2 + 4);
        c.lineTo((p0.x + p3.x) / 2 + 6, (p0.y + p3.y) / 2 + 8);
        c.stroke();
      }
    }
  }

  decos.sort((a, b) => (a.tx + a.ty) - (b.tx + b.ty));
  for (const d of decos) {
    const p = gp(d.tx + 0.5, d.ty + 0.5);
    c.fillStyle = 'rgba(0,0,0,.24)';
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
    } else {
      c.fillStyle = '#5b5852';
      c.beginPath(); c.moveTo(p.x - 8, p.y + 1); c.lineTo(p.x - 3, p.y - 6); c.lineTo(p.x + 3, p.y - 4); c.lineTo(p.x + 8, p.y + 1); c.closePath(); c.fill();
      c.fillStyle = '#6e6a63';
      c.beginPath(); c.moveTo(p.x - 3, p.y - 6); c.lineTo(p.x + 3, p.y - 4); c.lineTo(p.x + 1, p.y - 2); c.lineTo(p.x - 4, p.y - 3); c.closePath(); c.fill();
    }
  }
  terrainCanvas.pad = PAD;
}

/* ---------------- 布局 ---------------- */

const LAYOUT = {
  hq: [16, 15],
  barracks: [11, 16],
  'engineer-camp': [11, 11],
  'war-factory': [21, 16],
  reactor: [25, 12],
  tower: [20, 22],
  radar: [23, 21],
  farm: [5, 13],
  'ore-warehouse': [16, 22],
  bridge: [8, 19],
};

const LOOK = {
  hq: { h: 74, roof: 'dish' },
  barracks: { h: 38, roof: 'gable' },
  'engineer-camp': { h: 40, roof: 'dome' },
  'war-factory': { h: 52, roof: 'chimney' },
  reactor: { h: 64, roof: 'core' },
  tower: { h: 34, roof: 'turret' },
  radar: { h: 46, roof: 'radar' },
  farm: { h: 4, roof: 'field' },
  'ore-warehouse': { h: 32, roof: 'ore' },
  bridge: { h: 50, roof: 'arc' },
};

const UNIT_HOME = {
  'land-tank': [23, 20.4],
  'air-tank': [20, 13],
  submarine: [12.4, 20.6],
  motorcycle: [12.5, 18.4],
  dog: [25, 22],
  suicide: [17, 24],
};

function parseFootprint(fp) {
  const m = /^(\d+)\s*[×x*]\s*(\d+)$/.exec(String(fp || '').trim());
  return m ? { w: +m[1], h: +m[2] } : { w: 2, h: 2 };
}

function prepareItems() {
  state.items = state.data.items || [];
  state.buildings = state.items
    .filter((i) => i.kind === '建筑')
    .map((item) => {
      const fp = parseFootprint(item.footprint);
      const pos = LAYOUT[item.id] || [BASE_X + 2, BASE_Y + 2];
      return { item, tx: pos[0], ty: pos[1], w: fp.w, h: fp.h };
    });

  state.units = state.items
    .filter((i) => i.kind === '兵种')
    .map((item) => {
      const home = UNIT_HOME[item.id] || [BASE_X, BASE_Y + 3];
      const b = { item, home, tx: home[0] + rand(-1.5, 1.5), ty: home[1] + rand(-1.5, 1.5), wx: home[0], wy: home[1], face: 1, wait: rand(1, 4) };
      return b;
    });

  state.trucks = [
    { t: 0, speed: 0.9, phase: 0 },
    { t: 0.35, speed: 0.95, phase: 0.3 },
    { t: 0.7, speed: 0.85, phase: 0.6 },
  ];

  const npcItem = state.items.find((i) => i.kind === 'NPC');
  state.npc = { item: npcItem || { mapProp: '讲解员', color: '#7A4FBF' }, tx: BASE_X - 3.5, ty: BASE_Y + 4 };
  state.npcLine = '';
}

// 工程车队路线：总指挥中心 → 战车工厂 → 工程师营地 → 回来
const TRUCK_PATH = [
  [22.5, 18.6], [22.5, 13.2], [12.6, 13.2], [12.6, 18.6], [17.5, 18.6], [22.5, 18.6],
];
function pathPoint(t) {
  t = ((t % 1) + 1) % 1;
  const segs = TRUCK_PATH.length - 1;
  const f = t * segs;
  const i = Math.floor(f);
  const k = f - i;
  const a = TRUCK_PATH[i], b = TRUCK_PATH[i + 1];
  return { tx: lerp(a[0], b[0], k), ty: lerp(a[1], b[1], k) };
}

/* ---------------- 绘制：建筑 ---------------- */

// 建筑外观在 buildings.js（分层体积 + 屋顶细节 + 国家风格）。
function drawBuilding(b) {
  BuildingArt.draw(b);
}

/* ---------------- 绘制：兵种 / 车队 / NPC ---------------- */

const ULOOK = {
  'land-tank': 'tank',
  'air-tank': 'air',
  submarine: 'sub',
  motorcycle: 'bike',
  dog: 'dog',
  suicide: 'inf',
};

function drawUnit(u) {
  const p = gp(u.tx, u.ty);
  const col = u.item.color;
  const kind = ULOOK[u.item.id] || 'inf';
  const bob = kind === 'air' ? 14 + Math.sin(state.time * 2.2 + u.tx) * 2 : 0;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 9, 3.6, 0, 0, 7); ctx.fill();
  ctx.translate(p.x, p.y - bob);
  const us = 1.45;
  ctx.scale((u.face < 0 ? -1 : 1) * us, us);
  const t = state.time;

  if (kind === 'tank') {
    ctx.fillStyle = '#20262a'; rrect(-12, -7, 24, 6, 2); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(-11, -7); ctx.lineTo(9, -7); ctx.lineTo(12, -10); ctx.lineTo(-10, -10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(col, -0.2); rrect(-4, -13, 9, 5, 1.5); ctx.fill();
    ctx.strokeStyle = '#31383d'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(4, -11); ctx.lineTo(18, -11); ctx.stroke();
  } else if (kind === 'air') {
    ctx.fillStyle = '#20262a';
    ctx.beginPath(); ctx.ellipse(0, -7, 13, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(0, -11, 11, 5.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = alpha(col, 0.7);
    ctx.beginPath(); ctx.ellipse(-3, -15, 6, 3, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#9fb0b9'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-9, -12); ctx.lineTo(-4, -12); ctx.moveTo(4, -12); ctx.lineTo(9, -12); ctx.stroke();
    ctx.fillStyle = 'rgba(160,220,255,.25)';
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 5, 0, 0, 7); ctx.fill();
  } else if (kind === 'sub') {
    ctx.fillStyle = '#2a3a40';
    ctx.beginPath(); ctx.ellipse(0, -4, 14, 6.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(0, -6, 12, 5.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = shade(col, 0.2); rrect(-3, -12, 7, 6, 2); ctx.fill();
    ctx.strokeStyle = '#6f8188'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, -19); ctx.stroke();
    ctx.fillStyle = 'rgba(255,220,140,.7)'; ctx.fillRect(-10, -8, 3, 2);
  } else if (kind === 'bike') {
    ctx.fillStyle = '#20262a';
    ctx.beginPath(); ctx.arc(-7, -4, 3.4, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -4, 3.4, 0, 7); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(-9, -7); ctx.lineTo(7, -7); ctx.lineTo(10, -11); ctx.lineTo(-6, -11); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d9b78e';
    ctx.beginPath(); ctx.arc(2, -14, 2.4, 0, 7); ctx.fill();
    ctx.fillStyle = alpha(col, 0.75); rrect(1, -17, 3, 3, 1); ctx.fill();
  } else if (kind === 'dog') {
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(0, -6, 6, 3.2, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(5, -8, 2.8, 0, 7); ctx.fill();
    ctx.fillStyle = shade(col, -0.25);
    ctx.beginPath(); ctx.moveTo(5.6, -10); ctx.lineTo(7.4, -12); ctx.lineTo(7.2, -9); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-5, -7); ctx.lineTo(-8, -10 - Math.sin(t * 8) * 1.4); ctx.stroke();
    ctx.strokeStyle = '#4a3626'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-2, -4); ctx.lineTo(-2.6, 0); ctx.moveTo(2, -4); ctx.lineTo(2.6, 0); ctx.stroke();
  } else {
    ctx.strokeStyle = '#3b3226'; ctx.lineWidth = 1.8;
    const sw = Math.sin(t * 6 + u.tx) * 1.6;
    ctx.beginPath(); ctx.moveTo(-1.8, -6); ctx.lineTo(-2.8 + sw, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1.8, -6); ctx.lineTo(2.8 - sw, 0); ctx.stroke();
    ctx.fillStyle = col; rrect(-3, -12, 6, 7, 1.6); ctx.fill();
    ctx.fillStyle = '#d9b78e'; ctx.beginPath(); ctx.arc(0, -14, 2.6, 0, 7); ctx.fill();
    ctx.fillStyle = shade(col, -0.35);
    ctx.beginPath(); ctx.arc(0, -14.6, 2.9, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#4a4132'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0.6, -9); ctx.lineTo(7, -10.5); ctx.stroke();
  }
  ctx.restore();
}

function drawTruck(tr) {
  const p = gp(tr.tx, tr.ty);
  const ang = Math.atan2(tr.ty - tr.pty, tr.tx - tr.ptx);
  const face = Math.cos(ang) < 0 ? -1 : 1;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.32)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 13, 4.5, 0, 0, 7); ctx.fill();
  ctx.translate(p.x, p.y);
  ctx.scale(face * 1.3, 1.3);
  ctx.fillStyle = '#181d21';
  ctx.beginPath(); ctx.arc(-8, -3, 3.4, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(7, -3, 3.4, 0, 7); ctx.fill();
  ctx.fillStyle = '#2F6FD0';
  rrect(-13, -13, 15, 9, 1.5); ctx.fill();
  ctx.fillStyle = '#9CC3F0';
  rrect(1, -16, 10, 12, 1.5); ctx.fill();
  ctx.fillStyle = 'rgba(20,30,40,.65)';
  rrect(3, -14, 6, 4, 1); ctx.fill();
  ctx.fillStyle = '#C8A04A';
  ctx.fillRect(-11, -16, 11, 3);
  ctx.strokeStyle = 'rgba(255,255,255,.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(-13, -13, 15, 9);
  ctx.restore();
}

function drawNpc() {
  const n = state.npc;
  if (!n) return;
  const p = gp(n.tx, n.ty);
  const mode = currentMode();
  const col = mode ? mode.color : n.item.color;
  const t = state.time;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.34)';
  ctx.beginPath(); ctx.ellipse(p.x + 1, p.y + 2, 11, 4.4, 0, 0, 7); ctx.fill();

  // 光环
  ctx.strokeStyle = alpha(col, 0.25 + 0.18 * Math.sin(t * 2.4));
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 1, 15 + Math.sin(t * 2) * 2, 7, 0, 0, 7); ctx.stroke();

  ctx.translate(p.x, p.y);
  ctx.scale(1.3, 1.3);
  const bob = Math.sin(t * 1.8) * 0.9;
  // 尾巴
  ctx.strokeStyle = shade(col, -0.25);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(6, -8 + bob);
  ctx.quadraticCurveTo(15, -6 + bob, 14, -14 + bob);
  ctx.stroke();
  // 身体
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.ellipse(0, -12 + bob, 8, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = alpha('#000000', 0.16);
  ctx.beginPath(); ctx.ellipse(2.5, -11 + bob, 4, 8.5, 0, 0, 7); ctx.fill();
  // 头
  ctx.fillStyle = shade(col, 0.12);
  ctx.beginPath(); ctx.ellipse(0, -25 + bob, 6.4, 5.6, 0, 0, 7); ctx.fill();
  // 眼睛
  ctx.fillStyle = '#f7f3d8';
  ctx.beginPath(); ctx.arc(-3.4, -26 + bob, 2.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(3.4, -26 + bob, 2.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#20262a';
  const look = Math.sin(t * 0.6) * 0.9;
  ctx.beginPath(); ctx.arc(-3.4 + look, -26 + bob, 1.3, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(3.4 + look, -26 + bob, 1.3, 0, 7); ctx.fill();
  // 嘴
  ctx.strokeStyle = shade(col, -0.45); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, -22 + bob, 2.6, 0.15, Math.PI - 0.15); ctx.stroke();
  // 手
  ctx.strokeStyle = shade(col, 0.2); ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(-7, -16 + bob); ctx.lineTo(-10, -10 + bob); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(7, -16 + bob); ctx.lineTo(10.5, -12 + bob); ctx.stroke();
  ctx.restore();

  // 名牌
  ctx.save();
  ctx.font = '10px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(8,10,12,.7)';
  const tag = `${mode ? mode.name : '讲解员'} · NPC`;
  const w = ctx.measureText(tag).width + 10;
  rrect(p.x - w / 2, p.y + 6, w, 14, 3);
  ctx.fill();
  ctx.fillStyle = col;
  ctx.fillText(tag, p.x, p.y + 16);
  ctx.restore();

  // 对话气泡
  if (state.npcLine && state.time - state.npcLineAt < 16) {
    const lines = wrapText(state.npcLine, 15).slice(0, 4);
    ctx.save();
    ctx.font = '11.5px "Microsoft YaHei", sans-serif';
    let wmax = 0;
    for (const ln of lines) wmax = Math.max(wmax, ctx.measureText(ln).width);
    const bw = wmax + 16, bh = lines.length * 16 + 10;
    const bx = p.x + 16, by = p.y - 88 - bh;
    const fade = Math.min(1, (16 - (state.time - state.npcLineAt)) / 2);
    ctx.globalAlpha = clamp(fade, 0, 1);
    ctx.fillStyle = 'rgba(10,13,17,.9)';
    ctx.strokeStyle = alpha(col, 0.7);
    ctx.lineWidth = 1;
    rrect(bx, by, bw, bh, 4);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(10,13,17,.9)';
    ctx.beginPath();
    ctx.moveTo(bx + 12, by + bh);
    ctx.lineTo(bx + 4, by + bh + 8);
    ctx.lineTo(bx + 22, by + bh);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8eef2';
    ctx.textAlign = 'left';
    lines.forEach((ln, i) => ctx.fillText(ln, bx + 8, by + 18 + i * 16));
    ctx.restore();
  }
}

function wrapText(text, n) {
  const out = [];
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  while (s.length > n && out.length < 6) {
    out.push(s.slice(0, n));
    s = s.slice(n);
  }
  if (s) out.push(s);
  return out;
}

/* ---------------- 渲染 ---------------- */

function resize() {
  const r = $('viewport').getBoundingClientRect();
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(r.width * state.dpr));
  canvas.height = Math.max(1, Math.floor(r.height * state.dpr));
  canvas.style.width = r.width + 'px';
  canvas.style.height = r.height + 'px';
  state.cam.w = r.width;
  state.cam.h = r.height;
  fitCamera();
}

function fitCamera() {
  const minX = -(MAP_H * TW / 2), maxX = MAP_W * TW / 2;
  const minY = -TH, maxY = (MAP_W + MAP_H) * TH / 2;
  const cam = state.cam;
  // 默认对准基地，不让整张地图缩成小贴片。
  cam.s = clamp(Math.min(cam.w / (maxX - minX), cam.h / (maxY - minY)) * 2.3, 0.42, 1.35);
  const c = gp(BASE_X, BASE_Y);
  cam.cx = c.x;
  cam.cy = c.y - 30;
}

function render() {
  const cam = state.cam;
  const cw = cam.w, ch = cam.h;
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const grd = ctx.createLinearGradient(0, 0, 0, ch);
  grd.addColorStop(0, '#101619');
  grd.addColorStop(1, '#05080a');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.translate(cw / 2, ch / 2);
  ctx.scale(cam.s, cam.s);
  ctx.translate(-cam.cx, -cam.cy);

  if (terrainCanvas) {
    const minX = -(MAP_H * TW / 2), minY = -TH;
    ctx.drawImage(terrainCanvas, minX - terrainCanvas.pad, minY - terrainCanvas.pad);
  }

  // 悬停格
  if (state.hover && state.hover.building) {
    const b = state.hover.building;
    const T = gp(b.tx, b.ty), R = gp(b.tx + b.w, b.ty), B = gp(b.tx + b.w, b.ty + b.h), L = gp(b.tx, b.ty + b.h);
    poly([T, R, B, L], 'rgba(255,184,77,.10)', 'rgba(255,184,77,.55)');
  }

  const list = [];
  for (const b of state.buildings) list.push({ k: b.tx + b.ty + b.w * 0.4 + b.h * 0.4, fn: () => drawBuilding(b) });
  for (const u of state.units) list.push({ k: u.tx + u.ty + 0.3, fn: () => drawUnit(u) });
  for (const tr of state.trucks) list.push({ k: tr.tx + tr.ty + 0.3, fn: () => drawTruck(tr) });
  list.push({ k: state.npc.tx + state.npc.ty + 0.5, fn: drawNpc });
  list.sort((a, b) => a.k - b.k);
  for (const d of list) {
    try { d.fn(); } catch (err) { if (!d._bad) { d._bad = 1; console.error('建筑绘制失败', err); } }
  }

  ctx.restore();
}

function drawMini() {
  const cw = mini.width, ch = mini.height;
  const sx = cw / MAP_W, sy = ch / MAP_H;
  mctx.clearRect(0, 0, cw, ch);
  mctx.fillStyle = '#0d1416';
  mctx.fillRect(0, 0, cw, ch);
  mctx.fillStyle = '#22301f';
  mctx.fillRect(cw * 0.15, ch * 0.1, cw * 0.75, ch * 0.8);
  mctx.fillStyle = 'rgba(40,90,110,.6)';
  mctx.beginPath(); mctx.arc(33 * sx, 8 * sy, 4.4 * sx, 0, 7); mctx.fill();
  mctx.fillStyle = 'rgba(110,110,105,.35)';
  mctx.fillRect(9 * sx, 14 * sy, 18 * sx, 5 * sy);
  for (const b of state.buildings) {
    mctx.fillStyle = b.item.color;
    mctx.fillRect(b.tx * sx, b.ty * sy, Math.max(2, b.w * sx), Math.max(2, b.h * sy));
  }
  for (const u of state.units) {
    mctx.fillStyle = u.item.color;
    mctx.fillRect(u.tx * sx - 1, u.ty * sy - 1, 2, 2);
  }
  mctx.fillStyle = '#f2e5c8';
  mctx.fillRect(state.npc.tx * sx - 1.5, state.npc.ty * sy - 1.5, 3, 3);
  mctx.strokeStyle = 'rgba(255,184,77,.55)';
  mctx.lineWidth = 1;
  mctx.strokeRect(0.5, 0.5, cw - 1, ch - 1);
}

/* ---------------- 交互 ---------------- */

function toWorld(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const cam = state.cam;
  return {
    wx: (clientX - r.left - cam.w / 2) / cam.s + cam.cx,
    wy: (clientY - r.top - cam.h / 2) / cam.s + cam.cy,
  };
}

function buildingAt(tx, ty) {
  for (const b of state.buildings) {
    if (tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h) return b;
  }
  return null;
}

function npcAt(tx, ty) {
  const n = state.npc;
  return (Math.abs(tx - n.tx) < 1.6 && Math.abs(ty - n.ty) < 1.8) ? n : null;
}

canvas.addEventListener('pointerdown', (e) => {
  state.drag = { x: e.clientX, y: e.clientY, cx: state.cam.cx, cy: state.cam.cy, moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (state.drag) {
    const dx = e.clientX - state.drag.x, dy = e.clientY - state.drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) state.drag.moved = true;
    state.cam.cx = state.drag.cx - dx / state.cam.s;
    state.cam.cy = state.drag.cy - dy / state.cam.s;
    return;
  }
  const { wx, wy } = toWorld(e.clientX, e.clientY);
  const t = screenToTile(wx, wy);
  const b = buildingAt(t.tx, t.ty);
  const n = npcAt(t.tx, t.ty);
  state.hover = { tx: Math.floor(t.tx), ty: Math.floor(t.ty), building: b, npc: n };
  canvas.style.cursor = b || n ? 'pointer' : 'grab';
  if (b) {
    $('status').innerHTML = `<b>${b.item.mapProp}</b> 对应 <b>${b.item.externalTool}</b> · ${b.item.nation} · 占地 ${b.item.footprint}`;
  } else if (n) {
    $('status').innerHTML = '讲解员：点我，问地图上任何一个东西。';
  } else {
    $('status').textContent = '拖动平移 · 滚轮缩放 · 点建筑看它对应哪个工具';
  }
});
canvas.addEventListener('pointerup', (e) => {
  const dragged = state.drag && state.drag.moved;
  state.drag = null;
  if (dragged) return;
  const { wx, wy } = toWorld(e.clientX, e.clientY);
  const t = screenToTile(wx, wy);
  const b = buildingAt(t.tx, t.ty);
  const n = npcAt(t.tx, t.ty);
  if (b) selectBuilding(b);
  else if (n) { $('input').focus(); npcSay(currentMode() ? currentMode().greeting : '我是变色龙。想问哪个建筑？'); }
  else closeCard();
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const cam = state.cam;
  const { wx, wy } = toWorld(e.clientX, e.clientY);
  const before = { ...cam };
  cam.s = clamp(cam.s * (e.deltaY < 0 ? 1.1 : 0.9), 0.32, 2.4);
  // 让光标下的点留在原处
  const r = canvas.getBoundingClientRect();
  const ox = e.clientX - r.left - cam.w / 2;
  const oy = e.clientY - r.top - cam.h / 2;
  cam.cx = wx - ox / cam.s;
  cam.cy = wy - oy / cam.s;
  void before;
}, { passive: false });
canvas.addEventListener('pointerleave', () => { state.hover = null; });

function selectBuilding(b) {
  state.selected = b;
  const i = b.item;
  const card = $('objectCard');
  card.classList.remove('hidden');
  card.innerHTML = `
    <button class="oc-close" title="关闭">×</button>
    <div class="oc-title"><i style="background:${i.color}"></i>${i.mapProp}</div>
    <div class="oc-sub">${i.externalTool} · ${i.nation}</div>
    <div class="oc-row"><span>类型</span><b>${i.kind}</b></div>
    <div class="oc-row"><span>占地</span><b>${i.footprint || '—'}</b></div>
    <div class="oc-row"><span>国家色</span><b style="color:${i.color}">${i.color}</b></div>
    <div class="oc-app">${i.appearance || ''}</div>`;
  card.querySelector('.oc-close').onclick = closeCard;
  npcSay(`${i.mapProp} 对应 ${i.externalTool}。${i.appearance || ''}`);
}

function closeCard() {
  state.selected = null;
  $('objectCard').classList.add('hidden');
}

/* ---------------- 动效 ---------------- */

let last = 0;
let uiTick = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  state.time += dt;

  // 兵种在驻地附近走动
  for (const u of state.units) {
    u.wait -= dt;
    if (u.wait <= 0) {
      u.wait = rand(2.5, 6);
      u.wx = u.home[0] + rand(-3, 3);
      u.wy = u.home[1] + rand(-2.5, 2.5);
    }
    const dx = u.wx - u.tx, dy = u.wy - u.ty;
    const d = Math.hypot(dx, dy);
    if (d > 0.05) {
      const k = Math.min(d, 0.75 * dt) / d;
      u.tx += dx * k;
      u.ty += dy * k;
      u.face = dx - dy < 0 ? -1 : 1;
    }
  }

  // 工程车队沿路线跑
  for (const tr of state.trucks) {
    const prev = pathPoint(tr.t);
    tr.t += dt * 0.022 * tr.speed;
    const p = pathPoint(tr.t);
    tr.ptx = prev.tx; tr.pty = prev.ty;
    tr.tx = p.tx; tr.ty = p.ty;
  }

  render();
  uiTick += dt;
  if (uiTick > 0.3) { uiTick = 0; drawMini(); }
  requestAnimationFrame(frame);
}

/* ---------------- API ---------------- */

// 外网访问用的口令存在浏览器本地，不回传到服务器。
const REMOTE_KEY = 'freebuff.remoteToken';

function savedRemoteToken() {
  try { return localStorage.getItem(REMOTE_KEY) || ''; } catch { return ''; }
}

function needUnlock(msg) {
  const e = new Error(msg || '远程访问要口令');
  e.needUnlock = true;
  return e;
}

async function loadToken() {
  const res = await fetch('/api/session', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.token) {
    state.token = data.token;
    state.remote = false;
    return;
  }
  if (res.ok && data.needToken) {
    state.remote = true;
    const saved = savedRemoteToken();
    if (!saved) throw needUnlock('远程访问要口令');
    state.token = saved;
    return;
  }
  throw new Error(data.error || '拿不到本地口令');
}

async function api(path, opts) {
  const o = opts || {};
  o.headers = { ...(o.headers || {}), 'X-Local-Token': state.token };
  const res = await fetch(path, o);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.remote) {
      try { localStorage.removeItem(REMOTE_KEY); } catch {}
      state.token = '';
      showLock(data.error || '访问口令不对');
      throw needUnlock(data.error || '访问口令不对');
    }
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function tool(name, args) {
  return api('/api/tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ agentId: 'chameleon', modeId: state.mode, tool: name, args }),
  });
}

/* ---------------- 侧栏 ---------------- */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function currentMode() {
  if (!state.data) return null;
  return state.data.chameleon.modes.find((m) => m.id === state.mode) || state.data.chameleon.modes[0];
}

function pushMsg(who, text) {
  const wrap = el('div', 'msg ' + (who === 'me' ? 'me' : who === 'sys' ? 'sys' : ''));
  wrap.append(el('div', 'who', who === 'me' ? '我' : who === 'sys' ? '·' : '龙'), el('div', 'bubble', text));
  $('chat').append(wrap);
  $('chat').scrollTop = $('chat').scrollHeight;
  return wrap.querySelector('.bubble');
}

function npcSay(text) {
  if (!text) return;
  state.npcLine = text;
  state.npcLineAt = state.time;
}

function renderModes() {
  const c = state.data.chameleon;
  const box = $('modes');
  box.innerHTML = '';
  c.modes.forEach((m) => {
    const b = el('button', m.id === state.mode ? 'on' : '', `${m.name} · ${m.badge}`);
    b.style.color = m.id === state.mode ? m.color : '';
    b.onclick = () => setMode(m.id);
    box.append(b);
  });
  const mode = currentMode();
  $('modeName').textContent = mode.name;
  $('modeBadge').textContent = mode.badge;
  $('portraitBox').style.borderColor = mode.color;
  $('modeHint').textContent = mode.canEdit
    ? `可改文件、可跑命令。工具：${mode.tools.join('、')}`
    : `只讲解，不动手。工具：${mode.tools.join('、')}`;
  $('input').placeholder = mode.canEdit ? '说要建什么，变色龙直接动手' : '问一句，变色龙给你讲';
}

function setMode(id) {
  state.mode = id;
  renderModes();
  const mode = currentMode();
  pushMsg('sys', `已切换：${mode.name}。${mode.greeting}`);
  npcSay(mode.greeting);
}

async function send(text) {
  if (!text.trim()) return;
  pushMsg('me', text);
  state.messages.push({ role: 'user', content: text });
  const bubble = pushMsg('npc', '…');
  try {
    const r = await api('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId: 'chameleon', modeId: state.mode, messages: state.messages.slice(-12) }),
    });
    bubble.textContent = r.text || '（空回复）';
    if (r.offline) bubble.textContent += '\n\n（离线模式：模型没连上，先给讲解。）';
    state.messages.push({ role: 'assistant', content: r.text || '' });
    npcSay(r.text || '');
  } catch (e) {
    bubble.textContent = '调用失败：' + e.message;
  }
  $('chat').scrollTop = $('chat').scrollHeight;
}

async function listFiles() {
  try {
    const r = await tool('fs.list', { path: '.' });
    const box = $('files');
    box.innerHTML = '';
    r.list
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
      .forEach((f) => {
        const li = el('li', f.type === 'dir' ? 'dir' : '');
        li.append(el('span', '', f.type === 'dir' ? f.name + '/' : f.name), el('span', '', f.type === 'dir' ? '' : f.size + ' B'));
        box.append(li);
      });
    $('out').textContent = `仓库根目录：${r.path}\n${r.list.length} 项`;
  } catch (e) {
    $('out').textContent = '读取失败：' + e.message;
  }
}

async function runCmd() {
  const cmd = $('cmd').value.trim();
  if (!cmd) return;
  $('out').textContent = '运行中…';
  try {
    const r = await tool('shell.run', { cmd });
    $('out').textContent = `$ ${cmd}\n退出码 ${r.code} · ${r.ms}ms\n\n${r.stdout || ''}${r.stderr ? '\n[stderr]\n' + r.stderr : ''}`;
  } catch (e) {
    $('out').textContent = '被拒绝：' + e.message;
  }
}

async function commit() {
  const message = $('msg').value.trim() || '开发基地提交';
  try {
    const r = await tool('git.commit', { message });
    $('out').textContent = `$ git commit -m "${message}"\n退出码 ${r.code}\n\n${r.stdout || ''}${r.stderr || ''}`;
  } catch (e) {
    $('out').textContent = '被拒绝：' + e.message;
  }
}

/* ---------------- 启动 ---------------- */

/* ---------------- 远程口令锁 ---------------- */

function showLock(message) {
  if ($('unlock')) return;
  const box = document.createElement('div');
  box.id = 'unlock';
  box.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;align-items:center;justify-content:center;background:rgba(5,8,10,.95);padding:24px;';

  const card = document.createElement('form');
  card.style.cssText = 'width:min(360px,100%);background:#121a1e;border:1px solid #2a3a42;border-radius:10px;padding:20px;color:#e8eef2;font:14px/1.7 "Microsoft YaHei",sans-serif;';

  const title = document.createElement('div');
  title.textContent = '远程访问 · 输入口令';
  title.style.cssText = 'font-size:16px;font-weight:700;margin-bottom:6px;';

  const hint = document.createElement('div');
  hint.textContent = message || '这个地址要口令才能操作文件、跑命令。';
  hint.style.cssText = 'font-size:12px;color:#9db0ba;margin-bottom:14px;';

  const input = document.createElement('input');
  input.type = 'password';
  input.autocomplete = 'current-password';
  input.placeholder = '访问口令';
  input.style.cssText = 'width:100%;box-sizing:border-box;background:#0b1114;border:1px solid #2a3a42;border-radius:6px;color:#e8eef2;padding:10px;font:14px "Microsoft YaHei",sans-serif;';

  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.textContent = '进入';
  btn.style.cssText = 'margin-top:12px;width:100%;background:#2F6FD0;border:0;border-radius:6px;color:#fff;padding:10px;font:600 14px "Microsoft YaHei",sans-serif;cursor:pointer;';

  card.append(title, hint, input, btn);
  box.append(card);
  document.body.append(box);
  input.focus();

  card.onsubmit = (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (v.length < 8) { hint.textContent = '口令太短，再输一次。'; return; }
    try { localStorage.setItem(REMOTE_KEY, v); } catch {}
    location.reload();
  };
}

function renderStats() {
  $('statItems').textContent = `${state.items.length}`;
  $('statAgents').textContent = `${state.data.agents.filter((a) => a.role === 'executor').length + state.trucks.length}`;
  $('statModel').textContent = state.data.model.online ? '在线' : '离线';
  $('statModel').style.color = state.data.model.online ? 'var(--green)' : 'var(--red)';
  $('repoPath').textContent = state.data.config.repoPath;
  $('repoPath').title = state.data.config.repoPath;
  const legend = $('legend');
  legend.innerHTML = '';
  (state.data.nations || []).forEach((n) => {
    const s = el('span');
    const i = el('i');
    i.style.background = n.main;
    s.append(i, document.createTextNode(n.name));
    legend.append(s);
  });
}

async function boot() {
  try {
    await loadToken();
    state.data = await api('/api/state');
  } catch (e) {
    if (e.needUnlock) { showLock(e.message); return; }
    $('modeHint').textContent = '底座没起来：' + e.message;
    $('status').textContent = '底座没起来：' + e.message;
    return;
  }
  state.mode = state.data.chameleon.defaultMode;
  prepareItems();
  generateTerrain();
  buildTerrainTexture();
  renderStats();
  renderModes();
  resize();

  const mode = currentMode();
  pushMsg('npc', `${mode.greeting}\n\n模型 ${state.data.model.name} ${state.data.model.online ? '在线' : '离线'}。仓库在本地：${state.data.config.repoPath}`);
  npcSay(mode.greeting);
  $('status').textContent = '拖动平移 · 滚轮缩放 · 点建筑看它对应哪个工具';
  listFiles();

  requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
}

$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('input').value;
  $('input').value = '';
  send(v);
});
$('btnList').onclick = listFiles;
$('btnRun').onclick = runCmd;
$('btnCommit').onclick = commit;
$('cmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') runCmd(); });
window.addEventListener('resize', resize);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeCard();
});

boot();
