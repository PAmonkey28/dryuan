import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze, C_HAIR, C_NONE, C_SCALP, countScalp, describeChange, histogram, luminanceFromRGBA, otsu, paintStroke,
  pts, qualityMetrics, rleDecode, rleEncode, shapeMask, suggestSharedThreshold,
} from '../../js/core/hairAnalysis.js';
import { applyView, buildLUT, describeView, isIdentityView, viewKey } from '../../js/core/filters.js';
import { computeTwoPointAlign, screenPoints } from '../../js/core/autoAlign.js';
import { computeLayout } from '../../js/core/layout.js';
import { createInitialState } from '../../js/core/state.js';

/** 產生模擬頭頂區域：頭皮亮度 scalp、頭髮亮度 hair、頭皮比例 ratio（以固定圖樣排列，含少量雜訊） */
function synth(w, h, ratio, { scalp = 190, hair = 40, noise = 6, seed = 7 } = {}) {
  const lum = new Uint8Array(w * h);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < lum.length; i++) {
    const base = rnd() < ratio ? scalp : hair;
    lum[i] = Math.max(0, Math.min(255, Math.round(base + (rnd() - 0.5) * 2 * noise)));
  }
  return lum;
}
const W = 120, H = 100;
const full = shapeMask(W, H, 'rect');

test('亮度換算與直方圖', () => {
  const l = luminanceFromRGBA(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]));
  assert.deepEqual([...l], [255, 0, 76]);
  assert.equal(histogram(l)[76], 1);
});

test('橢圓遮罩面積約為矩形的 π/4', () => {
  const m = shapeMask(200, 100, 'ellipse');
  const area = m.reduce((a, v) => a + v, 0) / (200 * 100);
  assert.ok(Math.abs(area - Math.PI / 4) < 0.01, String(area));
  assert.equal(m[0], 0);
  assert.equal(m[50 * 200 + 100], 1);
});

test('Otsu：雙峰分布的門檻落在兩峰之間，可分離度高；單峰分布可分離度低', () => {
  const lum = synth(W, H, 0.3);
  const o = otsu(histogram(lum, full));
  assert.ok(o.threshold > 60 && o.threshold < 170, String(o.threshold));
  assert.ok(o.separability > 0.9, String(o.separability));
  const flat = synth(W, H, 0.5, { scalp: 128, hair: 120, noise: 20 });
  assert.ok(otsu(histogram(flat, full)).separability < 0.78, String(otsu(histogram(flat, full)).separability));
});

test('可見頭皮比例 = 頭皮像素 ÷ 有效像素；排除區域不計入分母', () => {
  const lum = synth(W, H, 0.32);
  const r = countScalp(lum, full, null, 115);
  assert.ok(Math.abs(r.ratio - 0.32) < 0.02, String(r.ratio));
  assert.equal(r.valid, W * H);
  const valid = full.slice();
  valid.fill(0, 0, W * 50); // 排除上半部
  assert.equal(countScalp(lum, valid, null, 115).valid, W * 50);
});

test('人工修正優先於門檻，並統計修正比例', () => {
  const lum = new Uint8Array(W * H).fill(200); // 全部會被判為頭皮
  const corr = new Uint8Array(W * H);
  corr.fill(C_HAIR, 0, W * 25); // 上方 1/4 改標為頭髮
  corr.fill(C_SCALP, W * 25, W * 50); // 與自動判定相同 → 不算「修正」
  const r = countScalp(lum, full, corr, 115);
  assert.equal(r.ratio, 0.75);
  assert.equal(r.correctedRatio, 0.25);
});

test('共用門檻：兩張合併直方圖計算，不分別最佳化', () => {
  const b = synth(W, H, 0.4);
  const a = synth(W, H, 0.2, { seed: 99 });
  const t = suggestSharedThreshold(b, a, full).threshold;
  const r = analyze({ lumB: b, lumA: a, w: W, h: H, valid: full, threshold: t });
  assert.ok(Math.abs(r.before.ratio - 0.4) < 0.02 && Math.abs(r.after.ratio - 0.2) < 0.02);
  assert.ok(Math.abs(r.change - -0.2) < 0.03);
  assert.equal(r.quantifiable, true, r.blocking.join());
  assert.match(describeChange(r), /療程前 4\d\.\d% → 療程後 (19|20|21)\.\d%（下降 (19|20|21)\.\d 個百分點）/);
  assert.ok(!/密度|髮量/.test(describeChange(r)));
});

