// 建筑外观：分层体积 + 屋顶细节 + 国家风格。
// 依赖 app.js 的全局函数：gp / poly / prism / shade / alpha / lerp / rrect / state。
(function () {
  const ACCENT = { 盟军: '#9CC3F0', 苏军: '#E8A08F', 尤里: '#C9A8F0', 中立: '#EAD9A8' };
  const accentOf = (i) => ACCENT[i.nation] || '#EAD9A8';
  const pal = (col, hi, dark) => {
    const d = dark == null ? 0.56 : dark;
    return { top: shade(col, hi == null ? 0.3 : hi), left: shade(col, -d), right: shade(col, -d * 0.45) };
  };

  /* ---------- 立体面工具 ---------- */

  function facePt(box, face, s, f) {
    const a = face === 'L' ? box.g.L : box.g.B;
    const b = face === 'L' ? box.g.B : box.g.R;
    const a2 = face === 'L' ? box.L : box.B;
    const b2 = face === 'L' ? box.B : box.R;
    const gx = lerp(a.x, b.x, s), gy = lerp(a.y, b.y, s);
    const tx = lerp(a2.x, b2.x, s), ty = lerp(a2.y, b2.y, s);
    return { x: lerp(gx, tx, f), y: lerp(gy, ty, f) };
  }

  function faceQ(box, face, s0, s1, f0, f1, color, stroke) {
    poly([
      facePt(box, face, s0, f0), facePt(box, face, s1, f0),
      facePt(box, face, s1, f1), facePt(box, face, s0, f1),
    ], color, stroke);
  }

  function winRow(box, face, n, f0, f1, color, margin) {
    const m = margin == null ? 0.1 : margin;
    const span = (1 - m * 2) / n;
    for (let k = 0; k < n; k++) {
      faceQ(box, face, m + k * span + span * 0.22, m + k * span + span * 0.78, f0, f1, color);
    }
  }

  function dots(box, face, n, f, color, r) {
    const rr = r || 1;
    for (let k = 0; k < n; k++) {
      const p = facePt(box, face, 0.08 + (0.84 * k) / Math.max(1, n - 1), f);
      ctx.fillStyle = color;
      ctx.fillRect(p.x - rr, p.y - rr, rr * 2, rr * 2);
    }
  }

  // 一排小铆钉（屏幕坐标）。
  function dots2(cx, cy, n, color) {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = color;
      ctx.fillRect(cx - ((n - 1) * 8) / 2 + i * 8 - 1, cy, 2, 2);
    }
  }

  // 圆柱：cy 为底面中心屏幕 y。
  function cyl(cx, cy, rx, ry, hgt, col, capCol) {
    const top = cy - hgt;
    const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
    g.addColorStop(0, shade(col, -0.62));
    g.addColorStop(0.4, shade(col, -0.02));
    g.addColorStop(1, shade(col, -0.44));
    ctx.fillStyle = shade(col, -0.68);
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); ctx.closePath(); ctx.fill();
    ctx.fillStyle = g;
    ctx.fillRect(cx - rx, top, rx * 2, hgt);
    ctx.fillStyle = capCol || shade(col, 0.26);
    ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    return top;
  }

  function flag(x, y, col, t, dir) {
    ctx.strokeStyle = '#7c7159';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 32); ctx.stroke();
    const w = 22 * (dir || 1), wv = Math.sin(t * 3 + x) * 2.2;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x, y - 32);
    ctx.quadraticCurveTo(x + w * 0.5, y - 34 + wv, x + w, y - 31 + wv);
    ctx.lineTo(x + w, y - 18 + wv);
    ctx.quadraticCurveTo(x + w * 0.5, y - 20 + wv, x, y - 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.fillRect(x + w * 0.35, y - 29, 3, 9);
  }

  function smoke(x, y, t, n, tint, spread) {
    for (let i = 0; i < (n || 3); i++) {
      const ph = (t * 0.4 + i * (1 / (n || 3))) % 1;
      ctx.fillStyle = `rgba(${tint || '190,196,200'},${0.3 * (1 - ph)})`;
      ctx.beginPath();
      ctx.arc(x + Math.sin(ph * 5 + i * 2) * (spread || 6) + ph * 8, y - ph * 30, 2.5 + ph * 8, 0, 7);
      ctx.fill();
    }
  }

  function cone(x, y, w, h, col) {
    const g = ctx.createLinearGradient(x, y - h, x, y);
    g.addColorStop(0, alpha(col, 0));
    g.addColorStop(1, alpha(col, 0.3));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y - h);
    ctx.lineTo(x + w / 2, y);
    ctx.lineTo(x - w / 2, y);
    ctx.closePath();
    ctx.fill();
  }

  function ring(x, y, r, col, a, lw) {
    ctx.strokeStyle = alpha(col, a);
    ctx.lineWidth = lw || 1.5;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.48, 0, 0, Math.PI * 2); ctx.stroke();
  }

  function box2(b, hh, lift, color) {
    return prism(b.tx + 0.12, b.ty + 0.12, b.w - 0.24, b.h - 0.24, hh, pal(color || b.item.color), lift);
  }

  // 四坡顶：屋檐在 lift 高度，屋脊收到中心，返回屋脊顶点。
  function hipRoof(tx, ty, w, h, lift, rh, col) {
    const T = gp(tx, ty), R = gp(tx + w, ty), B = gp(tx + w, ty + h), L = gp(tx, ty + h);
    const up = (p) => ({ x: p.x, y: p.y - lift });
    const t = up(T), r = up(R), b = up(B), l = up(L);
    const ap = { x: (t.x + b.x) / 2, y: (t.y + b.y) / 2 - rh };
    poly([l, b, ap], shade(col, -0.36));
    poly([b, r, ap], shade(col, -0.04));
    ctx.strokeStyle = 'rgba(0,0,0,.42)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(b.x, b.y); ctx.lineTo(r.x, r.y); ctx.stroke();
    ctx.strokeStyle = shade(col, 0.34);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y); ctx.lineTo(ap.x, ap.y);
    ctx.moveTo(ap.x, ap.y); ctx.lineTo(r.x, r.y);
    ctx.stroke();
    return ap;
  }

  // 单坡长屋顶：屋脊沿长边，只画朝向镜头的坡面。
  function ridgeRoof(tx, ty, w, h, lift, rh, col) {
    const longX = w >= h;
    const T = gp(tx, ty), R = gp(tx + w, ty), B = gp(tx + w, ty + h), L = gp(tx, ty + h);
    const up = (p, k) => ({ x: p.x, y: p.y - lift - (k || 0) });
    let a, b, e1, e2;
    if (longX) {
      a = up(gp(tx, ty + h / 2), rh);
      b = up(gp(tx + w, ty + h / 2), rh);
      e1 = up(L); e2 = up(B);
    } else {
      a = up(gp(tx + w / 2, ty), rh);
      b = up(gp(tx + w / 2, ty + h), rh);
      e1 = up(B); e2 = up(R);
    }
    poly([e1, e2, b, a], shade(col, -0.06));
    ctx.strokeStyle = 'rgba(0,0,0,.42)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y); ctx.stroke();
    ctx.strokeStyle = shade(col, 0.36);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    return { a, b, e1, e2 };
  }

  /* ---------- 总指挥中心 ---------- */

  function hq(b) {
    const { tx, ty, w, h } = b, col = b.item.color, ac = accentOf(b.item), t = state.time;
    prism(tx + 0.04, ty + 0.04, w - 0.08, h - 0.08, 9, pal('#8b7d61', 0.24, 0.5));
    const main = prism(tx + 0.52, ty + 0.52, w - 1.04, h - 1.04, 56, pal(col), 9);
    faceQ(main, 'L', 0.02, 0.98, 0.02, 0.1, shade(col, -0.66));
    faceQ(main, 'R', 0.02, 0.98, 0.02, 0.1, shade(col, -0.5));
    winRow(main, 'L', 3, 0.22, 0.4, 'rgba(140,215,255,.95)');
    winRow(main, 'R', 3, 0.22, 0.4, 'rgba(120,195,240,.8)');
    winRow(main, 'L', 3, 0.55, 0.73, 'rgba(255,205,120,.92)');
    winRow(main, 'R', 3, 0.55, 0.73, 'rgba(255,190,100,.75)');
    for (const k of [0.06, 0.5, 0.94]) {
      faceQ(main, 'L', k - 0.026, k + 0.026, 0, 1, 'rgba(236,214,166,.5)', 'rgba(60,46,24,.35)');
      faceQ(main, 'R', k - 0.026, k + 0.026, 0, 1, 'rgba(236,214,166,.34)', 'rgba(60,46,24,.25)');
    }

    prism(tx + 0.4, ty + 0.4, w - 0.8, h - 0.8, 5, pal('#e2c893', 0.32, 0.4), 65);
    const crown = prism(tx + 0.86, ty + 0.86, w - 1.72, h - 1.72, 16, pal(col, 0.42, 0.42), 70);
    faceQ(crown, 'L', 0.04, 0.96, 0.14, 0.66, 'rgba(150,225,255,.72)');
    faceQ(crown, 'R', 0.04, 0.96, 0.14, 0.66, 'rgba(120,200,240,.6)');
    prism(tx + 0.72, ty + 0.72, w - 1.44, h - 1.44, 5, pal('#f2e0b4', 0.4, 0.34), 86);

    const c = gp(tx + w / 2, ty + h / 2);
    const topY = c.y - 91;
    // 雷达碟
    ctx.strokeStyle = '#9aa4a9';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(c.x, topY); ctx.lineTo(c.x, topY - 8); ctx.stroke();
    ctx.save();
    ctx.translate(c.x, topY - 13);
    ctx.rotate(Math.sin(t * 0.6) * 0.38);
    ctx.fillStyle = '#aab8bf';
    ctx.beginPath(); ctx.ellipse(0, 0, 15, 6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#d9e5ea';
    ctx.beginPath(); ctx.ellipse(0, -2.6, 10.5, 3.4, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7f8a90'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(0, 9); ctx.stroke();
    ctx.restore();
    // 信标
    ctx.fillStyle = `rgba(255,90,60,${0.35 + 0.65 * Math.abs(Math.sin(t * 2.4))})`;
    ctx.beginPath(); ctx.arc(c.x + 20, topY + 4, 2.6, 0, 7); ctx.fill();
    // 金色旗
    const f = gp(tx + w - 0.5, ty + 0.5);
    flag(f.x, f.y - 66, ac, t, 1);
  }

  /* ---------- 兵营 ---------- */

  function barracks(b) {
    const { tx, ty, w, h } = b, col = b.item.color, ac = accentOf(b.item), t = state.time;
    prism(tx + 0.06, ty + 0.06, w - 0.12, h - 0.12, 7, pal('#6d747a', 0.2, 0.5));
    const wall = prism(tx + 0.28, ty + 0.28, w - 0.56, h - 0.56, 30, pal(col), 7);
    // 大门 + 门楣
    faceQ(wall, 'L', 0.3, 0.66, 0.02, 0.52, '#242c31');
    faceQ(wall, 'L', 0.3, 0.66, 0.52, 0.58, ac);
    // 窗
    winRow(wall, 'R', 3, 0.3, 0.56, 'rgba(175,230,255,.9)');
    winRow(wall, 'L', 2, 0.3, 0.56, 'rgba(175,230,255,.75)', 0.22);
    // 坡顶 + 屋脊旗
    const ap = hipRoof(tx + 0.1, ty + 0.1, w - 0.2, h - 0.2, 37, 12, shade(col, -0.52));
    flag(ap.x + 5, ap.y + 2, ac, t, 1);
    const d = facePt(wall, 'L', 0.48, 0);
    ring(d.x + 9, d.y + 9, 12 + Math.sin(t * 1.8) * 3, ac, 0.45, 2);
  }

/* ---------- 工程师营地 ---------- */

  function engineerCamp(b) {
    const { tx, ty, w, h } = b, col = b.item.color, ac = accentOf(b.item), t = state.time;
    prism(tx + 0.06, ty + 0.06, w - 0.12, h - 0.12, 8, pal('#6d747a', 0.2, 0.5));
    const hall = prism(tx + 0.3, ty + 0.3, w - 0.6, h - 0.6, 20, pal(col), 8);
    winRow(hall, 'L', 3, 0.3, 0.62, 'rgba(180,230,255,.85)');
    winRow(hall, 'R', 2, 0.3, 0.62, 'rgba(180,230,255,.7)');
    // 屋檐圈
    prism(tx + 0.24, ty + 0.24, w - 0.48, h - 0.48, 3, pal(shade(col, -0.5), 0.1, 0.5), 28);
    const c = gp(tx + w / 2, ty + h / 2);
    const dTop = c.y - 31;
    // 半球罩
    const g = ctx.createLinearGradient(c.x - 18, 0, c.x + 18, 0);
    g.addColorStop(0, shade(col, -0.5));
    g.addColorStop(0.42, shade(col, 0.16));
    g.addColorStop(1, shade(col, -0.36));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(c.x, dTop, 19, 19, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const k = i / 4;
      ctx.beginPath();
      ctx.ellipse(c.x, dTop, 19 * Math.cos(k * Math.PI / 2), 19, 0, Math.PI, 0);
      ctx.stroke();
    }
    // 顶部灯窗
    ctx.fillStyle = `rgba(170,235,255,${0.45 + 0.3 * Math.sin(t * 2.4)})`;
    ctx.beginPath(); ctx.ellipse(c.x, dTop - 9, 6, 6, 0, Math.PI, 0); ctx.fill();
    // 天线
    ctx.strokeStyle = '#b6c2c8';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(c.x, dTop - 19); ctx.lineTo(c.x, dTop - 38); ctx.stroke();
    ctx.fillStyle = `rgba(255,120,90,${0.4 + 0.6 * Math.abs(Math.sin(t * 3))})`;
    ctx.beginPath(); ctx.arc(c.x, dTop - 40, 2.2, 0, 7); ctx.fill();
    // 传送带
    ctx.strokeStyle = '#3a444a';
    ctx.lineWidth = 4;
    const a = gp(tx + 0.35, ty + h + 0.3), z = gp(tx + w - 0.35, ty + h + 0.3);
    ctx.beginPath(); ctx.moveTo(a.x, a.y - 3); ctx.lineTo(z.x, z.y - 3); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const k = ((t * 0.22 + i / 5) % 1);
      const px = lerp(a.x, z.x, k), py = lerp(a.y, z.y, k);
      ctx.fillStyle = i % 2 ? '#c9a25a' : '#e0bc78';
      ctx.fillRect(px - 3, py - 11, 6, 6);
    }
    const f = gp(tx + 0.42, ty + 0.42);
    flag(f.x, f.y - 31, ac, t, 1);
  }

  /* ---------- 战车工厂 ---------- */

  function warFactory(b) {
    const { tx, ty, w, h } = b, ac = accentOf(b.item), t = state.time;
    const steel = '#5f666b';
    prism(tx + 0.05, ty + 0.05, w - 0.1, h - 0.1, 8, pal('#4a5157', 0.16, 0.5));
    const body = prism(tx + 0.24, ty + 0.24, w - 0.48, h - 0.48, 34, pal(steel), 8);
    faceQ(body, 'L', 0, 1, 0.9, 0.98, '#8f2a20');
    faceQ(body, 'R', 0, 1, 0.9, 0.98, '#7a231b');
    dots(body, 'L', 8, 0.94, '#d8b47a', 1.2);
    dots(body, 'R', 6, 0.94, '#c9a06a', 1.2);
    winRow(body, 'R', 4, 0.4, 0.62, 'rgba(255,210,130,.9)');
    // 卷帘门
    faceQ(body, 'L', 0.15, 0.72, 0.02, 0.7, '#1e2529');
    for (let i = 0; i < 6; i++) {
      faceQ(body, 'L', 0.16, 0.71, 0.05 + i * 0.11, 0.085 + i * 0.11, 'rgba(126,138,146,.5)');
    }
    faceQ(body, 'L', 0.15, 0.72, 0.7, 0.76, '#e0b24a');
    // 厂房顶：长屋脊 + 天窗
    const rf = ridgeRoof(tx + 0.1, ty + 0.1, w - 0.2, h - 0.2, 42, 15, '#3c444a');
    for (let i = 0; i < 3; i++) {
      const k0 = 0.18 + i * 0.24, k1 = k0 + 0.13;
      const P = (k, f) => ({
        x: lerp(lerp(rf.e1.x, rf.e2.x, k), lerp(rf.a.x, rf.b.x, k), f),
        y: lerp(lerp(rf.e1.y, rf.e2.y, k), lerp(rf.a.y, rf.b.y, k), f),
      });
      poly([P(k0, 0.3), P(k1, 0.3), P(k1, 0.72), P(k0, 0.72)], 'rgba(150,190,205,.5)', 'rgba(20,26,30,.5)');
    }
    // 烟囱
    const ch = gp(tx + w - 0.72, ty + 0.7);
    const chTop = cyl(ch.x, ch.y - 30, 10, 4.5, 56, '#5a6166', '#767d82');
    ctx.fillStyle = '#8f2a20';
    ctx.fillRect(ch.x - 10, chTop + 10, 20, 5);
    ctx.fillRect(ch.x - 10, chTop + 26, 20, 5);
    ctx.strokeStyle = 'rgba(0,0,0,.3)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(ch.x, chTop, 10, 4.5, 0, 0, 7); ctx.stroke();
    smoke(ch.x, chTop - 2, t, 4, '205,205,200', 7);
    // 门口木箱
    for (let i = 0; i < 3; i++) {
      prism(tx + 0.3 + (i % 2) * 0.6, ty + h + 0.25, 0.45, 0.45, 9, pal('#6b5a3c'), i === 2 ? 9 : 0);
    }
    const f = gp(tx + 0.4, ty + 0.4);
    flag(f.x, f.y - 96, ac, t, 1);
  }

/* ---------- 核能反应堆 ---------- */

  function reactor(b) {
    const { tx, ty, w, h } = b, col = b.item.color, t = state.time;
    prism(tx + 0.05, ty + 0.05, w - 0.1, h - 0.1, 12, pal('#565d62', 0.16, 0.52));
    const c = gp(tx + 0.95, ty + h / 2 + 0.1);
    // 主体圆筒
    const top = cyl(c.x, c.y - 12, 24, 12, 56, col, shade(col, 0.32));
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = 'rgba(0,0,0,.22)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(c.x - 18 + i * 12, c.y - 12);
      ctx.lineTo(c.x - 18 + i * 12, top);
      ctx.stroke();
    }
    ctx.fillStyle = '#8f2a20';
    ctx.fillRect(c.x - 24, top + 6, 48, 5);
    ctx.fillRect(c.x - 24, top + 24, 48, 4);
    dots2(c.x, top + 13, 7, '#e0bc78');
    // 核心：顶部发光盘 + 脉冲环
    const pulse = 0.35 + 0.35 * Math.sin(t * 2.2);
    ctx.fillStyle = shade(col, -0.36);
    ctx.beginPath(); ctx.ellipse(c.x, top - 4, 15, 7, 0, 0, 7); ctx.fill();
    const gg = ctx.createRadialGradient(c.x, top - 6, 1, c.x, top - 6, 21);
    gg.addColorStop(0, 'rgba(200,255,220,.95)');
    gg.addColorStop(0.42, `rgba(90,240,170,${0.5 + pulse * 0.3})`);
    gg.addColorStop(1, 'rgba(60,200,150,0)');
    ctx.fillStyle = gg;
    ctx.beginPath(); ctx.ellipse(c.x, top - 6, 21, 11, 0, 0, 7); ctx.fill();
    ring(c.x, top - 6, 27 + pulse * 6, '#8dffc4', 0.3 + pulse * 0.3, 1.6);
    // 冷却塔
    const ct = gp(tx + w - 0.62, ty + 0.6);
    const cb = ct.y - 12;
    ctx.fillStyle = '#717a7f';
    ctx.beginPath();
    ctx.moveTo(ct.x - 12, cb);
    ctx.bezierCurveTo(ct.x - 6, cb - 14, ct.x - 7, cb - 28, ct.x - 10, cb - 40);
    ctx.lineTo(ct.x + 10, cb - 40);
    ctx.bezierCurveTo(ct.x + 7, cb - 28, ct.x + 6, cb - 14, ct.x + 12, cb);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#41484d';
    ctx.beginPath(); ctx.ellipse(ct.x, cb - 40, 10, 4.3, 0, 0, 7); ctx.fill();
    smoke(ct.x, cb - 42, t, 4, '228,234,238', 5);
    // 管道
    ctx.strokeStyle = '#7c858a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(c.x + 22, c.y - 22);
    ctx.lineTo(ct.x - 9, cb - 4);
    ctx.stroke();
    ctx.fillStyle = `rgba(255,90,60,${0.3 + 0.7 * Math.abs(Math.sin(t * 3))})`;
    ctx.beginPath(); ctx.arc(c.x + 22, top + 3, 2.4, 0, 7); ctx.fill();
  }

