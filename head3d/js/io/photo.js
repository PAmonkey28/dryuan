/** photo.js — 在瀏覽器內讀取照片。照片只存在記憶體中，不會上傳，也不會儲存。 */
export const MAX_EDGE = 2048;

export function newCanvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
}

export async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // 瀏覽器會依 EXIF 自動轉正
    const s = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = newCanvas(img.naturalWidth * s, img.naturalHeight * s);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    const heic = /hei[cf]/i.test(`${file.type} ${file.name}`);
    throw new Error(heic
      ? '這個瀏覽器無法讀取 HEIC 照片，請先轉成 JPEG 再放入（Safari 可直接讀取）。'
      : `無法讀取「${file.name}」，請使用 JPEG、PNG 或 WebP 照片。`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function rotate90(source) {
  const c = newCanvas(source.height, source.width);
  const g = c.getContext('2d');
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(source, 0, 0);
  return c;
}

export function mirror(source) {
  const c = newCanvas(source.width, source.height);
  const g = c.getContext('2d');
  g.translate(c.width, 0);
  g.scale(-1, 1);
  g.drawImage(source, 0, 0);
  return c;
}

/** 縮小版像素資料，供色調平衡取樣 */
export function thumbnail(source, edge = 320) {
  const s = Math.min(1, edge / Math.max(source.width, source.height));
  const c = newCanvas(source.width * s, source.height * s);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}
