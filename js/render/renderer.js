/**
 * renderer.js — 把整個比較版面畫到任何 Canvas 上
 *
 * ★ 預覽與輸出使用「同一個函式」，只是畫布大小不同。
 *   所有位置、字體、線條都以畫布尺寸的比例計算，
 *   因此輸出結果與預覽畫面的裁切、縮放、旋轉及排列一致。
 */
import { applyMatrix, cropRect, multiplyMatrix, photoMatrix } from '../core/geometry.js';
import { computeLayout, sliderX } from '../core/layout.js';

export const FONT_STACK = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", "Helvetica Neue", sans-serif';
export const GUIDE_COLOR = '#00b8ff';
export const ACCENT = '#0a84ff';

/** 依背景亮度決定文字用黑或白。 */
export function contrastText(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#111';
  const n = parseInt(m[1], 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 150 ? '#1d1d1f' : '#f5f5f7';
}

function drawPhoto(ctx, cell, img, t, fit, clip = cell, alpha = 1) {
  const m = photoMatrix(cell, img, t, fit);
  const r = cropRect(img, t.crop);
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // img.canvas 可能是縮小版的預覽影像：來源座標依比例 k 換算，幾何位置不變
  const k = img.canvas.width / img.width;
  ctx.drawImage(img.canvas, r.sx * k, r.sy * k, r.sw * k, r.sh * k, r.dx, r.dy, r.sw, r.sh);
  ctx.restore();
}

function drawPlaceholder(ctx, cell, text, sub, hair, dark) {
  ctx.save();
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)';
  ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
  ctx.setLineDash([6 * hair, 5 * hair]);
  ctx.lineWidth = 1.5 * hair;
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.25)';
  const i = 6 * hair;
  ctx.strokeRect(cell.x + i, cell.y + i, cell.w - 2 * i, cell.h - 2 * i);
  ctx.setLineDash([]);
  const fs = Math.max(11 * hair, Math.min(cell.w, cell.h) * 0.055);
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.55)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${fs}px ${FONT_STACK}`;
  ctx.fillText(text, cell.x + cell.w / 2, cell.y + cell.h / 2 - fs * 0.6);
  ctx.font = `400 ${fs * 0.7}px ${FONT_STACK}`;
  ctx.fillText(sub, cell.x + cell.w / 2, cell.y + cell.h / 2 + fs * 0.7);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 照片上的 Before/After 標籤（含日期），align = 'left' | 'right' */
function drawLabel(ctx, label, sub, x, y, align, unit) {
  if (!label && !sub) return;
  const fs = unit * 0.042;
  const fs2 = unit * 0.026;
  const padX = fs * 0.55;
  const padY = fs * 0.32;
  ctx.save();
  ctx.font = `600 ${fs}px ${FONT_STACK}`;
  const w1 = label ? ctx.measureText(label).width : 0;
  ctx.font = `400 ${fs2}px ${FONT_STACK}`;
  const w2 = sub ? ctx.measureText(sub).width : 0;
  const w = Math.max(w1, w2) + padX * 2;
  const h = padY * 2 + (label ? fs * 1.1 : 0) + (sub ? fs2 * 1.25 : 0);
  const bx = align === 'right' ? x - w : x;
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  roundRect(ctx, bx, y, w, h, fs * 0.35);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  let ty = y + padY;
  if (label) {
    ctx.font = `600 ${fs}px ${FONT_STACK}`;
    ctx.fillText(label, bx + padX, ty + fs * 0.05);
    ty += fs * 1.1;
  }
  if (sub) {
    ctx.font = `400 ${fs2}px ${FONT_STACK}`;
    ctx.globalAlpha = 0.9;
    ctx.fillText(sub, bx + padX, ty + fs2 * 0.1);
  }
  ctx.restore();
}

function drawLabels(ctx, state, L) {
  const t = state.text;
  if (!t.show) return;
  const pad = L.unit * 0.022;
  const { before, after } = L.cells;
  const items = [
    { label: t.beforeLabel, sub: t.beforeDate, cell: before, align: 'left' },
    { label: t.afterLabel, sub: t.afterDate, cell: after, align: L.shared ? 'right' : 'left' },
  ];
  for (const it of items) {
    const x = it.align === 'right' ? it.cell.x + it.cell.w - pad : it.cell.x + pad;
    drawLabel(ctx, (it.label || '').trim(), (it.sub || '').trim(), x, it.cell.y + pad, it.align, L.unit);
  }
}

function drawCaption(ctx, state, L) {
  if (!L.caption) return;
  const t = state.text;
  const text = [t.procedure, t.followUp].map((s) => (s || '').trim()).filter(Boolean).join('　·　');
  const fs = L.unit * 0.04;
  ctx.save();
  ctx.fillStyle = contrastText(state.style.bg);
  ctx.font = `600 ${fs}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cy = L.caption.y + (L.caption.h - L.gap) / 2 + L.gap * 0.25;
  ctx.fillText(text, L.caption.x + L.caption.w / 2, cy, L.caption.w * 0.92);
  ctx.restore();
}

