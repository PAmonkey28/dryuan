/**
 * fit.js — 依照片標記同時估計「每張照片的相機」與「這個人的頭型」
 *
 * 頭型 = 標準頭型 + 平滑的變形量。變形量以高斯過程迴歸估計：
 *   - 照片有標到的地方貼近照片，沒有資訊的地方平滑過渡回標準頭型；
 *   - 頭部大致左右對稱，所以只有單側照片時，另一側會跟著調整；
 *   - 每個角度只能提供與畫面平行的資訊，深度由其他角度的照片補足。
 * 相機與頭型互相影響，因此輪流估計數次。
 */
import { computeNormals } from './headShape.js';
import { dot, fitCamera, initialPlacement, magnify, NEAR, placement, toView, viewBasis } from './pose.js';
import { VIEW_KEYS, VIEWS } from './views.js';
import { solve } from './warp.js';

/** 量測輪廓時使用的中心（顱骨中心） */
export const CENTER = [0, 3, -0.9];
const BINS = 90;
const ROUNDS = 10;

/* ---------- 高斯過程的先驗：全頭比例、大範圍起伏、局部起伏 ---------- */
const LINEAR = 0.12 ** 2;
const kernel = (d2) => 0.36 * Math.exp(-d2 / 98) + 0.12 * Math.exp(-d2 / 18);
const SYMMETRY = 0.85; // 變形量中左右對稱的比例

/** 兩筆觀測之間的共變異；x 為位置、a 為觀測方向 */
function covariance(x, a, y, b) {
  const dy = (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
  const same = kernel((x[0] - y[0]) ** 2 + dy);
  const mirror = kernel((x[0] + y[0]) ** 2 + dy);
  const d = dot(a, b);
  let v = same * d * (1 - SYMMETRY / 2) + mirror * (d - 2 * a[0] * b[0]) * (SYMMETRY / 2);
  for (let k = 0; k < 3; k++) v += LINEAR * a[k] * b[k] * x[k] * y[k];
  return v;
}

/** @param {Array<{at:number[], axis:number[], value:number, noise:number}>} rows */
export function fitDeformation(rows) {
  if (!rows.length) return () => [0, 0, 0];
  const A = rows.map((p, i) => rows.map((q, j) => covariance(p.at, p.axis, q.at, q.axis) + (i === j ? p.noise ** 2 : 0)));
  const c = solve(A, rows.map((r) => [r.value]));
  if (!c) return () => [0, 0, 0];
  return (x, y, z) => {
    let ox = 0, oy = 0, oz = 0, lx = 0, ly = 0, lz = 0;
    for (let i = 0; i < rows.length; i++) {
      const { at, axis } = rows[i];
      const w = c[i][0];
      const dyz = (y - at[1]) ** 2 + (z - at[2]) ** 2;
      const same = w * (1 - SYMMETRY / 2) * kernel((x - at[0]) ** 2 + dyz);
      const mirror = w * (SYMMETRY / 2) * kernel((x + at[0]) ** 2 + dyz);
      ox += (same - mirror) * axis[0];
      oy += (same + mirror) * axis[1];
      oz += (same + mirror) * axis[2];
      lx += w * axis[0] * at[0];
      ly += w * axis[1] * at[1];
      lz += w * axis[2] * at[2];
    }
    return [ox + LINEAR * lx * x, oy + LINEAR * ly * y, oz + LINEAR * lz * z];
  };
}

/* ---------- 頭上的點與照片上的點如何對應 ---------- */
/** 可當作頭部輪廓的頂點：排除耳朵與頸部 */
export function outlineMask(base, count) {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const x = Math.abs(base[i * 3]), y = base[i * 3 + 1], z = base[i * 3 + 2];
    const ear = x > 6.6 && y > -5.2 && y < 2.9 && z > -4 && z < 1.8;
    out[i] = !ear && y > -11.9 ? 1 : 0;
  }
  return out;
}

