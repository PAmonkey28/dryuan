/**
 * geometry.js — 影像座標與變換的純數學模組（不依賴 DOM，可在 Node 測試）
 *
 * 座標系統說明：
 *  - 「影像座標」：以照片中心為原點 (0,0)，單位為照片像素，x 向右、y 向下。
 *  - 「畫布座標」：Canvas 的實際像素，原點在左上角。
 *  - 每張照片放在一個「格子 (cell)」內。照片先等比例縮放到格子大小（baseScale），
 *    再乘上使用者的縮放 zoom、旋轉 rotation，最後平移 pan。
 *
 *  畫布點 = 格子中心 + pan × baseScale + R(θ) · (baseScale × zoom × 影像點)
 *
 *  pan 以「zoom = 1 時的照片像素」為單位，而不是畫布像素。
 *  好處：預覽（小畫布）與輸出（大畫布）baseScale 不同，但 pan 數值相同，
 *  所以畫面構圖完全一致；切換比較模式（格子尺寸改變）時構圖也能保留。
 */

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 20;
export const MAX_CROP_TOTAL = 0.95; // 左右（或上下）裁切合計上限，避免裁到沒有影像

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function createPhotoTransform() {
  return { zoom: 1, panX: 0, panY: 0, rotation: 0, crop: { l: 0, t: 0, r: 0, b: 0 } };
}

/**
 * 等比例縮放：contain = 完整顯示照片；cover = 填滿格子（可能被裁掉邊緣）。
 * 只計算單一比例，所以永遠不會拉伸或扭曲影像。
 */
export function baseScale(imgW, imgH, cellW, cellH, fit = 'contain') {
  if (!imgW || !imgH || !cellW || !cellH) return 1;
  const sx = cellW / imgW;
  const sy = cellH / imgH;
  return fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
}

/** 計算 2D 仿射矩陣 [a b c d e f]（與 Canvas ctx.transform 參數順序相同）。 */
export function photoMatrix(cell, img, t, fit = 'contain') {
  const base = baseScale(img.width, img.height, cell.w, cell.h, fit);
  const s = base * t.zoom;
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    a: s * cos,
    b: s * sin,
    c: -s * sin,
    d: s * cos,
    e: cell.x + cell.w / 2 + t.panX * base,
    f: cell.y + cell.h / 2 + t.panY * base,
  };
}

export function applyMatrix(m, x, y) {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

/** 矩陣合成：先套用 n，再套用 m（結果 = m ∘ n） */
export function multiplyMatrix(m, n) {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

export function invertMatrix(m) {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-12) throw new Error('矩陣不可逆');
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

/** 平移：dx, dy 為畫布像素，轉換成 pan 單位（除以 baseScale）。 */
export function panBy(t, dx, dy, cell, img, fit = 'contain') {
  const base = baseScale(img.width, img.height, cell.w, cell.h, fit);
  return { ...t, panX: t.panX + dx / base, panY: t.panY + dy / base };
}

/**
 * 以畫布上某一點為中心縮放（例如雙指中點或滑鼠位置），
 * 讓該點下方的影像內容在縮放前後保持不動。
 *
 * 推導：令 T = 照片中心相對格子中心的位移（畫布像素），P = 縮放中心相對格子中心。
 * 影像上任一點在畫布上的位置 = T + k·v（k 為縮放比例）。要讓 P 不動：
 *   T' = P − (P − T) × (zoom' / zoom)
 */
export function zoomAt(t, factor, px, py, cell, img, fit = 'contain') {
  const base = baseScale(img.width, img.height, cell.w, cell.h, fit);
  const newZoom = clamp(t.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const k = newZoom / t.zoom;
  const Px = px - (cell.x + cell.w / 2);
  const Py = py - (cell.y + cell.h / 2);
  const Tx = t.panX * base;
  const Ty = t.panY * base;
  const nTx = Px - (Px - Tx) * k;
  const nTy = Py - (Py - Ty) * k;
  return { ...t, zoom: newZoom, panX: nTx / base, panY: nTy / base };
}

/** 將畫布上的點，換算為另一個格子中相同相對位置的點（同步模式用）。 */
export function mapPointBetweenCells(px, py, fromCell, toCell) {
  const u = (px - fromCell.x) / fromCell.w;
  const v = (py - fromCell.y) / fromCell.h;
  return { x: toCell.x + u * toCell.w, y: toCell.y + v * toCell.h };
}

/** 裁切值正規化：每邊 0–0.9，且左右、上下合計不可超過 MAX_CROP_TOTAL。 */
export function normalizeCrop(crop) {
  const c = {
    l: clamp(+crop.l || 0, 0, 0.9),
    t: clamp(+crop.t || 0, 0, 0.9),
    r: clamp(+crop.r || 0, 0, 0.9),
    b: clamp(+crop.b || 0, 0, 0.9),
  };
  if (c.l + c.r > MAX_CROP_TOTAL) {
    const s = MAX_CROP_TOTAL / (c.l + c.r);
    c.l *= s;
    c.r *= s;
  }
  if (c.t + c.b > MAX_CROP_TOTAL) {
    const s = MAX_CROP_TOTAL / (c.t + c.b);
    c.t *= s;
    c.b *= s;
  }
  return c;
}

/**
 * 裁切範圍（影像座標）。裁切只「遮住」照片邊緣，不改變照片的縮放與位置，
 * 這樣裁切時已完成的對齊不會跑掉。
 */
export function cropRect(img, crop) {
  const c = normalizeCrop(crop);
  const sx = c.l * img.width;
  const sy = c.t * img.height;
  const sw = img.width * (1 - c.l - c.r);
  const sh = img.height * (1 - c.t - c.b);
  return { sx, sy, sw, sh, dx: sx - img.width / 2, dy: sy - img.height / 2 };
}

/** 判斷點是否在矩形內。 */
export function pointInRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/** 兩點距離與中點（雙指縮放用）。 */
export function distance(p1, p2) {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}
export function midpoint(p1, p2) {
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

/** 角度正規化到 (-180, 180]，並四捨五入到 0.01°。 */
export function normalizeAngle(deg) {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return Math.round(a * 100) / 100;
}
