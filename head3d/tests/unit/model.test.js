import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeadModel } from '../../js/core/headModel.js';
import { snapContour } from '../../js/core/contour.js';
import { placement, toView, viewBasis } from '../../js/core/pose.js';
import { demoHead, markerPhotoPoints } from '../../js/io/demo.js';
import { hairlineHeight, TEMPLATES } from '../../js/core/scalp.js';
import { balanceTones } from '../../js/core/tone.js';
import { VIEWS } from '../../js/core/views.js';

const make = (options) => new HeadModel({ levels: 5, ...options });

const POSES = { front: { pitch: 12, yaw: -3 }, top: { pitch: -6, yaw: 2 }, left: { pitch: 4, yaw: 7 }, right: { pitch: 3, yaw: -6 }, back: { pitch: 7, yaw: 3 } };

/** 模擬拍照：回傳把模型上的點換算成照片像素的函式 */
function camera(view, { near = 1 / 70, roll = 0.05, pose = POSES[view] } = {}) {
  const basis = viewBasis(VIEWS[view], pose);
  const { toPhoto } = placement({ roll, scale: 32, x: 450, y: 520 });
  return (p) => toPhoto(...toView(p, basis, near));
}

/** 與真實頭型相比的平均誤差（公分）：shape 為顱部表面，photo 為照片貼到模型上的位置 */
function errors(m, truth, views) {
  let [shape, n, photo, k] = [0, 0, 0, 0];
  for (let i = 0; i < m.count; i++) {
    const p = truth.subarray(i * 3, i * 3 + 3);
    if (p[1] < 0) continue;
    shape += Math.hypot(...[0, 1, 2].map((c) => m.positions[i * 3 + c] - p[c]));
    n++;
    for (const view of views) {
      const { dir } = viewBasis(VIEWS[view], POSES[view]);
      const facing = m.blend[i * 3] * dir[0] + m.blend[i * 3 + 1] * dir[1] + m.blend[i * 3 + 2] * dir[2];
      if (facing < 0.6) continue;
      const q = camera(view)(p);
      photo += Math.hypot(m.views[view].uv[i * 2] - q[0], m.views[view].uv[i * 2 + 1] - q[1]) / 32;
      k++;
    }
  }
  return { shape: shape / n, photo: photo / k };
}

test('頭型：尺寸合理、左右對稱、網格封閉', () => {
  const m = make();
  const max = [0, 1, 2].map((k) => m.base.reduce((v, n, i) => (i % 3 === k ? Math.max(v, n) : v), -99));
  assert.ok(max[0] > 7 && max[0] < 9.5 && max[1] > 11 && max[1] < 12.5 && max[2] > 9.5 && max[2] < 12);
  const right = m.base.reduce((v, n, i) => (i % 3 === 0 ? Math.min(v, n) : v), 99);
  assert.ok(Math.abs(max[0] + right) < 0.05);
  assert.equal(m.count - m.index.length / 2 + m.index.length / 3, 2); // 歐拉公式
});

test('標記：患者左側在 +x；正面照中患者左眼位於畫面右側', () => {
  const m = make();
  const at = (view, id) => m.defaultPoints(view, 900, 1100)[VIEWS[view].markers.findIndex((k) => k.id === id)];
  assert.ok(at('front', 'eyeL')[0] > at('front', 'eyeR')[0]);
  assert.ok(at('back', 'lobeL')[0] < at('back', 'lobeR')[0]);
  assert.ok(at('left', 'nose')[0] < at('left', 'occiput')[0]); // 左側面：臉朝左
  assert.ok(at('right', 'nose')[0] > at('right', 'occiput')[0]);
  assert.ok(at('top', 'brow')[1] > at('top', 'occiput')[1]); // 頭頂：額頭朝下
});

test('對位：標記頂點準確落在照片標記上，拖曳中也是', () => {
  const m = make();
  const truth = demoHead(m.base);
  const check = () => m.markerVertex.front.forEach((v, i) => {
    if (VIEWS.front.markers[i].edge) return;
    const { uv, points } = m.views.front;
    assert.ok(Math.hypot(uv[v * 2] - points[i][0], uv[v * 2 + 1] - points[i][1]) < 0.5, VIEWS.front.markers[i].label);
  });
  const points = markerPhotoPoints(m, truth, 'front', camera('front'));
  m.setPhoto('front', points);
  m.refit();
  check();
  m.movePoints('front', points.map(([x, y], i) => [x + (i % 3) * 6, y - (i % 2) * 5]));
  check();
});

test('對位：標記全部重疊時不產生無效數值', () => {
  const m = make();
  m.setPhoto('front', VIEWS.front.markers.map(() => [100, 100]));
  m.refit();
  assert.ok(m.views.front.uv.every(Number.isFinite));
  assert.ok(m.positions.every(Number.isFinite));
});

test('頭型：依四張照片的標記接近真實頭型，並估計出拍攝角度', () => {
  const m = make();
  const truth = demoHead(m.base);
  const views = ['front', 'top', 'left', 'right'];
  for (const v of views) m.setPhoto(v, markerPhotoPoints(m, truth, v, camera(v)));
  m.setAutoShape(false);
  m.setShape({ width: 1, length: 1, jaw: 1 });
  const faces = ['front', 'left', 'right']; // 頭頂照片的角度要靠影像內容修正，由瀏覽器測試涵蓋
  const before = errors(m, truth, faces);
  m.setAutoShape(true);
  const after = errors(m, truth, faces);
  assert.ok(after.shape < before.shape * 0.4 && after.shape < 0.3, JSON.stringify({ before, after }));
  assert.ok(after.photo < 0.25 && after.photo < before.photo, JSON.stringify({ before, after }));
  assert.ok(Math.abs(m.views.front.camera.pitch - 12) < 4 && Math.abs(m.views.left.camera.yaw - 7) < 4);
});

