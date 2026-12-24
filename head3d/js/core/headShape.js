/**
 * headShape.js — 以數學式產生的「通用頭型」（不使用任何真人掃描資料）
 *
 * 做法：用幾個橢球與膠囊平滑接合成頭部（signed distance field, SDF），
 * 再從頭部中心往每個方向找出表面。網格由正二十面體細分而來，頂點編號永遠固定，
 * 因此掉髮標示、日後的毛囊位置都能直接以頂點／三角形編號記錄。
 *
 * 座標（單位約等於公分）：+x＝患者左側、+y＝頭頂、+z＝臉的前方；眼睛高度為 y = 0。
 */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const k0 = Math.hypot(px / rx, py / ry, pz / rz);
  const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

/** 兩端半徑可以不同的膠囊 */
function capsule(x, y, z, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}

const union = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const carve = (a, b, k) => -union(-a, b, k);

const NECK_CUT = -17;

/** 頭部的 SDF：負值在頭內、正值在頭外 */
export function headDistance(sx, y, z) {
  const x = Math.abs(sx); // 左右對稱
  let d = ellipsoid(x, y, z, 0, 3.1, -0.9, 7.5, 8.5, 9.6); // 顱骨
  d = union(d, ellipsoid(x, y, z, 0, 5.2, 2.2, 6.3, 5.2, 6.5), 2); // 額頭
  d = union(d, ellipsoid(x, y, z, 0, -3.4, 2.3, 6.4, 7.6, 6.1), 2.5); // 臉
  d = union(d, capsule(x, y, z, [5.0, -6.2, 0.6], [1.3, -9.7, 6.3], 1.5, 1.5), 2.6); // 下顎
  d = union(d, ellipsoid(x, y, z, 0, -10, 7, 1.9, 1.5, 1.6), 1.6); // 下巴
  d = union(d, ellipsoid(x, y, z, 4.0, -2.9, 4.7, 2.3, 2.0, 2.4), 3); // 顴骨
  d = union(d, capsule(x, y, z, [1.4, 1.7, 7.7], [4.4, 1.6, 6.3], 0.8, 0.6), 2); // 眉弓
  d = carve(d, ellipsoid(x, y, z, 3.1, -0.1, 9.5, 1.7, 1.15, 1.9), 1.3); // 眼窩
  d = union(d, ellipsoid(x, y, z, 3.1, -0.15, 6.75, 1.5, 1.0, 1.25), 0.6); // 眼瞼
  d = union(d, capsule(x, y, z, [0, 1.0, 7.9], [0, -3.3, 9.7], 0.6, 0.95), 1.3); // 鼻梁到鼻尖
  d = union(d, ellipsoid(x, y, z, 1.05, -3.7, 8.9, 0.85, 0.65, 0.9), 0.9); // 鼻翼
  d = union(d, ellipsoid(x, y, z, 0, -6.9, 7.3, 2.9, 1.9, 1.6), 1.2); // 口部
  d = union(d, ellipsoid(x, y, z, 0, -6.5, 8.55, 2.2, 0.42, 0.62), 0.3); // 上唇
  d = union(d, ellipsoid(x, y, z, 0, -7.45, 8.45, 1.9, 0.5, 0.65), 0.3); // 下唇
  d = carve(d, capsule(x, y, z, [0, -6.95, 9.3], [2.5, -7.0, 8.4], 0.1, 0.1), 0.3); // 唇縫
  d = union(d, capsule(x, y, z, [0, -7, -3.0], [0, -24, -4.6], 5.1, 5.6), 2.2); // 頸部
  // 耳朵：外輪、耳甲凹陷、耳垂
  d = union(d, ellipsoid(x, y, z, 7.5, -0.7, -1.2, 0.95, 3.0, 1.75), 0.7);
  d = union(d, ellipsoid(x, y, z, 7.2, -3.4, -0.6, 0.8, 0.95, 0.85), 0.8);
  d = carve(d, ellipsoid(x, y, z, 8.5, -0.7, -0.95, 0.75, 1.7, 0.85), 0.4);
  return carve(d, y - NECK_CUT, 1.6); // 頸部底面，邊緣略圓
}

const COARSE_LEVEL = 4; // 估計頭型時使用的較粗網格（2562 個頂點）