/** 從某個角度看，每個方位最外緣的頂點 */
export function outline(positions, mask, basis, near) {
  const [ca, cb] = toView(CENTER, basis, near);
  const best = new Float32Array(BINS).fill(-1);
  const vertex = new Int32Array(BINS).fill(-1);
  const { right: r, down: d, dir: v } = basis;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const g = 1 / (1 - near * (x * v[0] + y * v[1] + z * v[2]));
    const a = (x * r[0] + y * r[1] + z * r[2]) * g - ca, b = (x * d[0] + y * d[1] + z * d[2]) * g - cb;
    const bin = angleBin(a, b), radius = a * a + b * b;
    if (radius > best[bin]) { best[bin] = radius; vertex[bin] = i; }
  }
  return { center: [ca, cb], vertex };
}

function angleBin(a, b) {
  return Math.min(BINS - 1, Math.floor(((Math.atan2(b, a) / Math.PI + 1) / 2) * BINS));
}

/** 某方位（度；0 = 畫面右方、90 = 下方）最外緣的頂點 */
export function outlineAt({ vertex }, degrees) {
  const rad = (degrees * Math.PI) / 180;
  const bin = angleBin(Math.cos(rad), Math.sin(rad));
  for (let k = 0; k < 6; k++) {
    for (const s of [k, -k]) {
      const v = vertex[(bin + s + BINS) % BINS];
      if (v >= 0) return v;
    }
  }
  return -1;
}

const at = (p, v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];

/** 頂點法線在畫面上的方向 */
export function planeNormal(normals, v, basis) {
  const n = at(normals, v);
  const a = dot(n, basis.right), b = dot(n, basis.down), l = Math.hypot(a, b);
  return l > 1e-6 ? [a / l, b / l] : [1, 0];
}

/** 特定範圍內沿畫面方向最突出的頂點，例如頭頂最高點 */
function extreme({ edge, region }, positions, base, count, basis, near) {
  let best = -Infinity, vertex = 0;
  const axis = basis.right.map((v, k) => v * edge[0] + basis.down[k] * edge[1]);
  for (let i = 0; i < count; i++) {
    if (!region(Math.abs(base[i * 3]), base[i * 3 + 1])) continue;
    const p = at(positions, i);
    const s = dot(p, axis) * magnify(p, basis, near);
    if (s > best) { best = s; vertex = i; }
  }
  return vertex;
}

/**
 * 某張照片目前所有的對應點。
 * @returns {Array<{vertex:number, point:number[], photo:number[], normal?:number[], marker?:number}>}
 */
export function matchView(key, view, camera, mesh) {
  const basis = viewBasis(VIEWS[key], camera);
  const out = VIEWS[key].markers.map((m, i) => {
    const vertex = m.edge ? extreme(m, mesh.positions, mesh.base, mesh.surface, basis, camera.near) : mesh.markerVertex[key][i];
    return { vertex, point: at(mesh.positions, vertex), photo: view.points[i], normal: m.edge, marker: i };
  });
  if (view.contour.some(Boolean)) {
    const line = outline(mesh.positions, mesh.mask, basis, camera.near);
    const { toPlane } = placement(camera);
    for (const photo of view.contour) {
      if (!photo) continue;
      const [a, b] = toPlane(...photo);
      const vertex = outlineAt(line, (Math.atan2(b - line.center[1], a - line.center[0]) * 180) / Math.PI);
      if (vertex >= 0) out.push({ vertex, point: at(mesh.positions, vertex), photo, normal: planeNormal(mesh.normals, vertex, basis) });
    }
  }
  return out;
}

/** 對應點在畫面平面上的位置；輪廓點沿輪廓方向以照片為準，避免把照片沿輪廓拉扯 */
export function matchPlane(m, basis, near, toPlane) {
  const q = toView(m.point, basis, near);
  if (!m.normal) return q;
  const o = toPlane(...m.photo);
  const k = (q[0] - o[0]) * m.normal[0] + (q[1] - o[1]) * m.normal[1];
  return [o[0] + m.normal[0] * k, o[1] + m.normal[1] * k];
}

