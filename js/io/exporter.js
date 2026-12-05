/**
 * exporter.js — 輸出 JPEG / PNG
 *
 * 做法：建立一個新的、指定解析度的 Canvas，呼叫與預覽相同的 renderComposition()
 * 重新繪製一次 → 再轉成檔案。因為是重新繪製像素，
 * 輸出的檔案不含任何 EXIF（拍攝時間、GPS 位置、相機型號）資料，也不會修改原始照片。
 */
import { exportSize } from '../core/layout.js';
import { renderComposition } from '../render/renderer.js';

export const FORMATS = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG' },
  png: { mime: 'image/png', ext: 'png', label: 'PNG' },
};

/** 檔名只包含模式、比例與時間，不放任何病患資訊。 */
export function makeFilename(state, format, date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  return `APS_${state.mode}_${state.aspect.replace(':', 'x')}_${stamp}.${FORMATS[format].ext}`;
}

export function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    if (canvas.toBlob) {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('輸出失敗：瀏覽器無法產生圖片（可能是記憶體不足，請選擇較小的解析度）'))), mime, quality);
    } else {
      // 極舊瀏覽器備援
      const data = canvas.toDataURL(mime, quality);
      const bin = atob(data.split(',')[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      resolve(new Blob([arr], { type: mime }));
    }
  });
}

/** 以指定尺寸繪製版面，回傳 Canvas（測試也會使用）。 */
export function renderToCanvas(state, getImage, logo, width, height, extra = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  renderComposition(ctx, width, height, state, getImage, { ...extra, preview: false, logo });
  return canvas;
}

export async function exportComposition({ state, getImage, logo, format = 'jpeg', longEdge = 1920, quality = 0.92, extra = {} }) {
  const { width, height } = exportSize(state.aspect, longEdge);
  const canvas = renderToCanvas(state, getImage, logo, width, height, extra);
  const f = FORMATS[format] || FORMATS.jpeg;
  const blob = await canvasToBlob(canvas, f.mime, f.mime === 'image/jpeg' ? quality : undefined);
  // 釋放大型 Canvas 記憶體（iOS Safari 對 Canvas 總記憶體有限制）
  canvas.width = 1;
  canvas.height = 1;
  return { blob, width, height, mime: f.mime, filename: makeFilename(state, format) };
}

export function canShareFile(blob, filename) {
  try {
    if (!navigator.canShare || !navigator.share) return false;
    const file = new File([blob], filename, { type: blob.type });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** 系統分享面板（iPad / iPhone 可選「儲存影像」存入照片 App） */
export async function shareFile(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  try {
    await navigator.share({ files: [file], title: '術前術後比較' });
    return 'shared';
  } catch (err) {
    if (err && err.name === 'AbortError') return 'cancelled';
    throw err;
  }
}

/** 一般下載（Mac / 電腦瀏覽器；iPad Safari 會存到「檔案」App 的下載項目） */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
