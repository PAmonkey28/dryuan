import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_IDS, alignPoints, computeLandmarkAlign, fitSimilarity, GROUPS, PRESETS } from '../../js/core/landmarkAlign.js';
import { applyMatrix, photoMatrix } from '../../js/core/geometry.js';
import { computeLayout } from '../../js/core/layout.js';
import { createInitialState, setPath } from '../../js/core/state.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg ?? ''} ${a} ≈ ${b}`);
const sim = ({ angle, scale, dx, dy }) => (p) => {
  const r = (angle * Math.PI) / 180;
  return { x: scale * (Math.cos(r) * p.x - Math.sin(r) * p.y) + dx, y: scale * (Math.sin(r) * p.x + Math.cos(r) * p.y) + dy };
};

/** 一張「臉」：每個特徵點編號給一個固定位置（正面、雙眼水平） */
const BASE = {
  468: [400, 500], 473: [600, 500], 33: [350, 502], 263: [650, 502], 133: [450, 503], 362: [550, 503],
  168: [500, 480], 6: [500, 520], 1: [500, 640], 2: [500, 670], 129: [455, 650], 358: [545, 650],
  105: [400, 430], 334: [600, 430], 107: [455, 440], 336: [545, 440], 234: [280, 560], 454: [720, 560],
  61: [440, 740], 291: [560, 740], 152: [500, 860],
};
const face = (f = (p) => p, edit = {}) => ({
  points: Object.fromEntries(Object.entries(BASE).map(([id, [x, y]]) => {
    const q = edit[id] ? { x: x + edit[id][0], y: y + edit[id][1] } : { x, y };
    return [id, f(q)];
  })),
});
const images = { before: { width: 1000, height: 1300 }, after: { width: 1600, height: 1200 } };
const T = sim({ angle: -7, scale: 0.72, dx: 380, dy: 260 });

function screen(state, layout, key, t, p) {
  const img = images[key];
  return applyMatrix(photoMatrix(layout.cells[key], img, t, state.fit), p.x - img.width / 2, p.y - img.height / 2);
}

test('每個預設都只使用已定義的組別；所有特徵點編號都在 478 點範圍內', () => {
  for (const p of Object.values(PRESETS)) for (const g of p.groups) assert.ok(GROUPS[g], g);
  assert.ok(ALL_IDS.every((id) => Number.isInteger(id) && id >= 0 && id < 478));
  assert.ok(!PRESETS.eyelid.groups.includes('brows') && !PRESETS.hairlineF.groups.includes('brows'), '眉毛預設不使用');
  assert.ok(!Object.values(PRESETS).some((p) => p.groups.includes('lower')), '嘴角下巴預設不使用');
});

test('fitSimilarity：精確還原旋轉、縮放、位移；點太少或重疊時拒絕', () => {
  const a = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 3, y: 8 }];
  const f = sim({ angle: 25, scale: 1.8, dx: 5, dy: -4 });
  const r = fitSimilarity(a, a.map(f));
  near(r.rotation, 25, 1e-9);
  near(r.scale, 1.8, 1e-9);
  const q = r.map({ x: 7, y: 7 });
  near(q.x, f({ x: 7, y: 7 }).x, 1e-9);
  assert.throws(() => fitSimilarity([a[0]], [a[0]]), /至少需要兩組/);
  assert.throws(() => fitSimilarity([a[0], a[0]], [a[0], a[1]]), /重疊/);
});

test('同一張臉經相似變換：所有特徵點對齊後重合、殘差為 0、無警告', () => {
  const state = setPath(createInitialState(), 'mode', 'overlay');
  const layout = computeLayout(1000, 1250, state);
  const faces = { before: face(), after: face(T) };
  const r = computeLandmarkAlign({ state, layout, images, faces, groups: PRESETS.general.groups });
  for (const id of ALL_IDS) {
    const b = screen(state, layout, 'before', r.before, faces.before.points[id]);
    const a = screen(state, layout, 'after', r.after, faces.after.points[id]);
    near(a.x, b.x, 1e-6, `點 ${id}`);
    near(a.y, b.y, 1e-6, `點 ${id}`);
  }
  near(r.report.overall, 0, 1e-9);
  assert.deepEqual(r.report.warnings, []);
  near(r.report.rotationAfter, 7, 0.01);
  assert.equal(r.report.pointCount, 12);
});

