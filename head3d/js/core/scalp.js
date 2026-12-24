/**
 * scalp.js — 頭皮資料：原本有頭髮的範圍、掉髮程度、參考樣板與筆刷
 *
 * hair[i]：第 i 個頂點原本是否屬於有髮區（0–1，邊緣漸層）
 * loss[i]：第 i 個頂點的掉髮程度（0 = 正常，1 = 幾乎無髮）
 * 頭髮生長模擬與植髮設計都可以直接讀取這兩個陣列。
 */
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// 有髮區下緣高度：[方位角（0 = 正前方，180 = 正後方）, y]
const HAIRLINE = [[0, 7.1], [20, 7.3], [34, 7.9], [46, 7.0], [58, 4.6], [66, 1.6], [70, -1.8], [75, -2.2], [79, 2.6],
  [104, 2.6], [111, -1.5], [124, -5.6], [150, -7.8], [180, -8.2]];

export function hairlineHeight(azimuth, offset = 0) {
  let i = 1;
  while (i < HAIRLINE.length - 1 && azimuth > HAIRLINE[i][0]) i++;
  const [a0, y0] = HAIRLINE[i - 1], [a1, y1] = HAIRLINE[i];
  const t = smoothstep(a0, a1, azimuth);
  return y0 + (y1 - y0) * t + offset * (1 - smoothstep(40, 62, azimuth));
}

export function hairRegion(base, offset = 0) {
  const out = new Float32Array(base.length / 3);
  for (let i = 0; i < out.length; i++) {
    const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
    const azimuth = (Math.atan2(Math.abs(x), z + 0.9) * 180) / Math.PI;
    out[i] = smoothstep(-0.45, 0.45, y - hairlineHeight(azimuth, offset));
  }
  return out;
}

/**
 * Hamilton–Norwood 常見型態的示意樣板，只是方便標示的起點。
 * mid／temple：前額中央、兩側額角後退的深度；vertex：頭頂旋渦區半徑；
 * bridge：前後兩區之間的稀疏程度；crown：整個上方都掉髮時，保留頭髮的高度上限
 */
export const TEMPLATES = {
  none: { label: '未標示' },
  II: { label: 'II', mid: 0.2, temple: 2.6 },
  III: { label: 'III', mid: 0.6, temple: 4.6 },
  IIIv: { label: 'III 頭頂型', mid: 0.4, temple: 3.6, vertex: 3.0 },
  IV: { label: 'IV', mid: 2.0, temple: 5.4, vertex: 3.6 },
  V: { label: 'V', mid: 3.6, temple: 6.6, vertex: 4.7, bridge: 0.45 },
  VI: { label: 'VI', mid: 6, temple: 8, vertex: 5.4, bridge: 1, crown: 8.3 },
  VII: { label: 'VII', mid: 8, temple: 10, vertex: 6.5, bridge: 1, crown: 5.4 },
};

const FRONT_Z = 7.6;
const VERTEX = [0, 9.9, -4.8];

export function templateLoss(base, key) {
  const t = TEMPLATES[key];
  const out = new Float32Array(base.length / 3);
  if (!t || key === 'none') return out;
  for (let i = 0; i < out.length; i++) {
    const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
    const ax = Math.abs(x);
    const line = FRONT_Z - t.mid - (t.temple - t.mid) * Math.exp(-(((ax - 4.6) / 1.9) ** 2));
    const front = smoothstep(-0.7, 0.7, z - line) * smoothstep(5.4, 6.6, y);
    let v = front;
    if (t.vertex) {
      const d = Math.hypot(x - VERTEX[0], y - VERTEX[1], z - VERTEX[2]);
      v = Math.max(v, 0.95 * smoothstep(t.vertex + 0.9, t.vertex - 0.9, d));
    }
    if (t.bridge) v = Math.max(v, t.bridge * smoothstep(5.6, 4.2, ax) * smoothstep(8, 9, y));
    if (t.crown) v = Math.max(v, smoothstep(t.crown - 0.6, t.crown + 0.6, y));
    out[i] = v;
  }
  return out;
}

/** 塗抹的程度 */
export const LEVELS = [
  { value: 0.35, label: '輕度稀疏' },
  { value: 0.65, label: '明顯稀疏' },
  { value: 1, label: '幾乎無髮' },
];

/** 一筆塗抹：同一筆重複經過同一處不會越塗越重 */
export class Stroke {
  constructor(loss, target) {
    this.start = Float32Array.from(loss);
    this.cover = new Float32Array(loss.length);
    this.loss = loss;
    this.target = target;
  }

  /** 以表面上的一點為中心塗抹；有任何改變時回傳 true */
  dab(positions, [cx, cy, cz], radius) {
    let changed = false;
    for (let i = 0; i < this.loss.length; i++) {
      const dx = positions[i * 3] - cx, dy = positions[i * 3 + 1] - cy, dz = positions[i * 3 + 2] - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= radius * radius) continue;
      const c = smoothstep(1, 0.6, Math.sqrt(d2) / radius);
      if (c <= this.cover[i]) continue;
      this.cover[i] = c;
      this.loss[i] = this.start[i] + (this.target - this.start[i]) * c;
      changed = true;
    }
    return changed;
  }
}

/** 標示範圍占有髮區的面積比例（示意，用標準頭型估算） */
export function lossShare(positions, index, hair, loss, threshold = 0.2) {
  let total = 0, lost = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    const h = (hair[a] + hair[b] + hair[c]) / 3;
    if (h < 0.01) continue;
    const e = (p, k) => positions[p * 3 + k] - positions[a * 3 + k];
    const [ux, uy, uz, vx, vy, vz] = [e(b, 0), e(b, 1), e(b, 2), e(c, 0), e(c, 1), e(c, 2)];
    const area = 0.5 * h * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    total += area;
    if ((loss[a] + loss[b] + loss[c]) / 3 >= threshold) lost += area;
  }
  return total ? lost / total : 0;
}
