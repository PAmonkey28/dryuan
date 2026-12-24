import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeadModel } from '../../js/core/headModel.js';
import { applyShape } from '../../js/core/headShape.js';
import { hairlineHeight, TEMPLATES } from '../../js/core/scalp.js';
import { balanceTones } from '../../js/core/tone.js';
import { VIEW_KEYS, VIEWS } from '../../js/core/views.js';

const make = (options) => new HeadModel({ levels: 5, ...options });

/** 以指定頭型、縮放與旋轉，模擬照片上的標記位置 */
function photograph(model, view, shape, { scale = 40, angle = 0, x = 500, y = 600 } = {}) {
  const p = applyShape(model.base, shape);
  const [c, s] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  return model.markerPlane(view, p).map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]);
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
  const at = (view, id) => m.markerPlane(view)[VIEWS[view].markers.findIndex((k) => k.id === id)];
  assert.ok(at('front', 'eyeL')[0] > at('front', 'eyeR')[0]);
  assert.ok(at('back', 'lobeL')[0] < at('back', 'lobeR')[0]);
  assert.ok(at('left', 'nose')[0] < at('left', 'occiput')[0]); // 左側面：臉朝左
  assert.ok(at('right', 'nose')[0] > at('right', 'occiput')[0]);
  assert.ok(at('top', 'brow')[1] > at('top', 'occiput')[1]); // 頭頂：額頭朝下
});

test('對位：標記頂點準確落在照片標記上', () => {
  const m = make();
  for (const view of VIEW_KEYS) {
    const points = photograph(m, view, { width: 1.05, length: 0.95, jaw: 1 }, { angle: 0.1 }).map(([x, y], i) => [x + (i % 3) * 6, y - (i % 2) * 5]);
    m.setPoints(view, points);
    m.markerVertex[view].forEach((v, i) => {
      assert.ok(Math.hypot(m.views[view].uv[v * 2] - points[i][0], m.views[view].uv[v * 2 + 1] - points[i][1]) < 0.01);
    });
  }
});

test('對位：標記全部重疊時不產生無效數值，也不影響頭型', () => {
  const m = make();
  m.setPoints('front', VIEWS.front.markers.map(() => [100, 100]));
  assert.ok(m.views.front.uv.every(Number.isFinite));
  m.setShape(m.estimateShape());
  assert.equal(m.shape.width, 1);
  assert.ok(m.positions.every(Number.isFinite));
});

test('頭型估計：由標記還原頭寬與頭長，不受照片旋轉與縮放影響', () => {
  const m = make();
  const shape = { width: 1.08, length: 0.92, jaw: 1 };
  m.setPoints('front', photograph(m, 'front', shape, { scale: 31, angle: 0.2 }));
  m.setPoints('left', photograph(m, 'left', shape, { scale: 55, angle: -0.15 }));
  m.setPoints('top', photograph(m, 'top', shape, { angle: Math.PI }));
  const got = m.estimateShape();
  assert.ok(Math.abs(got.width - 1.08) < 0.01 && Math.abs(got.length - 0.92) < 0.01, JSON.stringify(got));
  m.setShape({ width: 9 });
  assert.equal(m.shape.width, 1.2);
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
  const flat = (value) => ({ width: 10, height: 10, pixels: { width: 10, height: 10, data: new Uint8ClampedArray(400).fill(value) }, uv: new Float32Array(m.count * 2).fill(5) });
  const g = balanceTones({ blend: m.blend, photos: { front: flat(100), left: flat(150) } });
  assert.ok(Math.abs((g.front[0] * 108) / (g.left[0] * 158) - 1) < 0.01);
  assert.deepEqual(balanceTones({ blend: m.blend, photos: { front: flat(100) } }).front, [1, 1, 1]);
});