/* ---------- 塔防 ---------- */

  function tower(b) {
    const { tx, ty } = b, col = b.item.color, ac = accentOf(b.item), t = state.time;
    prism(tx + 0.06, ty + 0.06, 0.88, 0.88, 10, pal('#4b5257', 0.2, 0.5));
    const shaft = prism(tx + 0.2, ty + 0.2, 0.6, 0.6, 28, pal(col), 10);
    winRow(shaft, 'L', 1, 0.46, 0.7, 'rgba(255,196,110,.85)', 0.28);
    winRow(shaft, 'R', 1, 0.46, 0.7, 'rgba(255,196,110,.7)', 0.28);
    const head = prism(tx + 0.26, ty + 0.26, 0.48, 0.48, 16, pal(shade(col, -0.1)), 38);
    faceQ(head, 'L', 0.08, 0.92, 0.24, 0.62, 'rgba(34,28,26,.8)');
    faceQ(head, 'R', 0.08, 0.92, 0.24, 0.62, 'rgba(28,24,22,.7)');
    const c = gp(tx + 0.5, ty + 0.5);
    const topY = c.y - 56;
    ctx.fillStyle = shade(col, -0.34);
    ctx.beginPath(); ctx.ellipse(c.x, topY + 3, 10, 5.5, 0, 0, 7); ctx.fill();
    ctx.save();
    ctx.translate(c.x, topY - 1);
    ctx.rotate(Math.sin(t * 0.5) * 0.8);
    ctx.fillStyle = '#3a4247';
    rrect(-5, -6, 12, 12, 3); ctx.fill();
    ctx.strokeStyle = '#2b3236'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(4, -1); ctx.lineTo(24, -1); ctx.stroke();
    ctx.fillStyle = '#22282b';
    ctx.fillRect(22, -3.5, 4, 5);
    ctx.restore();
    cone(c.x + 18, topY - 2, 26, 22, ac);
    ctx.fillStyle = `rgba(255,80,60,${0.35 + 0.65 * Math.abs(Math.sin(t * 4))})`;
    ctx.beginPath(); ctx.arc(c.x, topY - 12, 2.2, 0, 7); ctx.fill();
    void b.w; void b.h;
  }