test('覆蓋真的改變（區域整體變暗）不會被誤判為曝光問題', () => {
  const b = synth(W, H, 0.6);
  const a = synth(W, H, 0.15, { seed: 5 });
  const r = analyze({ lumB: b, lumA: a, w: W, h: H, valid: full, threshold: 115 });
  assert.ok(Math.abs(r.quality.before.mean - r.quality.after.mean) > 50, '區域平均亮度差很大');
  assert.equal(r.quantifiable, true, r.blocking.join());
});

test('曝光不同（頭皮與頭髮本身都變亮）→ 不宜計算變化比例', () => {
  const b = synth(W, H, 0.3);
  const a = synth(W, H, 0.3, { scalp: 225, hair: 75, seed: 3 });
  const r = analyze({ lumB: b, lumA: a, w: W, h: H, valid: full, threshold: 115 });
  assert.equal(r.quantifiable, false);
  assert.ok(r.blocking.some((m) => /曝光或光線可能不同/.test(m)), r.blocking.join());
});

test('反光過曝、對比不足、門檻過於敏感、區域太小 → 各自提出阻擋訊息', () => {
  const glare = synth(W, H, 0.3);
  glare.fill(255, 0, W * 10);
  assert.ok(analyze({ lumB: glare, lumA: synth(W, H, 0.3, { seed: 2 }), w: W, h: H, valid: full, threshold: 115 }).blocking.some((m) => /過曝/.test(m)));

  const lowB = synth(W, H, 0.5, { scalp: 135, hair: 115, noise: 25 });
  const lowA = synth(W, H, 0.5, { scalp: 135, hair: 115, noise: 25, seed: 11 });
  const low = analyze({ lumB: lowB, lumA: lowA, w: W, h: H, valid: full, threshold: 125 });
  assert.ok([...low.blocking, ...low.warnings].some((m) => /對比(不足|偏低)/.test(m)), JSON.stringify(low.quality));
  assert.equal(low.quantifiable, false, '對比不足時門檻也會過於敏感，不宜量化');

  // 術後照片有大量亮度接近門檻的像素 → 門檻稍動結果就大變
  const edge = synth(W, H, 0.3, { seed: 4 });
  for (let i = 0; i < edge.length; i += 3) edge[i] = 112 + (i % 9);
  const sens = analyze({ lumB: synth(W, H, 0.3), lumA: edge, w: W, h: H, valid: full, threshold: 115 });
  assert.ok(sens.blocking.some((m) => /過於敏感/.test(m)), sens.blocking.join());
  assert.ok(sens.changeMax - sens.changeMin > 0.04);

  const tiny = shapeMask(W, H, 'rect').fill(0);
  tiny.fill(1, 0, 500);
  assert.ok(analyze({ lumB: synth(W, H, 0.3), lumA: synth(W, H, 0.3), w: W, h: H, valid: tiny, threshold: 115 }).blocking.some((m) => /太小/.test(m)));
});

test('清晰度指標：模糊影像的數值較低', () => {
  const sharp = synth(W, H, 0.5);
  const blur = new Uint8Array(sharp.length);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += sharp[(y + dy) * W + x + dx];
    blur[y * W + x] = s / 9;
  }
  assert.ok(qualityMetrics(sharp, W, H, full).sharpness > qualityMetrics(blur, W, H, full).sharpness * 3);
});

test('百分點格式', () => {
  assert.equal(pts(-0.08), '−8.0 個百分點');
  assert.equal(pts(0.031), '+3.1 個百分點');
});