function drawLogo(ctx, state, logo, W, H, L) {
  if (!logo) return;
  const maxW = state.logo.size * L.unit;
  const maxH = L.unit * 0.22;
  const s = Math.min(maxW / logo.width, maxH / logo.height);
  const w = logo.width * s;
  const h = logo.height * s;
  const m = L.gap + L.unit * 0.025;
  const pos = state.logo.position;
  const x = pos.includes('l') ? m : W - m - w;
  let y = pos.includes('t') ? m : H - m - h;
  if (!pos.includes('t') && L.caption) y = L.caption.y + (L.caption.h - L.gap - h) / 2;
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(logo.canvas, x, y, w, h);
  ctx.restore();
}

function strokeGuide(ctx, x1, y1, x2, y2, hair, color, dashed) {
  ctx.save();
  ctx.lineWidth = 3 * hair;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.lineWidth = 1.2 * hair;
  ctx.strokeStyle = color;
  if (dashed) ctx.setLineDash([8 * hair, 5 * hair]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawGuides(ctx, state, L, W, H, hair, activeGuideId) {
  const g = state.guides;
  const cells = L.shared ? [L.cells.before] : [L.cells.before, L.cells.after];
  for (const c of cells) {
    if (g.grid) {
      for (const f of [1 / 3, 2 / 3]) {
        strokeGuide(ctx, c.x + c.w * f, c.y, c.x + c.w * f, c.y + c.h, hair, 'rgba(255,255,255,0.85)');
        strokeGuide(ctx, c.x, c.y + c.h * f, c.x + c.w, c.y + c.h * f, hair, 'rgba(255,255,255,0.85)');
      }
    }
    if (g.center) {
      strokeGuide(ctx, c.x + c.w / 2, c.y, c.x + c.w / 2, c.y + c.h, hair, '#ffd60a', true);
      strokeGuide(ctx, c.x, c.y + c.h / 2, c.x + c.w, c.y + c.h / 2, hair, '#ffd60a', true);
    }
  }
  for (const line of g.lines) {
    const h = line.id === activeGuideId ? hair * 1.8 : hair;
    if (line.type === 'h') strokeGuide(ctx, 0, line.pos * H, W, line.pos * H, h, GUIDE_COLOR);
    else strokeGuide(ctx, line.pos * W, 0, line.pos * W, H, h, GUIDE_COLOR);
  }
}

function drawDivider(ctx, L, x, hair) {
  const c = L.cells.before;
  ctx.save();
  ctx.lineWidth = 4 * hair;
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.moveTo(x, c.y);
  ctx.lineTo(x, c.y + c.h);
  ctx.stroke();
  ctx.lineWidth = 2 * hair;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  const r = Math.max(14 * hair * 0.6, L.unit * 0.032);
  const cy = c.y + c.h / 2;
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = r * 0.4;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#3a3a3c';
  const a = r * 0.32;
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + d * r * 0.2, cy - a);
    ctx.lineTo(x + d * (r * 0.2 + a), cy);
    ctx.lineTo(x + d * r * 0.2, cy + a);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export const ROI_COLOR = '#ffd60a';
export const SCALP_TINT = [255, 0, 170]; // 被判定為「可見頭皮」的標色（洋紅）
const POINT_COLORS = { before: '#ff9f0a', after: '#30d158' };

/** 比較區域在某個格子中的像素矩形 */
export function roiRect(cell, roi) {
  return { x: cell.x + roi.x * cell.w, y: cell.y + roi.y * cell.h, w: roi.w * cell.w, h: roi.h * cell.h };
}

function shapePath(ctx, x, y, w, h, shape) {
  ctx.beginPath();
  if (shape === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else ctx.rect(x, y, w, h);
}

/**
 * 頭髮覆蓋分析的繪製：
 *  - 尚未鎖定：畫出可調整的比較區域（只在預覽）
 *  - 已鎖定：畫出頭皮標色圖層與區域外框。圖層以「影像座標」定位，照片移動或切換模式時仍貼在照片上。
 *    輸出圖片時，只有使用者開啟「輸出包含標色」才會畫。
 */
function drawHair(ctx, state, L, getImage, hd, hair, preview) {
  const keys = L.shared ? [state.active] : ['before', 'after'];
  const ses = hd.session;
  if (ses && state.hair.showMask && (preview || state.hair.exportMask)) {
    for (const key of keys) {
      const img = getImage(state.photos[key].imageId);
      if (!img || !ses.overlay[key]) continue;
      const c = L.cells[key];
      const M = multiplyMatrix(photoMatrix(c, img, state.photos[key], state.fit), ses.affine[key]);
      const unit = Math.sqrt(Math.abs(M.a * M.d - M.b * M.c)) || 1; // 1 個分析像素在畫布上的大小
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.clip();
      ctx.transform(M.a, M.b, M.c, M.d, M.e, M.f);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(ses.overlay[key], 0, 0);
      shapePath(ctx, 0, 0, ses.w, ses.h, ses.shape);
      ctx.lineWidth = (2 * hair) / unit;
      ctx.strokeStyle = ROI_COLOR;
      ctx.stroke();
      ctx.restore();
      if (ses.labels && ses.labels[key]) {
        const top = applyMatrix(M, ses.w / 2, 0);
        const fs = Math.max(11 * hair, L.unit * 0.026);
        ctx.save();
        ctx.font = `600 ${fs}px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const y = Math.max(c.y + fs * 1.4, top.y - fs * 0.4);
        const w = ctx.measureText(ses.labels[key]).width + fs;
        ctx.fillStyle = 'rgba(0,0,0,0.62)';
        roundRect(ctx, top.x - w / 2, y - fs * 1.25, w, fs * 1.5, fs * 0.3);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(ses.labels[key], top.x, y);
        ctx.restore();
      }
    }
  } else if (!ses && preview && hd.showRoi) {
    for (const key of keys) {
      const r = roiRect(L.cells[key], state.hair.roi);
      ctx.save();
      shapePath(ctx, r.x, r.y, r.w, r.h, state.hair.roi.shape);
      ctx.lineWidth = 3 * hair;
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.stroke();
      ctx.lineWidth = 1.5 * hair;
      ctx.setLineDash([6 * hair, 4 * hair]);
      ctx.strokeStyle = ROI_COLOR;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ROI_COLOR;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = hair;
      const hs = 5 * hair;
      for (const [hx, hy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
        ctx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2);
        ctx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2);
      }
      ctx.restore();
    }
  }
  // 兩點對齊的標記（只在預覽）
  if (preview && hd.points) {
    for (const key of ['before', 'after']) {
      const img = getImage(state.photos[key].imageId);
      const pts = hd.points[key];
      if (!img || !pts || !pts.length || (L.shared && key !== state.active)) continue;
      const m = photoMatrix(L.cells[key], img, state.photos[key], state.fit);
      pts.forEach((p, i) => {
        const s = applyMatrix(m, p.x - img.width / 2, p.y - img.height / 2);
        const r = 9 * hair;
        ctx.save();
        ctx.fillStyle = POINT_COLORS[key];
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2 * hair;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#000';
        ctx.font = `700 ${r * 1.3}px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), s.x, s.y + r * 0.08);
        ctx.restore();
      });
    }
  }
}

