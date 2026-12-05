/**
 * filters.js — 分析檢視用的顯示濾鏡（純函式）
 *
 * 只有三種、兩張照片永遠共用同一組設定：灰階、亮度、對比。
 * 這些濾鏡只改變「畫面顯示」，不影響可見頭皮比例的計算（計算一律使用原始像素）。
 * 刻意不提供：自動對比、直方圖均衡、兩張亮度配對——它們可能抹掉真實差異或製造假的差異。
 */

export const VIEW_DEFAULT = Object.freeze({ gray: false, brightness: 0, contrast: 0 });

export function isIdentityView(v) {
  return !v || (!v.gray && !v.brightness && !v.contrast);
}

/** 亮度 b（−100…100）與對比 c（−100…100）→ 256 格查表 */
export function buildLUT(brightness = 0, contrast = 0) {
  const lut = new Uint8ClampedArray(256);
  const b = (brightness / 100) * 255 * 0.5;
  const k = contrast >= 0 ? 1 + (contrast / 100) * 2 : 1 + contrast / 100; // 0…3 倍
  for (let i = 0; i < 256; i++) lut[i] = (i - 128) * k + 128 + b;
  return lut;
}

/** 直接修改 RGBA 陣列 */
export function applyView(rgba, view) {
  if (isIdentityView(view)) return rgba;
  const lut = buildLUT(view.brightness, view.contrast);
  for (let i = 0; i < rgba.length; i += 4) {
    if (view.gray) {
      const y = lut[(rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114 + 500) / 1000 | 0];
      rgba[i] = y;
      rgba[i + 1] = y;
      rgba[i + 2] = y;
    } else {
      rgba[i] = lut[rgba[i]];
      rgba[i + 1] = lut[rgba[i + 1]];
      rgba[i + 2] = lut[rgba[i + 2]];
    }
  }
  return rgba;
}

export function viewKey(v) {
  return isIdentityView(v) ? '' : `${v.gray ? 1 : 0}|${v.brightness}|${v.contrast}`;
}

/** 濾鏡的文字說明（輸出圖片時標示用） */
export function describeView(v) {
  if (isIdentityView(v)) return '';
  const parts = [];
  if (v.gray) parts.push('灰階');
  if (v.brightness) parts.push(`亮度 ${v.brightness > 0 ? '+' : ''}${v.brightness}`);
  if (v.contrast) parts.push(`對比 ${v.contrast > 0 ? '+' : ''}${v.contrast}`);
  return `顯示調整（兩張相同）：${parts.join('、')}`;
}
