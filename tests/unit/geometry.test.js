import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMatrix, baseScale, createPhotoTransform, cropRect, invertMatrix, mapPointBetweenCells,
  normalizeAngle, normalizeCrop, panBy, photoMatrix, zoomAt, MAX_ZOOM, MIN_ZOOM,
} from '../../js/core/geometry.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('baseScale 保持長寬比例：contain 取較小比例，cover 取較大比例', () => {
  // 直式照片 3000x4000 放入 1000x1000 格子
  assert.equal(baseScale(3000, 4000, 1000, 1000, 'contain'), 0.25);
  assert.equal(baseScale(3000, 4000, 1000, 1000, 'cover'), 1000 / 3000);
  // 橫式照片
  assert.equal(baseScale(4000, 3000, 1000, 1000, 'contain'), 0.25);
});

test('photoMatrix：預設設定時照片中心位於格子中心，且 x/y 縮放相同（不變形）', () => {
  const cell = { x: 100, y: 50, w: 400, h: 600 };
  const img = { width: 800, height: 600 };
  const m = photoMatrix(cell, img, createPhotoTransform());
  const c = applyMatrix(m, 0, 0);
  near(c.x, 300); near(c.y, 350);
  near(m.a, m.d); near(m.b, 0); near(m.c, 0);
  // 右上角落在格子邊緣（contain）
  const corner = applyMatrix(m, 400, -300);
  near(corner.x, 500);
});

test('旋轉 90° 時影像 x 軸對應畫布 y 軸', () => {
  const cell = { x: 0, y: 0, w: 100, h: 100 };
  const img = { width: 100, height: 100 };
  const m = photoMatrix(cell, img, { ...createPhotoTransform(), rotation: 90 });
  const p = applyMatrix(m, 10, 0);
  near(p.x, 50); near(p.y, 60);
});

test('invertMatrix 為反矩陣', () => {
  const m = photoMatrix({ x: 5, y: 7, w: 300, h: 200 }, { width: 640, height: 480 },
    { ...createPhotoTransform(), zoom: 1.7, rotation: 12.3, panX: 40, panY: -15 });
  const inv = invertMatrix(m);
  const p = applyMatrix(m, 123, -45);
  const q = applyMatrix(inv, p.x, p.y);
  near(q.x, 123); near(q.y, -45);
});

test('zoomAt：縮放中心下方的影像點不移動', () => {
  const cell = { x: 0, y: 0, w: 500, h: 400 };
  const img = { width: 1000, height: 800 };
  const t0 = { ...createPhotoTransform(), zoom: 1.3, panX: 30, panY: -20, rotation: 7 };
  const px = 120, py = 310;
  const before = applyMatrix(invertMatrix(photoMatrix(cell, img, t0)), px, py);
  const t1 = zoomAt(t0, 1.8, px, py, cell, img);
  const after = applyMatrix(invertMatrix(photoMatrix(cell, img, t1)), px, py);
  near(before.x, after.x, 1e-6); near(before.y, after.y, 1e-6);
  near(t1.zoom, 1.3 * 1.8);
});

test('zoomAt 限制在 MIN_ZOOM–MAX_ZOOM', () => {
  const cell = { x: 0, y: 0, w: 100, h: 100 };
  const img = { width: 100, height: 100 };
  assert.equal(zoomAt(createPhotoTransform(), 1000, 50, 50, cell, img).zoom, MAX_ZOOM);
  assert.equal(zoomAt(createPhotoTransform(), 0.0001, 50, 50, cell, img).zoom, MIN_ZOOM);
});

test('panBy 以畫布像素移動，換算為與輸出尺寸無關的 pan 單位', () => {
  const img = { width: 2000, height: 2000 };
  const small = { x: 0, y: 0, w: 500, h: 500 }; // base 0.25
  const t = panBy(createPhotoTransform(), 50, -25, small, img);
  assert.equal(t.panX, 200); assert.equal(t.panY, -100);
  // 同一組 pan 在 4 倍大的輸出畫布上，位移也是 4 倍 → 構圖一致
  const big = { x: 0, y: 0, w: 2000, h: 2000 };
  const m = photoMatrix(big, img, t);
  near(m.e - 1000, 200); near(m.f - 1000, -100);
});

test('mapPointBetweenCells 對應相同相對位置', () => {
  const p = mapPointBetweenCells(150, 100, { x: 100, y: 0, w: 100, h: 200 }, { x: 300, y: 0, w: 200, h: 400 });
  assert.deepEqual(p, { x: 400, y: 200 });
});

test('normalizeCrop 限制範圍並避免裁切過度', () => {
  const c = normalizeCrop({ l: 0.6, r: 0.6, t: -1, b: 0.2 });
  near(c.l + c.r, 0.95); assert.equal(c.t, 0); assert.equal(c.b, 0.2);
});

test('cropRect 以影像中心為原點計算', () => {
  const r = cropRect({ width: 1000, height: 500 }, { l: 0.1, t: 0.2, r: 0.3, b: 0 });
  [r.sx, r.sy, r.sw, r.sh, r.dx, r.dy].forEach((v, i) => near(v, [100, 100, 600, 400, -400, -150][i]));
});

test('normalizeAngle', () => {
  assert.equal(normalizeAngle(190), -170);
  assert.equal(normalizeAngle(-0.123456), -0.12);
  assert.equal(normalizeAngle(360), 0);
});