test('頭型：只有單側照片時左右仍大致對稱；沒有照片時維持標準頭型', () => {
  const m = make();
  const truth = demoHead(m.base);
  m.refit();
  assert.deepEqual(m.positions, m.base);
  for (const v of ['front', 'left']) m.setPhoto(v, markerPhotoPoints(m, truth, v, camera(v)));
  m.refit();
  const [l, r] = [m.markerVertex.left[4], m.markerVertex.right[4]].map((v) => [...m.positions.slice(v * 3, v * 3 + 3)]);
  assert.ok(Math.abs(l[0] + r[0]) < 0.3 && Math.abs(l[2] - r[2]) < 0.3, `${l} ${r}`);
});

test('頭型：關閉自動調整後使用手動比例；手動拍攝角度不會被改掉', () => {
  const m = make();
  m.setPhoto('front', m.defaultPoints('front', 900, 1100));
  m.setPose('front', { pitch: 20, yaw: -5 });
  assert.equal(m.views.front.camera.pitch, 20);
  m.setAutoShape(false);
  m.setShape({ width: 9 });
  assert.equal(m.shape.width, 1.2);
  assert.ok(Math.abs(m.proportions().width - 1.2) < 0.001);
});

test('標記放錯時會指出是哪一個', () => {
  const m = make();
  const truth = demoHead(m.base);
  const points = markerPhotoPoints(m, truth, 'front', camera('front'));
  m.setPhoto('front', points);
  m.refit();
  assert.equal(m.oddMarker('front'), null);
  m.movePoints('front', points.map((p, i) => (i === 3 ? [p[0] + 60, p[1] + 50] : p)));
  m.refit();
  assert.equal(m.oddMarker('front').marker, 3);
});

test('輪廓：找到圓形邊緣；背景雜亂或沒有邊緣時放棄', () => {
  const image = (paint) => {
    const data = new Uint8ClampedArray(200 * 200 * 4);
    for (let i = 0; i < 40000; i++) data.fill(paint(i % 200, Math.floor(i / 200)), i * 4, i * 4 + 3);
    return { width: 200, height: 200, data };
  };
  const rays = Array.from({ length: 40 }, (_, i) => {
    const [nx, ny] = [Math.cos(i / 10), Math.sin(i / 10)];
    return { x: 100 + nx * 50, y: 100 + ny * 50, nx, ny };
  });
  const found = snapContour(image((x, y) => (Math.hypot(x - 100, y - 100) < 58 ? 40 : 170)), rays, 20);
  for (const p of found) assert.ok(Math.abs(Math.hypot(p[0] - 100, p[1] - 100) - 58) < 2);
  // 深色頭髮外側還有一圈對比較低的頭皮：要停在頭皮邊緣
  const bald = snapContour(image((x, y) => { const r = Math.hypot(x - 100, y - 100); return r < 48 ? 20 : r < 58 ? 125 : 170; }), rays, 20);
  for (const p of bald) assert.ok(Math.abs(Math.hypot(p[0] - 100, p[1] - 100) - 58) < 2);
  assert.ok(snapContour(image(() => 128), rays, 20).every((p) => p === null));
  let seed = 7;
  const noise = image(() => (seed = (seed * 16807) % 2147483647) % 256);
  assert.ok(snapContour(noise, rays, 20).filter(Boolean).length < 20);
});

test('掉髮樣板：型態越後面範圍越大，且後枕部保留', () => {
  const m = make();
  let last = -1;
  for (const key of Object.keys(TEMPLATES)) {
    m.applyTemplate(key);
    const share = m.share();
    assert.ok(share > last, `${key}: ${share}`);
    last = share;
    for (let i = 0; i < m.count; i++) {
      if (m.base[i * 3 + 2] < -8 && m.base[i * 3 + 1] < 4) assert.ok(m.loss[i] < 0.05);
    }
  }
  assert.ok(last < 0.75);
});

test('髮際線調整只影響前方', () => {
  assert.equal(hairlineHeight(0, 1) - hairlineHeight(0), 1);
  assert.equal(hairlineHeight(150, 1), hairlineHeight(150));
});

test('筆刷：同一筆不累加、可復原與重做、可取消', () => {
  const m = make();
  const crown = m.markerVertex.front[0];
  const at = [...m.positions.slice(crown * 3, crown * 3 + 3)];
  m.beginStroke(0.65);
  m.dab(at, 2);
  m.dab(at, 2);
  m.endStroke();
  assert.ok(Math.abs(m.loss[crown] - 0.65) < 1e-6);
  const nose = m.markerVertex.front[3];
  assert.equal(m.loss[nose], 0);
  m.undo();
  assert.equal(m.loss[crown], 0);
  m.redo();
  assert.ok(m.loss[crown] > 0.6);
  m.beginStroke(0);
  m.dab(at, 2);
  m.endStroke(true);
  assert.ok(m.loss[crown] > 0.6);
  assert.equal(m.past.length, 1);
});

test('色調平衡：還原兩張照片之間的亮度差', () => {
  const m = make();
  const flat = (value, dir) => ({ dir, width: 10, height: 10, pixels: { width: 10, height: 10, data: new Uint8ClampedArray(400).fill(value) }, uv: new Float32Array(m.count * 2).fill(5) });
  const g = balanceTones({ blend: m.blend, photos: { front: flat(100, VIEWS.front.dir), left: flat(150, VIEWS.left.dir) } });
  assert.ok(Math.abs((g.front[0] * 108) / (g.left[0] * 158) - 1) < 0.01);
  assert.deepEqual(balanceTones({ blend: m.blend, photos: { front: flat(100, VIEWS.front.dir) } }).front, [1, 1, 1]);
});