/* ---------- 雷达站 ---------- */

  function radar(b) {
    const { tx, ty, w, h } = b, col = b.item.color, t = state.time;
    prism(tx + 0.06, ty + 0.06, w - 0.12, h - 0.12, 8, pal('#4a4557', 0.16, 0.5));
    const bunker = prism(tx + 0.24, ty + 0.24, w - 0.48, h - 0.48, 16, pal(col), 8);
    for (const s of [0.2, 0.5, 0.8]) {
      faceQ(bunker, 'L', s - 0.02, s + 0.02, 0.04, 0.96, 'rgba(201,168,240,.4)');
      faceQ(bunker, 'R', s - 0.02, s + 0.02, 0.04, 0.96, 'rgba(201,168,240,.26)');
    }
    faceQ(bunker, 'L', 0.02, 0.98, 0.9, 0.98, 'rgba(20,16,28,.5)');
    const c = gp(tx + w / 2, ty + h / 2);
    const deck = c.y - 24;
    cyl(c.x, deck, 13, 6.5, 9, col, shade(col, 0.3));
    // 支腿
    ctx.strokeStyle = '#9c93ab';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const x = c.x - 9 + i * 9;
      ctx.beginPath(); ctx.moveTo(x, deck + 3); ctx.lineTo(x + (i - 1) * 3, deck - 20); ctx.stroke();
    }
    // 大碟
    const dy = deck - 26;
    ctx.save();
    ctx.translate(c.x, dy);
    ctx.rotate(Math.sin(t * 0.8) * 0.5);
    ctx.fillStyle = '#b6a9cc';
    ctx.beginPath(); ctx.ellipse(0, 0, 18, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e6dcf6';
    ctx.beginPath(); ctx.ellipse(0, -3, 12, 4, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#8e879b';
    ctx.fillRect(-1.5, 4, 3, 10);
    ctx.restore();
    // 扫描扇
    const ang = t * 0.9;
    ctx.fillStyle = alpha('#C9A8F0', 0.18);
    ctx.beginPath();
    ctx.moveTo(c.x, dy);
    ctx.arc(c.x, dy, 46, ang - 0.35, ang + 0.35);
    ctx.closePath();
    ctx.fill();
    ring(c.x, c.y - 2, 26 + Math.sin(t * 1.6) * 4, '#C9A8F0', 0.3, 1.4);
    for (let i = 0; i < 3; i++) {
      const ph = t * 0.7 + i * 2.1;
      ctx.fillStyle = 'rgba(214,190,255,.85)';
      ctx.beginPath();
      ctx.arc(c.x + Math.cos(ph) * 15, dy - 12 - Math.sin(ph) * 5, 1.9, 0, 7);
      ctx.fill();
    }
  }

/* ---------- 农田 ---------- */

  function farm(b) {
    const { tx, ty, w, h } = b, t = state.time;
    const T = gp(tx, ty), R = gp(tx + w, ty), B = gp(tx + w, ty + h), L = gp(tx, ty + h);
    poly([T, R, B, L], '#4c5a2c', 'rgba(20,24,14,.6)');
    for (let i = 0; i < 6; i++) {
      const y = ty + 0.35 + i * (h - 0.7) / 6;
      const a = gp(tx + 0.25, y), z = gp(tx + w - 0.25, y);
      ctx.strokeStyle = i % 2 ? '#7d8f3f' : '#687a34';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(z.x, z.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(190,205,120,.35)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y - 1.5); ctx.lineTo(z.x, z.y - 1.5); ctx.stroke();
    }
    // 水车
    const c = gp(tx + w / 2, ty + h / 2);
    ctx.strokeStyle = '#8a7a4f';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x, c.y - 26); ctx.stroke();
    ctx.save();
    ctx.translate(c.x, c.y - 32);
    ctx.rotate(t * 0.9);
    ctx.strokeStyle = '#c9b784';
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -15); ctx.stroke();
      ctx.fillStyle = '#e0d3a4';
      ctx.beginPath(); ctx.moveTo(-4, -15); ctx.lineTo(0, -21); ctx.lineTo(4, -15); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // 谷仓
    const s = gp(tx + w - 0.6, ty + 0.6);
    cyl(s.x, s.y - 2, 8, 4, 26, '#b9a06a', '#d3bd8b');
    ctx.fillStyle = '#8a6f3c';
    ctx.beginPath(); ctx.ellipse(s.x, s.y - 28, 8, 4, 0, 0, 7); ctx.fill();
  }

  /* ---------- 矿石仓库 ---------- */

  function oreWarehouse(b) {
    const { tx, ty, w, h } = b, col = b.item.color, ac = accentOf(b.item), t = state.time;
    prism(tx + 0.06, ty + 0.06, w - 0.12, h - 0.12, 7, pal('#6d6552', 0.2, 0.5));
    const shed = prism(tx + 0.26, ty + 0.26, w - 0.52, h - 0.52, 26, pal(col, 0.2, 0.5), 7);
    faceQ(shed, 'L', 0.26, 0.74, 0.02, 0.6, '#3b3527');
    faceQ(shed, 'L', 0.26, 0.74, 0.6, 0.66, '#8a6f3c');
    dots(shed, 'R', 4, 0.82, '#8a6f3c', 1.2);
    const ap = hipRoof(tx + 0.12, ty + 0.12, w - 0.24, h - 0.24, 33, 13, shade(col, -0.26));
    // 矿石堆
    const p = gp(tx + 0.55, ty + h + 0.3);
    for (let i = 0; i < 6; i++) {
      const x = p.x - 16 + i * 6;
      ctx.fillStyle = i % 2 ? '#8f7a3f' : '#b39a55';
      ctx.beginPath();
      ctx.moveTo(x - 6, p.y + 2);
      ctx.lineTo(x - 2, p.y - 9 - (i % 3) * 3);
      ctx.lineTo(x + 4, p.y + 2);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = `rgba(255,205,110,${0.22 + 0.18 * Math.sin(t * 2)})`;
    ctx.beginPath(); ctx.ellipse(p.x - 1, p.y, 20, 8, 0, 0, 7); ctx.fill();
    // 吊臂
    ctx.strokeStyle = '#5c5443';
    ctx.lineWidth = 3;
    const mx = ap.x + 10;
    ctx.beginPath(); ctx.moveTo(mx, ap.y + 2); ctx.lineTo(mx, ap.y - 26); ctx.stroke();
    const swing = Math.sin(t * 0.8) * 0.5;
    ctx.save();
    ctx.translate(mx, ap.y - 26);
    ctx.rotate(swing);
    ctx.strokeStyle = '#6f6552';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(26, -4); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,220,210,.5)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(26, -4); ctx.lineTo(26, 12); ctx.stroke();
    ctx.fillStyle = '#b9a06a';
    ctx.beginPath(); ctx.arc(26, 14, 3, 0, 7); ctx.fill();
    ctx.restore();
    const f = gp(tx + 0.35, ty + 0.35);
    flag(f.x, f.y - 40, ac, t, 1);
  }

