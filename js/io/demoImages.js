/**
 * demoImages.js — 用程式繪製的示範圖片（線條示意臉部，不涉及任何真實患者）
 *
 * 刻意讓兩張示範圖：
 *  - 長寬比例不同（術前直式 1200×1500，術後橫式 1600×1200）
 *  - 臉部大小、位置、角度都不同（模擬拍攝距離與頭部傾斜不一致）
 * 方便練習縮放、移動、旋轉對齊。
 */

function drawBackground(ctx, w, h, tone) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, tone[0]);
  g.addColorStop(1, tone[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 淡淡的背景方格（類似攝影棚刻度背板）
  ctx.strokeStyle = 'rgba(0,0,0,0.05)';
  ctx.lineWidth = 1;
  const step = Math.round(Math.min(w, h) / 20);
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }
}

/** 以臉部座標繪製（臉高約 1000 單位，原點為兩眼中點） */
function drawFace(ctx, { cx, cy, s, rot, bag }) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 頸部
  ctx.fillStyle = '#e9cdb8';
  ctx.fillRect(-120, 380, 240, 420);
  // 臉型
  ctx.fillStyle = '#f2d9c6';
  ctx.strokeStyle = '#8a6a58';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, -470);
  ctx.bezierCurveTo(260, -470, 330, -250, 320, -40);
  ctx.bezierCurveTo(310, 200, 220, 420, 0, 480);
  ctx.bezierCurveTo(-220, 420, -310, 200, -320, -40);
  ctx.bezierCurveTo(-330, -250, -260, -470, 0, -470);
  ctx.fill();
  ctx.stroke();
  // 髮際線
  ctx.fillStyle = '#4a3a33';
  ctx.beginPath();
  ctx.moveTo(-330, -60);
  ctx.bezierCurveTo(-360, -420, -180, -560, 0, -560);
  ctx.bezierCurveTo(180, -560, 360, -420, 330, -60);
  ctx.bezierCurveTo(300, -260, 160, -330, 0, -330);
  ctx.bezierCurveTo(-160, -330, -300, -260, -330, -60);
  ctx.fill();

  for (const side of [-1, 1]) {
    const ex = side * 135;
    // 眉毛
    ctx.strokeStyle = '#5a463c';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(ex - side * 85, -95);
    ctx.quadraticCurveTo(ex, -145, ex + side * 90, -110);
    ctx.stroke();
    // 眼袋（術前明顯、術後減少）：以陰影弧線表示
    if (bag > 0) {
      ctx.fillStyle = `rgba(150,105,90,${0.18 + 0.22 * bag})`;
      ctx.beginPath();
      ctx.moveTo(ex - 75, 18);
      ctx.quadraticCurveTo(ex, 18 + 70 * bag + 20, ex + 75, 18);
      ctx.quadraticCurveTo(ex, 18 + 25, ex - 75, 18);
      ctx.fill();
      ctx.strokeStyle = `rgba(120,80,70,${0.35 + 0.4 * bag})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(ex - 70, 22);
      ctx.quadraticCurveTo(ex, 22 + 75 * bag + 18, ex + 70, 22);
      ctx.stroke();
    }
    // 眼睛
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#3d2f29';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ex - 70, 0);
    ctx.quadraticCurveTo(ex, -48, ex + 70, 0);
    ctx.quadraticCurveTo(ex, 32, ex - 70, 0);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3b2a22';
    ctx.beginPath();
    ctx.arc(ex, -4, 20, 0, Math.PI * 2);
    ctx.fill();
    // 雙眼皮摺線
    ctx.strokeStyle = 'rgba(90,60,50,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ex - 60, -18);
    ctx.quadraticCurveTo(ex, -62, ex + 64, -16);
    ctx.stroke();
  }
  // 鼻子
  ctx.strokeStyle = '#8a6a58';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-15, 20);
  ctx.quadraticCurveTo(-30, 150, -45, 190);
  ctx.quadraticCurveTo(0, 215, 45, 190);
  ctx.stroke();
  // 嘴唇
  ctx.fillStyle = '#c97f78';
  ctx.beginPath();
  ctx.moveTo(-90, 300);
  ctx.quadraticCurveTo(-30, 270, 0, 285);
  ctx.quadraticCurveTo(30, 270, 90, 300);
  ctx.quadraticCurveTo(0, 345, -90, 300);
  ctx.fill();
  // 解剖標記點（內外眼角、鼻尖、下巴）— 方便練習對齊參考線
  ctx.fillStyle = '#0a84ff';
  for (const [x, y] of [[-205, 0], [-65, 0], [65, 0], [205, 0], [0, 200], [0, 480]]) {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWatermark(ctx, w, h, title) {
  const fs = Math.round(Math.min(w, h) * 0.032);
  ctx.font = `600 ${fs}px -apple-system, "PingFang TC", "Noto Sans TC", sans-serif`;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${title}｜示範圖像・非真實患者`, fs, h - fs * 0.8);
  // 灰階參考色塊
  const sw = fs * 1.4;
  ['#111', '#555', '#999', '#ddd', '#fff'].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(w - fs - sw * (5 - i), fs, sw, sw);
  });
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.strokeRect(w - fs - sw * 5, fs, sw * 5, sw);
}

