/**
 * imageLoader.js — 在瀏覽器內讀取照片（不上傳）
 *
 * 流程：File → 讀出 EXIF 方向 → 解碼成 <img> → 繪製到 Canvas（轉正、必要時縮小）
 * 回傳的 Canvas 是「標準化」後的影像：方向正確、無 EXIF、長邊不超過 maxEdge。
 * 原始檔案完全不會被修改。
 */
import { getJpegOrientation, insertExifOrientation, orientationTransform } from '../core/exif.js';
import { decodeHeif, isHeif } from './heicDecoder.js';

export const SUPPORTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
// 包含 HEIC：iPhone 用 AirDrop 傳到電腦的照片通常是 HEIC
export const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

/**
 * iPad / iPhone 的 Canvas 有記憶體上限（約 1600 萬像素），
 * 4800 萬像素的 iPhone 原圖直接繪製可能失敗，因此匯入時把長邊限制在 4096。
 * 4096 仍高於最大輸出 2560，不影響輸出品質。
 */
export const DEFAULT_MAX_EDGE = 4096;

export class ImageLoadError extends Error {}

function typeLabel(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  return file.type || (ext ? `.${ext}` : '未知格式');
}

export function isSupportedFile(file) {
  if (SUPPORTED_TYPES.includes(file.type)) return true;
  return /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || '');
}

function decodeImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode failed'));
    img.src = url;
  });
}

let autoOrientPromise = null;
/**
 * 偵測瀏覽器是否會自動依 EXIF 轉正：
 * 產生一張 2×1 的 JPEG，插入 Orientation=6（應轉 90°），
 * 若瀏覽器解碼後變成 1×2，代表會自動轉正。
 */
export function browserAutoOrients() {
  if (!autoOrientPromise) {
    autoOrientPromise = (async () => {
      try {
        const c = document.createElement('canvas');
        c.width = 2;
        c.height = 1;
        c.getContext('2d').fillRect(0, 0, 2, 1);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        const bytes = insertExifOrientation(new Uint8Array(await blob.arrayBuffer()), 6);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        try {
          const img = await decodeImage(url);
          return img.naturalWidth === 1 && img.naturalHeight === 2;
        } finally {
          URL.revokeObjectURL(url);
        }
      } catch {
        return true; // 無法判斷時假設現代瀏覽器行為
      }
    })();
  }
  return autoOrientPromise;
}

/**
 * 讀取照片檔案。
 * @returns {Promise<{canvas:HTMLCanvasElement,width:number,height:number,name:string,
 *   orientation:number,originalWidth:number,originalHeight:number,downscaled:boolean}>}
 */
export async function loadImageFile(file, { maxEdge = DEFAULT_MAX_EDGE } = {}) {
  if (!file) throw new ImageLoadError('沒有選擇檔案');
  const buffer = await file.arrayBuffer();
  const isJpeg = new Uint8Array(buffer, 0, 2)[0] === 0xff && new Uint8Array(buffer, 0, 2)[1] === 0xd8;
  const orientation = isJpeg ? getJpegOrientation(buffer) : 1;

  const heif = isHeif(buffer);
  const url = URL.createObjectURL(file);
  let img;
  try {
    img = await decodeImage(url); // Safari 可直接解碼 HEIC
  } catch {
    img = null;
  } finally {
    URL.revokeObjectURL(url);
  }
  if (!img && heif) {
    try {
      img = await decodeHeif(buffer); // Chrome：以內建的 WebAssembly 解碼器在本機解碼
    } catch (err) {
      console.error(err);
      throw new ImageLoadError(`無法解碼 HEIC 照片「${file.name}」。請在 iPhone 改用 JPEG 格式匯出後再試。`);
    }
  }
  if (!img) {
    throw new ImageLoadError(
      `無法讀取「${file.name}」（${typeLabel(file)}）。請使用 JPEG、PNG、WebP 或 HEIC 格式。`,
    );
  }

  const auto = await browserAutoOrients();
  const needManual = orientation > 1 && !auto;
  const rawW = img.naturalWidth || img.width;
  const rawH = img.naturalHeight || img.height;
  const o = needManual ? orientationTransform(orientation, rawW, rawH) : { width: rawW, height: rawH };

  const scale = Math.min(1, maxEdge / Math.max(o.width, o.height));
  const width = Math.max(1, Math.round(o.width * scale));
  const height = Math.max(1, Math.round(o.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);
  if (needManual) ctx.transform(...o.matrix);
  ctx.drawImage(img, 0, 0, rawW, rawH);

  return {
    canvas,
    width,
    height,
    name: file.name,
    orientation,
    originalWidth: o.width,
    originalHeight: o.height,
    downscaled: scale < 1,
    supportedType: isSupportedFile(file),
    source: file, // 原始檔案（儲存專案時使用，不重新壓縮）
  };
}
