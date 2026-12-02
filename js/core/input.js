/**
 * input.js — 滑鼠滾輪／觸控板事件的判斷（純函式，可單元測試）
 *
 * 瀏覽器把「滑鼠滾輪」與「觸控板兩指滑動」都當成 wheel 事件，需要自己分辨：
 *  - 觸控板兩指捏合：瀏覽器送出 ctrlKey = true 的 wheel 事件 → 縮放
 *  - 觸控板兩指滑動：數值小、常帶有水平分量；Chrome/Safari 中 wheelDeltaY 恰為 −3 × deltaY → 移動
 *  - 滑鼠滾輪：一格一格（Windows Chrome 每格 deltaY = 100，wheelDeltaY = ±120）→ 縮放
 * 使用者也可以在設定中固定為「滾輪縮放」或「滾輪移動」。
 */

export const WHEEL_MODES = ['auto', 'zoom', 'pan'];

/** 判斷 wheel 事件來自觸控板或滑鼠 */
export function classifyWheel(e) {
  if (e.deltaMode && e.deltaMode !== 0) return 'mouse'; // 以「行」為單位：滑鼠（Firefox）
  if (e.deltaX) return 'trackpad'; // 滑鼠滾輪通常沒有水平分量（Shift+滾輪除外，已在上層處理）
  if (typeof e.wheelDeltaY === 'number' && e.wheelDeltaY !== 0) {
    return e.wheelDeltaY === -3 * e.deltaY ? 'trackpad' : 'mouse';
  }
  // 沒有 wheelDeltaY 的瀏覽器：小數或很小的數值多半是觸控板
  return !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 16 ? 'trackpad' : 'mouse';
}

/**
 * 決定 wheel 事件要「縮放」或「移動」。
 * 規則：Ctrl（含觸控板捏合）、⌘、Alt/⌥ + 滾輪 一律縮放。
 */
export function wheelAction(e, mode = 'auto') {
  if (e.ctrlKey || e.metaKey || e.altKey) return 'zoom';
  if (mode === 'zoom') return e.shiftKey ? 'pan' : 'zoom'; // Shift+滾輪：左右移動
  if (mode === 'pan') return 'pan';
  if (e.shiftKey) return 'pan';
  return classifyWheel(e) === 'trackpad' ? 'pan' : 'zoom';
}

/** wheel 事件換算為 CSS 像素位移 */
export function wheelDelta(e) {
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  let dx = e.deltaX * k;
  let dy = e.deltaY * k;
  // Shift+滑鼠滾輪：部分瀏覽器仍放在 deltaY，轉為水平
  if (e.shiftKey && !dx) {
    dx = dy;
    dy = 0;
  }
  return { dx, dy };
}

/** 縮放倍率：觸控板捏合靈敏度較高，滑鼠滾輪每格約 ±12% */
export function wheelZoomFactor(e) {
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  const k = e.ctrlKey ? 0.01 : 0.0012;
  return Math.exp(-dy * k);
}