export function createDemoImage(kind) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (kind === 'before') {
    c.width = 1200;
    c.height = 1500;
    drawBackground(ctx, c.width, c.height, ['#dfe3e8', '#c9cfd6']);
    drawFace(ctx, { cx: 600, cy: 640, s: 1.0, rot: 0, bag: 1 });
    drawWatermark(ctx, c.width, c.height, 'DEMO 術前');
  } else {
    c.width = 1600;
    c.height = 1200;
    drawBackground(ctx, c.width, c.height, ['#e3e6ea', '#ccd2d8']);
    drawFace(ctx, { cx: 880, cy: 520, s: 0.82, rot: 4, bag: 0.25 });
    drawWatermark(ctx, c.width, c.height, 'DEMO 術後');
  }
  return {
    canvas: c,
    width: c.width,
    height: c.height,
    name: kind === 'before' ? 'demo-before.png' : 'demo-after.png',
    orientation: 1,
    originalWidth: c.width,
    originalHeight: c.height,
    downscaled: false,
    supportedType: true,
  };
}

/* ---------- 頭頂示範圖（程式繪製，非真實患者） ----------
 * 膚色頭皮上畫出數千根由髮旋向外的深色髮絲；「術前」髮旋附近較稀疏，「術後」較密。
 * 兩張的比例、角度、位置都不同，並有兩個藍色固定標記（模擬痣），用來練習「兩點對齊」。 */
function drawScalp(ctx, { cx, cy, s, rot, crownDensity, seed, strands }) {
  let r = seed;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.scale(s, s);
  // 頭皮
  ctx.fillStyle = '#ecc9ae';
  ctx.beginPath();
  ctx.ellipse(0, 0, 430, 500, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // 髮絲：位置隨機；離髮旋越近，被保留的機率越低（稀疏）
  ctx.lineCap = 'round';
  for (let i = 0; i < strands; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = Math.sqrt(rnd()) * 520;
    const keep = crownDensity + (1 - crownDensity) * Math.min(1, rad / 330);
    const k1 = rnd();
    const len = 55 + rnd() * 45;
    const tone = 24 + Math.floor(rnd() * 22);
    if (k1 > keep) continue;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad * 1.1;
    const dir = ang + 0.9; // 螺旋狀髮流
    ctx.strokeStyle = `rgb(${tone},${tone - 4},${tone - 8})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(dir) * len * 0.5 + 6, y + Math.sin(dir) * len * 0.5, x + Math.cos(dir + 0.25) * len, y + Math.sin(dir + 0.25) * len);
    ctx.stroke();
  }
  ctx.restore();
  // 固定標記（兩點對齊用）
  for (const [x, y] of HAIR_DEMO_MARKS) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0a84ff';
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 兩個固定標記在「頭部座標」中的位置，以及兩張示範圖的頭部擺放（測試用的正確答案） */
export const HAIR_DEMO_MARKS = [[-250, -300], [270, 240]];
export const HAIR_DEMO_POSE = {
  before: { width: 1200, height: 1400, cx: 600, cy: 690, s: 1, rot: 0 },
  after: { width: 1600, height: 1200, cx: 860, cy: 590, s: 0.84, rot: 11 },
};

export function createHairDemoImage(kind) {
  const p = HAIR_DEMO_POSE[kind];
  const c = document.createElement('canvas');
  c.width = p.width;
  c.height = p.height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b9c0c8';
  ctx.fillRect(0, 0, c.width, c.height);
  drawScalp(ctx, {
    ...p,
    crownDensity: kind === 'before' ? 0.22 : 0.6,
    seed: kind === 'before' ? 20261 : 77003,
    strands: 5200,
  });
  drawWatermark(ctx, c.width, c.height, kind === 'before' ? 'DEMO 頭頂 療程前' : 'DEMO 頭頂 療程後');
  return {
    canvas: c,
    width: c.width,
    height: c.height,
    name: kind === 'before' ? 'demo-scalp-before.png' : 'demo-scalp-after.png',
    orientation: 1,
    originalWidth: c.width,
    originalHeight: c.height,
    downscaled: false,
    supportedType: true,
  };
}
