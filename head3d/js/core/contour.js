/**
 * contour.js — 在照片上尋找頭部邊緣，讓輪廓點自動貼齊
 *
 * 從預測的輪廓往內外各看一小段，找出「外側像背景、內側不像背景」的分界，
 * 再用動態規劃挑出相鄰方位位置連續的一條線。背景雜亂或分界不明顯的地方會放棄，不亂猜。
 */
import { VIEWS } from './views.js';

const STEPS = 45; // 每條線的取樣數
const ENOUGH = 40; // 顏色差超過這個值都視為「不是背景」：禿髮處的頭皮對比較低，但比深色髮際更外側，才是真正的頭部邊緣
const MIN_CONTRAST = 22; // 內外顏色差（0–255）低於此值視為找不到

function sampler({ width, height, data }) {
  return (x, y) => {
    const px = Math.round(x), py = Math.round(y);
    if (px < 0 || py < 0 || px >= width || py >= height) return null;
    const o = (py * width + px) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  };
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 1.732;

/**
 * @param {ImageData} pixels 照片（可以是縮小版）
 * @param {Array<{x:number, y:number, nx:number, ny:number}>} rays 預測輪廓點與朝外方向（pixels 的座標），依方位排序
 * @param {number} reach 往內外各搜尋的距離（像素）
 * @returns {Array<[number, number] | null>}
 */
export function snapContour(pixels, rays, reach) {
  const read = sampler(pixels);
  const step = (2 * reach) / (STEPS - 1);
  const scores = rays.map(({ x, y, nx, ny }) => {
    const colors = Array.from({ length: STEPS + 6 }, (_, i) => read(x + nx * (i * step - reach), y + ny * (i * step - reach)));
    const out = new Float32Array(STEPS).fill(-Infinity);
    const tail = colors.slice(-6);
    if (tail.some((c) => !c)) return out; // 頭部超出照片
    const far = [0, 1, 2].map((k) => tail.map((c) => c[k]).sort((a, b) => a - b)[3]);
    const d = colors.map((c) => (c ? Math.min(ENOUGH, distance(c, far)) : 0));
    let outside = 0;
    for (let i = STEPS + 5; i >= 4; i--) {
      if (i < STEPS) {
        const inside = (d[i - 1] + d[i - 2] + d[i - 3] + d[i - 4]) / 4;
        out[i] = inside - (3 * outside) / (STEPS + 5 - i) - Math.abs(i / (STEPS - 1) - 0.5) * 8;
      }
      outside += d[i];
    }
    return out;
  });

  // 動態規劃：相鄰方位的位置差距越大，扣分越多
  const back = [];
  let total = Array.from(scores[0] || [], (v) => Math.max(v, -60));
  for (let r = 1; r < scores.length; r++) {
    const from = new Int16Array(STEPS);
    const next = new Array(STEPS);
    for (let i = 0; i < STEPS; i++) {
      let best = -Infinity;
      for (let j = Math.max(0, i - 6); j <= Math.min(STEPS - 1, i + 6); j++) {
        const v = total[j] - (i - j) ** 2 * 1.5;
        if (v > best) { best = v; from[i] = j; }
      }
      next[i] = best + Math.max(scores[r][i], -60);
    }
    back.push(from);
    total = next;
  }
  let i = total.indexOf(Math.max(...total));
  const result = new Array(rays.length).fill(null);
  for (let r = rays.length - 1; r >= 0; r--) {
    if (scores[r][i] > MIN_CONTRAST) {
      const t = (i - 0.5) * step - reach;
      result[r] = [rays[r].x + rays[r].nx * t, rays[r].y + rays[r].ny * t];
    }
    if (r) i = back[r - 1][i];
  }
  return result;
}

/**
 * 讓某張照片的輪廓點貼齊頭部邊緣，並重新估計頭型。
 * 頭型改變後預測位置會更準，因此重複幾次，搜尋範圍逐次縮小。
 * @param {ImageData} pixels 縮小的照片；scale 為相對原照片的比例
 * @returns {number} 找到的輪廓點數
 */
export function snapToPhoto(model, view, pixels, scale, photos) {
  const { arcs, contourAngles } = VIEWS[view];
  let contour = [];
  for (const reach of [1.8, 1.2, 0.8]) { // 公分
    const size = model.views[view].camera.scale * scale;
    const found = arcs.flatMap(([from, to]) => {
      const n = Math.max(2, Math.round((to - from) / 3) + 1);
      const angles = Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
      const rays = model.predictContour(view, angles).map((r) => ({ ...r, x: r.x * scale, y: r.y * scale }));
      return snapContour(pixels, rays, reach * size).map((p, i) => ({ angle: angles[i], point: p && [p[0] / scale, p[1] / scale] }));
    });
    contour = contourAngles.map((a) => found.reduce((x, y) => (Math.abs(y.angle - a) < Math.abs(x.angle - a) ? y : x)).point);
    model.movePoints(view, model.views[view].points, contour);
    model.refit(reach === 0.8 ? photos : undefined); // 比對影像較費時，最後一次才做
  }
  return contour.filter(Boolean).length;
}