test('修正圖層壓縮：編碼再解碼相同；損壞資料不會超出範圍', () => {
  const layer = new Uint8Array(1000);
  layer.fill(C_SCALP, 100, 300);
  layer.fill(C_HAIR, 700, 705);
  const rle = rleEncode(layer);
  assert.ok(rle.length <= 10);
  assert.deepEqual(rleDecode(rle, 1000), layer);
  assert.equal(rleDecode([1, 1e9, 2, -5, 3], 50).length, 50);
});

test('筆刷：只畫在遮罩內，線段連續，回傳是否變更', () => {
  const layer = new Uint8Array(W * H);
  const mask = shapeMask(W, H, 'rect');
  mask.fill(0, 0, W * 50);
  assert.equal(paintStroke(layer, W, H, 10, 60, 100, 60, 4, C_SCALP, mask), true);
  assert.equal(layer[60 * W + 55], C_SCALP, '線段中間有畫到');
  assert.equal(paintStroke(layer, W, H, 10, 40, 100, 40, 4, C_SCALP, mask), false, '遮罩外不畫');
  assert.equal(paintStroke(layer, W, H, 10, 60, 100, 60, 4, C_SCALP, mask), false, '重複相同筆畫無變更');
  paintStroke(layer, W, H, 55, 60, 55, 60, 3, C_NONE, mask);
  assert.equal(layer[60 * W + 55], C_NONE, '橡皮擦');
});

test('顯示濾鏡：查表、灰階、對比；預設為不變', () => {
  assert.equal(isIdentityView({ gray: false, brightness: 0, contrast: 0 }), true);
  assert.equal(viewKey({ gray: false, brightness: 0, contrast: 0 }), '');
  const lut = buildLUT(0, 50);
  assert.equal(lut[128], 128);
  assert.ok(lut[200] > 200 && lut[60] < 60);
  const px = new Uint8ClampedArray([200, 100, 50, 255]);
  applyView(px, { gray: true, brightness: 0, contrast: 0 });
  assert.equal(px[0], px[1]);
  assert.equal(px[1], px[2]);
  assert.equal(px[3], 255);
  assert.match(describeView({ gray: true, brightness: 0, contrast: 30 }), /兩張相同.*灰階.*對比 \+30/);
});

test('兩點對齊：術後的兩個標記落在與術前相同的相對位置，術前不動', () => {
  const state = createInitialState();
  const layout = computeLayout(1000, 1250, state);
  const images = { before: { width: 1200, height: 1500 }, after: { width: 1600, height: 1200 } };
  const before = [{ x: 500, y: 600 }, { x: 760, y: 820 }];
  // 術後：同樣兩個標記經過旋轉 12°、縮小 0.8、位移
  const r = (12 * Math.PI) / 180;
  const f = (p) => ({ x: 700 + 0.8 * (Math.cos(r) * (p.x - 500) - Math.sin(r) * (p.y - 600)), y: 500 + 0.8 * (Math.sin(r) * (p.x - 500) + Math.cos(r) * (p.y - 600)) });
  const after = before.map(f);
  const res = computeTwoPointAlign({ state, layout, images, points: { before, after } });
  const asFace = (pts2) => ({ pupilL: pts2[0], pupilR: pts2[1], nose: pts2[0] });
  const sB = screenPoints(asFace(before), images.before, layout.cells.before, state.photos.before, state.fit);
  const sA = screenPoints(asFace(after), images.after, layout.cells.after, res.after, state.fit);
  const { before: cB, after: cA } = layout.cells;
  for (const k of ['pupilL', 'pupilR']) {
    assert.ok(Math.abs((sA[k].x - cA.x) / cA.w - (sB[k].x - cB.x) / cB.w) < 1e-9);
    assert.ok(Math.abs((sA[k].y - cA.y) / cA.h - (sB[k].y - cB.y) / cB.h) < 1e-9);
  }
  assert.ok(Math.abs(res.report.rotationAfter - -12) < 0.01);
  assert.throws(() => computeTwoPointAlign({ state, layout, images, points: { before: [before[0], { x: 501, y: 600 }], after } }), /距離太近/);
});
