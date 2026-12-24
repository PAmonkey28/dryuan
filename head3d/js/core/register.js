/**
 * register.js — 用影像內容修正頭頂與後面照片的拍攝角度
 *
 * 這兩個角度看不到五官，標記很難判斷鏡頭偏了幾度，
 * 而差幾度就會讓髮際線與其他照片錯開。這裡試不同角度，
 * 找出與其他照片在重疊部位（髮際線、髮旋周圍）明暗最一致的一個。
 * 比較的是相關係數，因此不受兩張照片的曝光差異影響。
 */
import { fitCamera, dot, placement, toView, viewBasis } from './pose.js';
import { VIEW_KEYS, VIEWS } from './views.js';

const RANGE = 12; // 最多偏離目前估計的角度幾度
const FACING = 0.42; // 表面至少要這麼正對兩張照片才拿來比較
const MIN_GAIN = 0.03; // 相關係數至少要提高這麼多才採用

const luminance = ({ width, height, data }, x, y) => {
  const px = Math.round(x), py = Math.round(y);
  if (px < 0 || py < 0 || px >= width || py >= height) return null;
  const o = (py * width + px) * 4;
  return data[o] * 0.3 + data[o + 1] * 0.59 + data[o + 2] * 0.11;
};

/**
 * @param {string} target 要修正的角度
 * @param {object} p
 * @param {object} p.mesh 估計頭型用的較粗網格（fit.js）
 * @param {Float32Array} p.normals 該網格的平滑法線
 * @param {Uint8Array} p.usable 可以比較的頂點（有髮區附近，不含耳朵與頸部）
 * @param {object} p.views HeadModel.views
 * @param {object} p.matches 這張照片目前的對應點
 * @param {Object<string,{pixels:ImageData, scale:number}>} p.photos scale 為 pixels 相對原照片的比例
 * @returns {{pitch:number, yaw:number} | null} 沒有足夠重疊或看不出差異時回傳 null
 */
export function registerView(target, { mesh, normals, usable, views, matches, photos }) {
  const others = VIEW_KEYS.filter((k) => k !== target && photos[k] && views[k].camera);
  if (!photos[target] || !others.length) return null;
  const n3 = (a, i) => a.subarray(i * 3, i * 3 + 3);

  // 其他照片看到的明暗：只取兩張照片都看得到的斜面
  const samples = [];
  for (const k of others) {
    const { basis, camera } = views[k];
    const { toPhoto } = placement(camera);
    const list = [];
    for (let i = 0; i < mesh.surface; i++) {
      if (!usable[i]) continue;
      const n = n3(normals, i);
      if (dot(n, basis.dir) < FACING || dot(n, VIEWS[target].dir) < FACING) continue;
      const p = n3(mesh.positions, i);
      const [x, y] = toPhoto(...toView(p, basis, camera.near));
      const v = luminance(photos[k].pixels, x * photos[k].scale, y * photos[k].scale);
      if (v !== null) list.push({ p, v });
    }
    if (list.length >= 30) samples.push(list);
  }
  if (!samples.length) return null;

  const start = views[target].camera;
  const score = (pitch, yaw) => {
    const camera = fitCamera(VIEWS[target], matches, { ...start, pitch, yaw }, { fixed: true, rounds: 2 });
    const basis = viewBasis(VIEWS[target], camera);
    const { toPhoto } = placement(camera);
    let sum = 0, weight = 0;
    for (const list of samples) {
      let [n, a, b, aa, bb, ab] = [0, 0, 0, 0, 0, 0];
      for (const { p, v } of list) {
        const [x, y] = toPhoto(...toView(p, basis, camera.near));
        const u = luminance(photos[target].pixels, x * photos[target].scale, y * photos[target].scale);
        if (u === null) continue;
        n++; a += u; b += v; aa += u * u; bb += v * v; ab += u * v;
      }
      const va = aa - (a * a) / n, vb = bb - (b * b) / n;
      if (n < 30 || va / n < 60 || vb / n < 60) continue; // 整片同色，沒有可以比對的特徵
      sum += (n * (ab - (a * b) / n)) / Math.sqrt(va * vb);
      weight += n;
    }
    return weight ? sum / weight - 0.0004 * ((pitch - start.pitch) ** 2 + (yaw - start.yaw) ** 2) : -Infinity;
  };

  const zero = score(start.pitch, start.yaw);
  if (!Number.isFinite(zero)) return null;
  let best = { pitch: start.pitch, yaw: start.yaw, value: zero };
  const search = (cp, cy, span, step) => {
    for (let pitch = cp - span; pitch <= cp + span; pitch += step) {
      for (let yaw = cy - span; yaw <= cy + span; yaw += step) {
        const value = score(pitch, yaw);
        if (value > best.value) best = { pitch, yaw, value };
      }
    }
  };
  search(start.pitch, start.yaw, RANGE, 4);
  search(best.pitch, best.yaw, 3, 1);
  return best.value - zero > MIN_GAIN ? { pitch: best.pitch, yaw: best.yaw } : null;
}
