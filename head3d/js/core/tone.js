/**
 * tone.js — 平衡各張照片的色調
 *
 * 不同角度的照片曝光與白平衡常常不同，直接拼接會有明顯接縫。
 * 這裡比較兩張照片在模型上重疊的部位，替每張照片估計一組紅綠藍增益。只影響 3D 顯示，不修改照片。
 */
import { VIEW_KEYS } from './views.js';

/** 與著色器相同的混合權重：表面越正對該角度，權重越高 */
export function viewWeight(dir, nx, ny, nz) {
  const c = nx * dir[0] + ny * dir[1] + nz * dir[2];
  const t = Math.min(1, Math.max(0, (c - 0.2) / 0.35));
  return t * t * (3 - 2 * t) * c ** 4;
}

/**
 * @param {object} p
 * @param {Float32Array} p.blend 混合用法線
 * @param {Object<string,{dir:number[],uv:Float32Array,width:number,height:number,pixels:ImageData}>} p.photos
 *   uv 以原照片像素表示；pixels 可以是縮小版
 * @returns {Object<string, number[]>} 每個角度的 [r, g, b] 增益
 */
export function balanceTones({ blend, photos }) {
  const keys = VIEW_KEYS.filter((k) => photos[k]);
  const pairs = new Map();
  const logColor = (k, i) => {
    const { uv, width, height, pixels } = photos[k];
    const x = Math.floor((uv[i * 2] / width) * pixels.width);
    const y = Math.floor((uv[i * 2 + 1] / height) * pixels.height);
    if (x < 0 || y < 0 || x >= pixels.width || y >= pixels.height) return null;
    const o = (y * pixels.width + x) * 4;
    return [0, 1, 2].map((c) => Math.log(pixels.data[o + c] + 8));
  };
  for (let i = 0; i < blend.length / 3; i += 5) {
    const seen = keys.filter((k) => viewWeight(photos[k].dir, blend[i * 3], blend[i * 3 + 1], blend[i * 3 + 2]) > 0.05);
    for (let a = 0; a < seen.length; a++) {
      for (let b = a + 1; b < seen.length; b++) {
        const ca = logColor(seen[a], i), cb = logColor(seen[b], i);
        if (!ca || !cb) continue;
        const id = `${seen[a]}|${seen[b]}`;
        if (!pairs.has(id)) pairs.set(id, []);
        pairs.get(id).push(ca.map((v, c) => v - cb[c]));
      }
    }
  }
  const links = [...pairs].filter(([, d]) => d.length >= 40).map(([id, d]) => {
    const [a, b] = id.split('|');
    // 中位數不易受髮際線、背景等對不準的部位影響
    const diff = [0, 1, 2].map((c) => d.map((v) => v[c]).sort((p, q) => p - q)[d.length >> 1]);
    return { a, b, diff, weight: d.length };
  });
  const g = Object.fromEntries(keys.map((k) => [k, [0, 0, 0]]));
  for (let round = 0; round < 60; round++) {
    for (const k of keys) {
      for (let c = 0; c < 3; c++) {
        let sum = 0, w = 0;
        for (const l of links) { // 目標：a + g[a] ≈ b + g[b]
          if (l.a === k) { sum += l.weight * (g[l.b][c] - l.diff[c]); w += l.weight; }
          if (l.b === k) { sum += l.weight * (g[l.a][c] + l.diff[c]); w += l.weight; }
        }
        if (w) g[k][c] = sum / w;
      }
    }
  }
  for (let c = 0; c < 3; c++) {
    const mean = keys.reduce((s, k) => s + g[k][c], 0) / (keys.length || 1);
    for (const k of keys) g[k][c] = Math.min(1.7, Math.max(0.6, Math.exp(g[k][c] - mean)));
  }
  return g;
}
