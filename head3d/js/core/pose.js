/**
 * pose.js — 每張照片的相機：拍攝角度、距離、縮放、旋轉與平移
 *
 * 照片很少正好是正面或正側面，例如為了拍到髮際線，鏡頭常常偏高。
 * 近距離拍攝時，靠近鏡頭的部位也會顯得比較大。
 * 先估計這些影響，才不會誤認成頭型差異。
 */
import { solve } from './warp.js';

const DEG = Math.PI / 180;
const mix = (a, b, p, q) => a.map((v, i) => v * p + b[i] * q);

/** 由標準方向加上偏角得到相機的三個軸：right、down（畫面方向）與 dir（頭指向鏡頭） */
export function viewBasis({ right, down, dir }, { pitch = 0, yaw = 0 } = {}) {
  const [cy, sy, cp, sp] = [Math.cos(yaw * DEG), Math.sin(yaw * DEG), Math.cos(pitch * DEG), Math.sin(pitch * DEG)];
  const v = mix(dir, right, cy, sy);
  return { right: mix(right, dir, cy, -sy), down: mix(down, v, cp, sp), dir: mix(v, down, cp, -sp) };
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 拍攝距離以倒數 near（1/公分）表示；沒有其他線索時假設約 80 公分 */
export const NEAR = 1 / 80;
const NEAR_SIGMA = 0.005;

/** 近大遠小：點 p 在畫面平面上的放大倍率 */
export const magnify = (p, basis, near) => 1 / (1 - near * dot(p, basis.dir));

/** 模型上的點在畫面平面上的座標（尚未縮放、旋轉到照片） */
export function toView(p, basis, near) {
  const g = magnify(p, basis, near);
  return [dot(p, basis.right) * g, dot(p, basis.down) * g];
}

/** 相機參數 → 平面座標與照片像素的互換 */
export function placement({ roll, scale, x, y }) {
  const c = Math.cos(roll) * scale, s = Math.sin(roll) * scale, d = scale * scale;
  return {
    toPhoto: (a, b) => [x + a * c - b * s, y + a * s + b * c],
    toPlane: (u, v) => [((u - x) * c + (v - y) * s) / d, ((v - y) * c - (u - x) * s) / d],
  };
}

/** 最小平方相似變換，當作相機的初始值 */
export function initialPlacement(plane, photo) {
  const n = plane.length;
  const mean = (list, k) => list.reduce((s, p) => s + p[k], 0) / n;
  const [ax, ay, bx, by] = [mean(plane, 0), mean(plane, 1), mean(photo, 0), mean(photo, 1)];
  let re = 0, im = 0, size = 0;
  plane.forEach(([a, b], i) => {
    const [p, q, u, v] = [a - ax, b - ay, photo[i][0] - bx, photo[i][1] - by];
    re += p * u + q * v;
    im += p * v - q * u;
    size += p * p + q * q;
  });
  const scale = Math.max(Math.hypot(re, im) / (size || 1), 1e-3);
  const roll = Math.atan2(im, re);
  const c = Math.cos(roll) * scale, s = Math.sin(roll) * scale;
  return { roll, scale, x: bx - ax * c + ay * s, y: by - ax * s - ay * c };
}

/**
 * 以 Gauss–Newton 調整相機，讓模型上的點對到照片上的點。
 * @param {Array<{point:number[], photo:number[], normal?:number[]}>} matches
 *   point 為 3D 位置；有 normal 時只要求沿該平面方向吻合（輪廓點可以沿輪廓滑動）
 * @param {object} options sigma：拍攝角度偏離標準方向的預期幅度（度）；fixed：角度與距離不調整
 */
export function fitCamera(view, matches, start, { sigma = 15, fixed = false, rounds = 4 } = {}) {
  const cam = { ...start };
  const keys = fixed ? ['roll', 'scale', 'x', 'y'] : ['roll', 'scale', 'x', 'y', 'near', 'pitch', 'yaw'];
  const step = { roll: 1e-3, scale: cam.scale * 1e-3, x: 0.1, y: 0.1, pitch: 0.05, yaw: 0.05, near: 1e-5 };
  const residuals = (c) => {
    const basis = viewBasis(view, c);
    const { toPlane } = placement(c);
    const out = [];
    for (const { point, photo, normal, marker } of matches) {
      const g = magnify(point, basis, c.near);
      const [a, b] = toPlane(photo[0], photo[1]).map((v) => v / g);
      const da = a - dot(point, basis.right), db = b - dot(point, basis.down);
      if (!normal) out.push(da, db);
      else {
        out.push((marker === undefined ? 0.35 : 0.7) * (da * normal[0] + db * normal[1]));
        // 邊緣標記沿輪廓方向只有些微約束，否則只有頭頂照片時無法決定照片轉了幾度
        if (marker !== undefined) out.push(0.15 * (db * normal[0] - da * normal[1]));
      }
    }
    if (!fixed) out.push((0.4 * c.pitch) / sigma, (0.4 * c.yaw) / sigma, (0.4 * (c.near - NEAR)) / NEAR_SIGMA);
    return out;
  };
  for (let round = 0; round < rounds; round++) {
    const r = residuals(cam);
    const J = keys.map((k) => residuals({ ...cam, [k]: cam[k] + step[k] }).map((v, i) => (v - r[i]) / step[k]));
    const A = J.map((p, i) => J.map((q, j) => p.reduce((s, v, k) => s + v * q[k], 0) * (i === j ? 1.0001 : 1)));
    const d = solve(A, J.map((p) => [-p.reduce((s, v, k) => s + v * r[k], 0)]), 1e-14);
    if (!d) break;
    keys.forEach((k, i) => { cam[k] += d[i][0]; });
    for (const k of ['pitch', 'yaw']) cam[k] = Math.max(-45, Math.min(45, cam[k]));
    cam.near = Math.max(0.002, Math.min(0.03, cam.near));
    cam.scale = Math.max(start.scale * 0.3, Math.min(start.scale * 3, cam.scale));
  }
  return Object.values(cam).every(Number.isFinite) ? cam : start;
}