/** 輸出圖片上的說明文字（例如套用了顯示濾鏡、標色為待驗證指標），讓看圖的人知道影像經過處理 */
function drawNote(ctx, text, W, H, L) {
  const fs = L.unit * 0.02;
  ctx.save();
  ctx.font = `400 ${fs}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  const w = Math.min(W * 0.96, ctx.measureText(text).width + fs);
  const x = L.gap + fs * 0.4;
  const y = (L.caption ? L.caption.y : H - L.gap) - fs * 0.4;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(ctx, x, y - fs * 1.5, w, fs * 1.5, fs * 0.3);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x + fs * 0.5, y - fs * 0.22, W * 0.96 - fs);
  ctx.restore();
}

/** AI 偵測點（只在預覽顯示，不會輸出）：瞳孔、瞳孔連線、鼻尖 */
const MARKER_COLORS = { before: '#ff9f0a', after: '#30d158' };
function drawMarkers(ctx, state, L, getImage, markers, hair) {
  for (const key of ['before', 'after']) {
    const f = markers[key];
    const img = getImage(state.photos[key].imageId);
    // 疊合模式中完全看不見的那張照片，不畫它的偵測點
    const hidden = state.mode === 'overlay' && ((key === 'after' && state.overlay.opacity === 0) || (key === 'before' && state.overlay.opacity === 1));
    if (!f || !img || hidden) continue;
    const m = photoMatrix(L.cells[key], img, state.photos[key], state.fit);
    const map = (p) => ({ x: m.a * (p.x - img.width / 2) + m.c * (p.y - img.height / 2) + m.e, y: m.b * (p.x - img.width / 2) + m.d * (p.y - img.height / 2) + m.f });
    const a = map(f.pupilL);
    const b = map(f.pupilR);
    const n = map(f.nose);
    const c = L.cells[key];
    ctx.save();
    ctx.beginPath();
    ctx.rect(c.x, c.y, c.w, c.h);
    ctx.clip();
    ctx.strokeStyle = MARKER_COLORS[key];
    ctx.fillStyle = MARKER_COLORS[key];
    ctx.lineWidth = 1.5 * hair;
    ctx.setLineDash([5 * hair, 3 * hair]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.lineTo(n.x, n.y);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of [a, b]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5 * hair, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(n.x, n.y, 3.5 * hair, 0, Math.PI * 2);
    ctx.fill();
    // 這次對齊實際使用的特徵點
    for (const p of f.dots || []) {
      const q = map(p);
      ctx.beginPath();
      ctx.arc(q.x, q.y, 2.4 * hair, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 0.8 * hair;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * 繪製整個版面。
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} W 畫布寬（像素）
 * @param {number} H 畫布高（像素）
 * @param {object} state App 狀態
 * @param {(id:string)=>({canvas,width,height}|null)} getImage 依 ID 取得影像
 * @param {object} opts { preview, hair, darkUI, activeGuideId }
 */
export function renderComposition(ctx, W, H, state, getImage, opts = {}) {
  const preview = !!opts.preview;
  const L = computeLayout(W, H, state);
  const hair = opts.hair || Math.max(1, L.unit / 700);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = state.style.bg;
  ctx.fillRect(0, 0, W, H);

  const imgB = getImage(state.photos.before.imageId);
  const imgA = getImage(state.photos.after.imageId);
  const { before: cB, after: cA } = L.cells;
  const fit = state.fit;

  if (!L.shared) {
    if (imgB) drawPhoto(ctx, cB, imgB, state.photos.before, fit);
    else if (preview) drawPlaceholder(ctx, cB, '＋ 術前照片', '點擊或拖曳照片到此', hair, opts.darkUI);
    if (imgA) drawPhoto(ctx, cA, imgA, state.photos.after, fit);
    else if (preview) drawPlaceholder(ctx, cA, '＋ 術後照片', '點擊或拖曳照片到此', hair, opts.darkUI);
  } else if (!imgB && !imgA) {
    if (preview) drawPlaceholder(ctx, cB, '尚未匯入照片', '請先在「照片」面板匯入術前與術後照片', hair, opts.darkUI);
  } else if (state.mode === 'slider') {
    const x = sliderX(L, state.slider.pos);
    if (imgB) drawPhoto(ctx, cB, imgB, state.photos.before, fit, { x: cB.x, y: cB.y, w: x - cB.x, h: cB.h });
    if (imgA) drawPhoto(ctx, cA, imgA, state.photos.after, fit, { x, y: cA.y, w: cA.x + cA.w - x, h: cA.h });
    drawDivider(ctx, L, x, hair);
  } else {
    // overlay：術前在下，術後半透明疊在上方
    if (imgB) drawPhoto(ctx, cB, imgB, state.photos.before, fit);
    if (imgA) drawPhoto(ctx, cA, imgA, state.photos.after, fit, cA, state.overlay.opacity);
  }

  drawLabels(ctx, state, L);
  drawCaption(ctx, state, L);
  drawLogo(ctx, state, opts.logo || null, W, H, L);

  if (preview || state.guides.export) drawGuides(ctx, state, L, W, H, hair, opts.activeGuideId);
  if (preview && opts.markers) drawMarkers(ctx, state, L, getImage, opts.markers, hair);
  if (opts.hairDraw) drawHair(ctx, state, L, getImage, opts.hairDraw, hair, preview);
  if (!preview && opts.note) drawNote(ctx, opts.note, W, H, L);

  // 預覽時，用細框標示目前調整中的照片
  if (preview && !L.shared && opts.showActive) {
    const c = L.cells[state.active];
    ctx.lineWidth = 2 * hair;
    ctx.strokeStyle = ACCENT;
    ctx.strokeRect(c.x + hair, c.y + hair, c.w - 2 * hair, c.h - 2 * hair);
  }
  ctx.restore();
  return L;
}
