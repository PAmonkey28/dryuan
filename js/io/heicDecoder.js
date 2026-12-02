/**
 * heicDecoder.js — 在瀏覽器內解碼 iPhone 的 HEIC / HEIF 照片
 *
 * Safari 能直接讀 HEIC，但 Chrome（含診所 Windows 電腦）不行。
 * 這裡在需要時才載入 libheif（WebAssembly 版，程式已內嵌於檔案，不連網），
 * 把 HEIC 解碼成 Canvas。照片資料完全不離開這台電腦。
 */

const LIB_URL = new URL('../vendor/libheif/libheif-bundle.js', import.meta.url).href;
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];

/** 依檔案內容判斷是否為 HEIC/HEIF（ISO BMFF 的 ftyp 品牌），不依賴副檔名 */
export function isHeif(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 16) return false;
  const str = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (str(4) !== 'ftyp') return false;
  const size = Math.min(b.length, (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]);
  const brands = [str(8)];
  for (let o = 16; o + 4 <= size; o += 4) brands.push(str(o));
  if (brands.includes('avif') || brands.includes('avis')) return false; // AVIF 由瀏覽器原生解碼
  return brands.some((x) => HEIF_BRANDS.includes(x));
}

let modulePromise = null;
function loadLibheif() {
  if (!modulePromise) {
    modulePromise = new Promise((resolve, reject) => {
      const ready = () => {
        try {
          // 全域 libheif 是工廠函式；單檔版本中可能已預先載入
          const factory = window.libheif;
          resolve(typeof factory === 'function' ? factory() : factory);
        } catch (err) {
          reject(err);
        }
      };
      if (window.libheif) return ready();
      const s = document.createElement('script');
      s.src = LIB_URL;
      s.onload = ready;
      s.onerror = () => reject(new Error('無法載入 HEIC 解碼器'));
      document.head.appendChild(s);
    }).catch((err) => {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}

/** 解碼 HEIC，回傳 Canvas（libheif 會依檔案內的旋轉資訊轉正） */
export async function decodeHeif(buffer) {
  const lib = await loadLibheif();
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(new Uint8Array(buffer));
  if (!images || !images.length) throw new Error('HEIC 檔案中沒有影像');
  const image = images[0];
  const width = image.get_width();
  const height = image.get_height();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  await new Promise((resolve, reject) => {
    image.display(imageData, (out) => (out ? resolve(out) : reject(new Error('HEIC 解碼失敗'))));
  });
  ctx.putImageData(imageData, 0, 0);
  images.forEach((img) => img.free && img.free());
  return canvas;
}