test('只使用選定的組別：眉毛上抬（表情不同）不影響對齊，殘差報告指出眉毛', () => {
  const state = setPath(createInitialState(), 'mode', 'overlay');
  const layout = computeLayout(1000, 1250, state);
  const raised = { 105: [0, -30], 334: [0, -30], 107: [0, -26], 336: [0, -26] };
  const faces = { before: face(), after: face(T, raised) };
  const r = computeLandmarkAlign({ state, layout, images, faces, groups: PRESETS.hairlineF.groups });
  const b = screen(state, layout, 'before', r.before, faces.before.points[468]);
  const a = screen(state, layout, 'after', r.after, faces.after.points[468]);
  near(a.x, b.x, 1e-6);
  near(a.y, b.y, 1e-6);
  assert.equal(r.report.groupResiduals.brows.used, false);
  assert.ok(r.report.groupResiduals.brows.rms > 0.1, '眉毛殘差約為瞳孔距離的 14%');
  near(r.report.groupResiduals.iris.rms, 0, 1e-9);

  // 若把眉毛納入：對齊被拉偏，並出現指名眉毛的警告
  const r2 = computeLandmarkAlign({ state, layout, images, faces, groups: [...PRESETS.hairlineF.groups, 'brows'] });
  assert.ok(r2.report.groupResiduals.iris.rms > 0.01);
  assert.ok(r2.report.warnings.some((w) => /「眉毛」偏差較大/.test(w)), r2.report.warnings.join());
});

test('雙眼皮合併開眼頭：取消內眼角後，瞳孔與鼻根仍完全對齊', () => {
  const state = setPath(createInitialState(), 'mode', 'side');
  const layout = computeLayout(1000, 1250, state);
  const epi = { 133: [8, 0], 362: [-8, 0] }; // 內眼角各往內 8 像素
  const faces = { before: face(), after: face(T, epi) };
  const groups = PRESETS.eyelid.groups.filter((g) => g !== 'innerCanthus');
  const r = computeLandmarkAlign({ state, layout, images, faces, groups });
  near(r.report.groupResiduals.iris.rms, 0, 1e-9);
  near(r.report.groupResiduals.nasion.rms, 0, 1e-9);
  assert.ok(r.report.groupResiduals.innerCanthus.rms > 0.03);
  assert.equal(r.report.groupResiduals.innerCanthus.used, false);
});

test('水平校正可關閉；關閉時術前照片完全不動', () => {
  const state = createInitialState();
  const layout = computeLayout(1000, 1250, state);
  const tilt = sim({ angle: 5, scale: 1, dx: 40, dy: -30 });
  const faces = { before: face(tilt), after: face(T) };
  const off = computeLandmarkAlign({ state, layout, images, faces, groups: PRESETS.general.groups, level: false });
  assert.deepEqual(off.before, state.photos.before);
  const on = computeLandmarkAlign({ state, layout, images, faces, groups: PRESETS.general.groups, level: true });
  near(on.before.rotation, -5, 0.01);
  const l = screen(state, layout, 'before', on.before, faces.before.points[468]);
  const r = screen(state, layout, 'before', on.before, faces.before.points[473]);
  near(l.y, r.y, 1e-6, '瞳孔連線水平');
});

test('頭部角度不同（非相似變換）：整體偏差警告', () => {
  const state = createInitialState();
  const layout = computeLayout(1000, 1250, state);
  // 模擬轉頭：x 方向壓縮 12%
  const yaw = (p) => T({ x: 500 + (p.x - 500) * 0.88, y: p.y });
  const r = computeLandmarkAlign({ state, layout, images, faces: { before: face(), after: face(yaw) }, groups: PRESETS.hairlineM.groups });
  assert.ok(r.report.overall > 0.025, String(r.report.overall));
  assert.ok(r.report.warnings.some((w) => /整體偏差/.test(w)));
});

test('未選組別時拒絕；手動多點對齊（3 點、4 點）精確，並回報各點殘差', () => {
  const state = createInitialState();
  const layout = computeLayout(1000, 1250, state);
  assert.throws(() => computeLandmarkAlign({ state, layout, images, faces: { before: face(), after: face(T) }, groups: [] }), /至少選擇一組/);
  const before = [{ x: 300, y: 400 }, { x: 700, y: 420 }, { x: 520, y: 900 }, { x: 450, y: 650 }];
  const exact = alignPoints({ state, layout, images, before, after: before.map(T) });
  assert.ok(exact.residuals.every((d) => d < 1e-6));
  // 其中一點點歪 20 像素：殘差能指出是哪一點
  const noisy = before.map(T);
  noisy[3] = { x: noisy[3].x + 20, y: noisy[3].y };
  const r = alignPoints({ state, layout, images, before, after: noisy });
  assert.equal(r.residuals.indexOf(Math.max(...r.residuals)), 3);
});