/** 沒有相機時的起點 */
export function startCamera(key, view, mesh) {
  const basis = viewBasis(VIEWS[key], view.pose || view.hint || {});
  const plane = mesh.markerVertex[key].map((v) => toView(at(mesh.positions, v), basis, NEAR));
  return { pitch: 0, yaw: 0, near: NEAR, ...view.hint, ...view.pose, ...initialPlacement(plane, view.points) };
}

/**
 * 供估計使用的較粗網格：前段是細分前的頂點，後面附加各標記對應的頂點。
 * markerVertex 是附加頂點在這個網格中的編號。
 */
export function createFitMesh({ base, coarse, markerVertex }) {
  const extra = [...new Set(Object.values(markerVertex).flat())];
  const ids = [...Array(coarse.count).keys(), ...extra];
  const pick = (source) => Float32Array.from({ length: ids.length * 3 }, (_, i) => source[ids[Math.floor(i / 3)] * 3 + (i % 3)]);
  const mask = new Uint8Array(ids.length);
  mask.set(outlineMask(base, coarse.count));
  const mesh = {
    base: pick(base), count: ids.length, surface: coarse.count, mask, index: coarse.index,
    markerVertex: Object.fromEntries(Object.entries(markerVertex).map(([k, list]) => [k, list.map((v) => coarse.count + extra.indexOf(v))])),
    normals: new Float32Array(ids.length * 3),
    updateNormals() { computeNormals(this.positions, this.index, this.normals); },
    /** 以完整網格目前的位置重設 */
    reset(source) {
      this.start = pick(source);
      this.positions = this.start.slice();
      this.updateNormals();
    },
  };
  mesh.reset(base);
  return mesh;
}

/**
 * @param {object} mesh createFitMesh() 的結果；positions 會被改寫
 * @param {object} views 角度 → { points, contour, pose, camera }
 * @param {boolean} deform 是否讓頭型依照片變形；false 時只估計相機
 * @returns {object} 每個角度的相機
 */
export function fitHead(mesh, views, deform) {
  const keys = VIEW_KEYS.filter((k) => views[k].points);
  const cameras = Object.fromEntries(keys.map((k) => [k, startCamera(k, views[k], mesh)]));
  for (let round = 0; round < (deform ? ROUNDS : 3); round++) {
    const rows = [];
    for (const k of keys) {
      const matches = matchView(k, views[k], cameras[k], mesh);
      cameras[k] = fitCamera(VIEWS[k], matches, cameras[k], { sigma: VIEWS[k].sigma, fixed: !!(views[k].pose || views[k].hint) });
      const basis = viewBasis(VIEWS[k], cameras[k]);
      const { toPlane } = placement(cameras[k]);
      for (const m of matches) {
        const g = magnify(m.point, basis, cameras[k].near);
        const o = toPlane(...m.photo).map((v) => v / g);
        const from = at(mesh.start, m.vertex);
        const axes = m.normal ? [m.normal] : [[1, 0], [0, 1]];
        for (const [a, b] of axes) {
          const axis = basis.right.map((v, i) => v * a + basis.down[i] * b);
          const value = o[0] * a + o[1] * b - dot(axis, from);
          rows.push({ at: from, axis, value: Math.max(-3, Math.min(3, value)), noise: m.marker === undefined ? 0.4 : 0.2 });
        }
      }
    }
    if (!deform) continue;
    const deformation = fitDeformation(rows);
    for (let i = 0; i < mesh.count; i++) {
      const p = at(mesh.start, i);
      const d = deformation(...p);
      for (let c = 0; c < 3; c++) mesh.positions[i * 3 + c] = p[c] + d[c];
    }
    mesh.updateNormals();
  }
  return cameras;
}