/** 正二十面體細分成球面網格（頂點分布均勻，頭頂沒有極點） */
export function icosphere(levels) {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [-1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0, 0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1];
  let faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const norm = (i) => {
    const l = Math.hypot(verts[i], verts[i + 1], verts[i + 2]);
    verts[i] /= l; verts[i + 1] /= l; verts[i + 2] /= l;
  };
  for (let i = 0; i < verts.length; i += 3) norm(i);
  const parents = []; // 細分出的每個頂點由哪兩個頂點取中點
  const stages = [{ count: verts.length / 3, faces }];
  for (let level = 0; level < levels; level++) {
    const cache = new Map();
    const mid = (a, b) => {
      const key = a < b ? a * 1e6 + b : b * 1e6 + a;
      let m = cache.get(key);
      if (m === undefined) {
        m = verts.length / 3;
        for (let k = 0; k < 3; k++) verts.push(verts[a * 3 + k] + verts[b * 3 + k]);
        norm(m * 3);
        parents.push(a, b);
        cache.set(key, m);
      }
      return m;
    };
    const next = [];
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]];
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    faces = next;
    stages.push({ count: verts.length / 3, faces });
  }
  const coarse = stages[Math.min(COARSE_LEVEL, levels)];
  return {
    directions: new Float32Array(verts), index: new Uint32Array(faces), parents: new Uint32Array(parents),
    coarse: { count: coarse.count, index: new Uint32Array(coarse.faces) },
  };
}

/** 從外側沿著方向往中心找表面，回傳距離中心的長度 */
function surfaceRadius(dx, dy, dz) {
  let r = 21;
  for (let i = 0; i < 160 && r > 1; i++) {
    const d = headDistance(dx * r, dy * r, dz * r);
    if (d < 0.004) break;
    r -= d * 0.75;
  }
  return r;
}

/** 產生標準頭型（尚未套用個人比例） */
export function buildBaseHead(levels = 6) {
  const { directions, index, parents, coarse } = icosphere(levels);
  const positions = new Float32Array(directions.length);
  for (let i = 0; i < directions.length; i += 3) {
    const r = surfaceRadius(directions[i], directions[i + 1], directions[i + 2]);
    for (let k = 0; k < 3; k++) positions[i + k] = directions[i + k] * r;
  }
  relax(positions, index, 3);
  return { positions, index, parents, coarse };
}

/** 往相鄰頂點的平均位置移動一點，消除耳朵、鼻翼、頸部邊緣的鋸齒 */
function relax(positions, index, rounds) {
  const sum = new Float32Array(positions.length);
  const n = new Uint8Array(positions.length / 3);
  for (let round = 0; round < rounds; round++) {
    sum.fill(0);
    n.fill(0);
    for (let i = 0; i < index.length; i++) { // 每條邊由兩側三角形各走一次，方向相反
      const a = index[i], b = index[i % 3 === 2 ? i - 2 : i + 1];
      for (let k = 0; k < 3; k++) sum[a * 3 + k] += positions[b * 3 + k];
      n[a]++;
    }
    for (let i = 0; i < positions.length; i++) positions[i] += (sum[i] / n[Math.floor(i / 3)] - positions[i]) * 0.5;
  }
}

/** 頭寬、頭長、下顎寬的比例；沒有依照片自動調整時使用 */
export const DEFAULT_SHAPE = Object.freeze({ width: 1, length: 1, jaw: 1 });
export const SHAPE_LIMITS = Object.freeze({ width: [0.85, 1.2], length: [0.85, 1.2], jaw: [0.8, 1.2] });

export function applyShape(base, shape, out = new Float32Array(base.length)) {
  for (let i = 0; i < base.length; i += 3) {
    const y = base[i + 1];
    const t = clamp((-2 - y) / 6, 0, 1) * clamp((y + 15) / 3, 0, 1); // 只影響下半臉，頸部不變
    const jaw = 1 + (shape.jaw - 1) * t * t * (3 - 2 * t);
    out[i] = base[i] * shape.width * jaw;
    out[i + 1] = y;
    out[i + 2] = base[i + 2] * shape.length;
  }
  return out;
}

export function computeNormals(positions, index, out = new Float32Array(positions.length)) {
  out.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { out[v] += nx; out[v + 1] += ny; out[v + 2] += nz; }
  }
  return out;
}

/**
 * 混合照片用的平滑法線：把頭看成「上方圓頂＋下方圓柱」，
 * 避免鼻子、耳朵等小起伏造成照片接縫雜亂。
 */
export function blendNormals(base) {
  const out = new Float32Array(base.length);
  for (let i = 0; i < base.length; i += 3) {
    const nx = base[i] / 56;
    const ny = Math.max(0, base[i + 1] - 1.5) / 85;
    const nz = (base[i + 2] + 0.9) / 86;
    const l = Math.hypot(nx, ny, nz) || 1;
    out[i] = nx / l; out[i + 1] = ny / l; out[i + 2] = nz / l;
  }
  return out;
}
