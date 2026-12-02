import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAutoAlign, measureFace, screenPoints } from '../../js/core/autoAlign.js';
import { computeLayout } from '../../js/core/layout.js';
import { createInitialState, setPath } from '../../js/core/state.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg ?? ''} ${a} ≈ ${b}`);

/** 以相似變換產生一張「同一張臉」在另一張照片中的特徵點 */
function transformFace(face, { angle, scale, dx, dy, cx, cy }) {
  const r = (angle * Math.PI) / 180;
  const f = (p) => ({
    x: cx + scale * (Math.cos(r) * (p.x - cx) - Math.sin(r) * (p.y - cy)) + dx,
    y: cy + scale * (Math.sin(r) * (p.x - cx) + Math.cos(r) * (p.y - cy)) + dy,
  });
  return { pupilL: f(face.pupilL), pupilR: f(face.pupilR), nose: f(face.nose) };
}

// 術前：直式 1000×1300，頭部微傾 3°
const base = { pupilL: { x: 380, y: 560 }, pupilR: { x: 620, y: 560 }, nose: { x: 500, y: 720 } };
const faceB = transformFace(base, { angle: 3, scale: 1, dx: 0, dy: 0, cx: 500, cy: 640 });
// 術後：橫式 1600×1000，臉較小（0.7）、傾斜 −6°、位置偏右上
const faceA = transformFace(base, { angle: -6, scale: 0.7, dx: 420, dy: -180, cx: 500, cy: 640 });
const images = { before: { width: 1000, height: 1300 }, after: { width: 1600, height: 1000 } };

function run(mode, level = true) {
  const state = setPath(createInitialState(), 'mode', mode);
  const layout = computeLayout(1000, 1250, state);
  const r = computeAutoAlign({ state, layout, images, faces: { before: faceB, after: faceA }, level });
  return { state, layout, r };
}

test('measureFace：角度、瞳孔距離、正面鼻尖偏移為 0', () => {
  const m = measureFace(base);
  assert.equal(m.angle, 0);
  assert.equal(m.ipd, 240);
  assert.equal(m.noseOffset, 0);
  near(measureFace(faceB).angle, 3, 1e-9);
});

test('疊合模式：對齊後兩張照片的瞳孔與鼻尖在畫面上完全重合', () => {
  const { state, layout, r } = run('overlay');
  const sB = screenPoints(faceB, images.before, layout.cells.before, r.before, state.fit);
  const sA = screenPoints(faceA, images.after, layout.cells.after, r.after, state.fit);
  for (const k of ['pupilL', 'pupilR', 'nose']) {
    near(sA[k].x, sB[k].x, 1e-6, `${k}.x`);
    near(sA[k].y, sB[k].y, 1e-6, `${k}.y`);
  }
  assert.equal(r.report.warnings.length, 0, '同一張臉的相似變換不應產生警告');
});

test('水平校正：術前瞳孔連線在畫面上水平，且瞳孔中點位置不變', () => {
  const { state, layout, r } = run('overlay');
  const sB = screenPoints(faceB, images.before, layout.cells.before, r.before, state.fit);
  near(sB.pupilL.y, sB.pupilR.y, 1e-6, '水平');
  near(r.before.rotation, -3, 0.01);
  const before0 = screenPoints(faceB, images.before, layout.cells.before, state.photos.before, state.fit);
  near((sB.pupilL.x + sB.pupilR.x) / 2, (before0.pupilL.x + before0.pupilR.x) / 2, 1e-6);
  near((sB.pupilL.y + sB.pupilR.y) / 2, (before0.pupilL.y + before0.pupilR.y) / 2, 1e-6);
});

test('術後的旋轉與縮放還原了模擬的拍攝差異', () => {
  const { r } = run('overlay');
  near(r.report.rotationAfter, 6, 0.01, '術前已校正為水平，傾斜 −6° 的術後需轉 +6°');
  near(r.report.ipdRatio, r.report.eyeNoseRatio, 1e-9);
});

test('關閉水平校正：術前不旋轉，術後角度與術前一致', () => {
  const { state, layout, r } = run('overlay', false);
  assert.equal(r.before.rotation, 0);
  const sB = screenPoints(faceB, images.before, layout.cells.before, r.before, state.fit);
  const sA = screenPoints(faceA, images.after, layout.cells.after, r.after, state.fit);
  near(sA.pupilR.x, sB.pupilR.x, 1e-6);
  near(sA.pupilR.y, sB.pupilR.y, 1e-6);
});

test('左右並排：術後瞳孔位於各自格子中相同的相對位置', () => {
  const { state, layout, r } = run('side');
  const { before: cB, after: cA } = layout.cells;
  const sB = screenPoints(faceB, images.before, cB, r.before, state.fit);
  const sA = screenPoints(faceA, images.after, cA, r.after, state.fit);
  for (const k of ['pupilL', 'pupilR', 'nose']) {
    near((sA[k].x - cA.x) / cA.w, (sB[k].x - cB.x) / cB.w, 1e-9, k);
    near((sA[k].y - cA.y) / cA.h, (sB[k].y - cB.y) / cB.h, 1e-9, k);
  }
});

test('眼鼻比例不一致（例如抬頭）時提出警告', () => {
  const tilted = { ...faceA, nose: { x: faceA.nose.x, y: faceA.nose.y - 25 } };
  const state = setPath(createInitialState(), 'mode', 'overlay');
  const layout = computeLayout(1000, 1250, state);
  const r = computeAutoAlign({ state, layout, images, faces: { before: faceB, after: tilted } });
  assert.ok(r.report.warnings.some((w) => /頭部角度|表情/.test(w)), r.report.warnings.join());
});

test('頭部姿勢差異過大時提出警告', () => {
  const state = setPath(createInitialState(), 'mode', 'overlay');
  const layout = computeLayout(1000, 1250, state);
  const r = computeAutoAlign({
    state, layout, images,
    faces: { before: { ...faceB, pose: { yaw: 0, pitch: 0, roll: 0 } }, after: { ...faceA, pose: { yaw: 12, pitch: 1, roll: 0 } } },
  });
  assert.ok(r.report.warnings.some((w) => /轉頭角度相差約 12°/.test(w)));
});

test('瞳孔距離過小時拒絕', () => {
  const state = createInitialState();
  const layout = computeLayout(1000, 1250, state);
  const bad = { pupilL: { x: 10, y: 10 }, pupilR: { x: 11, y: 10 }, nose: { x: 10, y: 20 } };
  assert.throws(() => computeAutoAlign({ state, layout, images, faces: { before: bad, after: faceA } }));
});
