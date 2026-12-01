import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getJpegOrientation, insertExifOrientation, orientationTransform } from '../../js/core/exif.js';

// 最小 JPEG 結構：SOI + (假) SOS + EOI，足以測試標頭解析
const fakeJpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);

test('沒有 EXIF 時回傳 1', () => {
  assert.equal(getJpegOrientation(fakeJpeg().buffer), 1);
});

test('非 JPEG（例如 PNG）回傳 1', () => {
  assert.equal(getJpegOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer), 1);
});

test('插入並讀回 1–8 所有方向', () => {
  for (let o = 1; o <= 8; o++) {
    const bytes = insertExifOrientation(fakeJpeg(), o);
    assert.equal(getJpegOrientation(bytes.buffer), o);
  }
});

test('損壞的檔案不會拋出錯誤', () => {
  const bytes = insertExifOrientation(fakeJpeg(), 6).slice(0, 20);
  assert.doesNotThrow(() => getJpegOrientation(bytes.buffer));
});

test('方向 5–8 會交換寬高', () => {
  assert.deepEqual(
    [orientationTransform(6, 400, 300).width, orientationTransform(6, 400, 300).height], [300, 400]);
  assert.deepEqual(
    [orientationTransform(3, 400, 300).width, orientationTransform(3, 400, 300).height], [400, 300]);
});

test('方向 6（順時針 90°）矩陣：原圖左上角 → 轉正後右上角', () => {
  const { matrix: [a, b, c, d, e, f] } = orientationTransform(6, 400, 300);
  const map = (x, y) => [a * x + c * y + e, b * x + d * y + f];
  assert.deepEqual(map(0, 0), [300, 0]);
  assert.deepEqual(map(400, 300), [0, 400]);
});
