/**
 * demo.js — 由程式繪製的示範照片（不是真人）
 *
 * 受測頭部的額頭較斜、頭頂較高、後腦較突出、下顎較寬，拍攝角度與距離也各不相同，
 * 用來示範並測試模型能不能依照片調整。
 */
import { viewBasis } from '../core/pose.js';
import { templateLoss } from '../core/scalp.js';
import { VIEW_KEYS, VIEWS } from '../core/views.js';

export const DEMO_TEMPLATE = 'IV';
export const DEMO_POSES = {
  front: { pitch: 12, yaw: -3 }, top: { pitch: -6, yaw: 2 }, left: { pitch: 4, yaw: 7 }, right: { pitch: 3, yaw: -6 }, back: { pitch: 7, yaw: 3 },
};
const DISTANCE = { front: 60, top: 55, left: 80, right: 100, back: 90 }; // 公分
const TINT = { front: [1, 1, 1], top: [1.06, 1.02, 0.96], left: [0.9, 0.92, 0.97], right: [0.97, 0.95, 0.92], back: [0.88, 0.88, 0.9] };

const bump = (x, y, z, c, r) => Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (2 * r * r));

export function demoHead(base) {
  const out = new Float32Array(base.length);
  for (let i = 0; i < base.length; i += 3) {
    const [x, y, z] = [base[i], base[i + 1], base[i + 2]];
    out[i] = x * 1.05 + Math.sign(x) * 0.6 * bump(Math.abs(x), y, z, [5.5, -7, 2], 3.5);
    out[i + 1] = y * 1.02 + 0.9 * bump(x, y, z, [0, 11, -3], 5);
    out[i + 2] = z * 0.97 - 1.1 * bump(x, y, z, [0, 8, 7], 4) + 1.2 * bump(x, y, z, [0, 3, -10], 5);
  }
  return out;
}

/** 每個標記在照片上的位置：一般標記取對應頂點，邊緣標記取照片中該方向最突出的點 */
export function markerPhotoPoints(model, positions, view, toPixel) {
  const at = (v) => toPixel(positions.subarray(v * 3, v * 3 + 3));
  return VIEWS[view].markers.map((m, i) => {
    if (!m.edge) return at(model.markerVertex[view][i]);
    let best = null, far = -Infinity;
    for (let v = 0; v < model.count; v++) {
      if (!m.region(Math.abs(model.base[v * 3]), model.base[v * 3 + 1])) continue;
      const q = at(v);
      const s = q[0] * m.edge[0] + q[1] * m.edge[1];
      if (s > far) { far = s; best = q; }
    }
    return best;
  });
}

export function makeDemoPhotos(model, scene) {
  const positions = demoHead(model.base);
  const loss = templateLoss(model.base, DEMO_TEMPLATE);
  return Object.fromEntries(VIEW_KEYS.map((view) => {
    const basis = viewBasis(VIEWS[view], DEMO_POSES[view]);
    const { canvas, toPixel } = scene.renderSynthetic(basis, {
      positions, loss, distance: DISTANCE[view], background: [0.55, 0.63, 0.68], tint: TINT[view],
    });
    return [view, { canvas, points: markerPhotoPoints(model, positions, view, toPixel), toPixel, basis }];
  }));
}