/* ---------- 双向桥接层 ---------- */

  function bridge(b) {
    const { tx, ty, w, h } = b, col = b.item.color, t = state.time;
    prism(tx + 0.06, ty + 0.06, w - 0.12, h - 0.12, 7, pal('#3f3552', 0.16, 0.5));
    const t1 = prism(tx + 0.28, ty + 0.28, 0.5, 0.5, 46, pal(col, 0.24, 0.5), 7);
    const t2 = prism(tx + w - 0.78, ty + h - 0.78, 0.5, 0.5, 46, pal(col, 0.24, 0.5), 7);
    for (const bb of [t1, t2]) {
      for (let i = 0; i < 3; i++) {
        faceQ(bb, 'L', 0.06, 0.94, 0.2 + i * 0.22, 0.28 + i * 0.22, alpha('#C9A8F0', 0.7));
        faceQ(bb, 'R', 0.06, 0.94, 0.2 + i * 0.22, 0.28 + i * 0.22, alpha('#C9A8F0', 0.55));
      }
      ctx.fillStyle = '#d8c8f2';
      ctx.beginPath(); ctx.ellipse(bb.cx, bb.cy, 5, 3, 0, 0, 7); ctx.fill();
    }
    const a = { x: t1.cx, y: t1.cy - 3 }, z = { x: t2.cx, y: t2.cy - 3 };
    const mid = { x: (a.x + z.x) / 2, y: Math.min(a.y, z.y) - 26 };
    ctx.strokeStyle = alpha('#C9A8F0', 0.4 + 0.25 * Math.sin(t * 3));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mid.x, mid.y, z.x, z.y);
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const k = ((t * 0.3 + i / 5) % 1);
      const px = lerp(lerp(a.x, mid.x, k), lerp(mid.x, z.x, k), k);
      const py = lerp(lerp(a.y, mid.y, k), lerp(mid.y, z.y, k), k);
      ctx.fillStyle = 'rgba(232,216,255,.9)';
      ctx.beginPath(); ctx.arc(px, py, 2, 0, 7); ctx.fill();
    }
    ring((a.x + z.x) / 2, (a.y + z.y) / 2 + 20, 20, '#C9A8F0', 0.25, 1.4);
    void w; void h;
  }

  /* ---------- 入口 ---------- */

  const DRAW = {
    hq, barracks, 'engineer-camp': engineerCamp, 'war-factory': warFactory,
    reactor, tower, radar, farm, 'ore-warehouse': oreWarehouse, bridge,
  };

  function draw(b) {
    const fn = DRAW[b.item.id];
    const col = b.item.color;
    const c = gp(b.tx + b.w / 2, b.ty + b.h / 2);

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath();
    ctx.ellipse(c.x + 7, c.y + 4, (b.w + b.h) * TW / 5.2, (b.w + b.h) * TH / 5.6, 0, 0, 7);
    ctx.fill();
    ctx.restore();

    // 国家级地基盘
    const padT = gp(b.tx - 0.35, b.ty - 0.35), padR = gp(b.tx + b.w + 0.35, b.ty - 0.35);
    const padB = gp(b.tx + b.w + 0.35, b.ty + b.h + 0.35), padL = gp(b.tx - 0.35, b.ty + b.h + 0.35);
    poly([padT, padR, padB, padL], 'rgba(10,13,15,.4)', alpha(col, 0.5));

    if (!fn) {
      prism(b.tx, b.ty, b.w, b.h, 34, pal(col));
    } else {
      fn(b);
    }

    // 选中
    if (state.selected && state.selected.item.id === b.item.id) {
      ctx.save();
      ctx.strokeStyle = '#ffb84d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + 6, (b.w + b.h) * TW / 4.3, (b.w + b.h) * TH / 4.6, 0, 0, 7);
      ctx.stroke();
      const rise = RISE[b.item.id] || 60;
      ctx.fillStyle = 'rgba(8,10,12,.84)';
      ctx.font = '11px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      const label = `${b.item.mapProp} · ${b.item.externalTool}`;
      const w2 = ctx.measureText(label).width + 12;
      rrect(c.x - w2 / 2, c.y - rise - 30, w2, 17, 3);
      ctx.fill();
      ctx.fillStyle = '#ffe2b0';
      ctx.fillText(label, c.x, c.y - rise - 18);
      ctx.restore();
    }
  }

  const RISE = {
    hq: 108, barracks: 66, 'engineer-camp': 66, 'war-factory': 96, reactor: 92,
    tower: 82, radar: 84, farm: 40, 'ore-warehouse': 84, bridge: 78,
  };

  window.BuildingArt = { draw };
})();
