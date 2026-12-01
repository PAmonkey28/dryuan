/**
 * exif.js — 讀取 JPEG 的 EXIF Orientation（方向）標記
 *
 * 手機拍照時，感光元件的像素永遠以同一方向儲存，
 * 再用 EXIF 的 Orientation（1–8）告訴看圖軟體「要怎麼轉才是正的」。
 * 現代瀏覽器大多會自動套用，但舊版 Safari 不會，因此 App 會：
 *   1. 自己讀出 Orientation；
 *   2. 偵測瀏覽器是否已自動轉正；
 *   3. 若沒有，才用 orientationTransform() 手動轉正。
 * 輸出時是重新繪製 Canvas，所以不會帶任何 EXIF（含 GPS 位置）資料。
 */

/** 從 JPEG ArrayBuffer 讀出 Orientation，找不到則回傳 1（正常方向）。 */
export function getJpegOrientation(buffer) {
  const view = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return 1; // 不是 JPEG
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    if ((marker & 0xff00) !== 0xff00) return 1;
    const size = view.getUint16(offset + 2);
    if (marker === 0xffe1 && offset + 10 <= view.byteLength) {
      // APP1：檢查是否為 "Exif\0\0"
      if (view.getUint32(offset + 4) === 0x45786966 && view.getUint16(offset + 8) === 0) {
        return readTiffOrientation(view, offset + 10);
      }
    }
    if (marker === 0xffda) break; // 影像資料開始，後面不會再有 EXIF
    offset += 2 + size;
  }
  return 1;
}

function readTiffOrientation(view, tiff) {
  if (tiff + 8 > view.byteLength) return 1;
  const little = view.getUint16(tiff) === 0x4949; // "II" = little endian
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > view.byteLength) return 1;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > view.byteLength) return 1;
    if (view.getUint16(entry, little) === 0x0112) {
      const v = view.getUint16(entry + 8, little);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

/**
 * 在 JPEG 檔頭插入只含 Orientation 的 EXIF 區段。
 * 用途：產生測試圖片、偵測瀏覽器是否自動套用方向。
 */
export function insertExifOrientation(jpegBytes, orientation) {
  const src = jpegBytes instanceof Uint8Array ? jpegBytes : new Uint8Array(jpegBytes);
  // TIFF 標頭(8) + IFD 數量(2) + 1 筆(12) + 下一個 IFD 位址(4) = 26
  const tiff = new Uint8Array(26);
  const tv = new DataView(tiff.buffer);
  tv.setUint16(0, 0x4949); // II
  tv.setUint16(2, 42, true);
  tv.setUint32(4, 8, true);
  tv.setUint16(8, 1, true);
  tv.setUint16(10, 0x0112, true);
  tv.setUint16(12, 3, true); // SHORT
  tv.setUint32(14, 1, true);
  tv.setUint16(18, orientation, true);
  tv.setUint32(22, 0, true);
  const payloadLen = 6 + tiff.length; // "Exif\0\0" + TIFF
  const app1 = new Uint8Array(4 + payloadLen);
  const av = new DataView(app1.buffer);
  av.setUint16(0, 0xffe1);
  av.setUint16(2, payloadLen + 2);
  app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
  app1.set(tiff, 10);
  const out = new Uint8Array(src.length + app1.length);
  out.set(src.subarray(0, 2), 0);
  out.set(app1, 2);
  out.set(src.subarray(2), 2 + app1.length);
  return out;
}

/**
 * 依 Orientation 計算轉正後的尺寸與 Canvas 變換矩陣 [a,b,c,d,e,f]。
 * w,h 為原始（未轉正）像素尺寸。
 */
export function orientationTransform(o, w, h) {
  const swap = o >= 5;
  const width = swap ? h : w;
  const height = swap ? w : h;
  const m = {
    1: [1, 0, 0, 1, 0, 0],
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0],
    7: [0, -1, -1, 0, h, w],
    8: [0, -1, 1, 0, 0, w],
  }[o] || [1, 0, 0, 1, 0, 0];
  return { width, height, matrix: m };
}
