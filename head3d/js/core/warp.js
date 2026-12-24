/**
 * warp.js — 平面座標的對位計算（純數學，不依賴 DOM）
 *
 * fitAffine：最小平方仿射（平移、旋轉、兩軸縮放、傾斜），用來估計頭型比例。
 * fitWarp：薄板樣條（thin-plate spline），讓每個標記都落在指定位置，標記之間平滑變化。
 */

/** 高斯消去法解 A·X = B；B 可有多欄。無解時回傳 null */
export function solve(A, B) {
  const n = A.length;
  const m = A.map((row, i) => [...row, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-9) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k < m[r].length; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row.slice(n).map((v) => v / row[i]));
}

/** 回傳 [[ax, ay], [bx, by], [tx, ty]]：out = a·x + b·y + t；點共線時回傳 null */
export function fitAffine(src, dst) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const B = [[0, 0], [0, 0], [0, 0]];
  src.forEach((p, i) => {
    const v = [p[0], p[1], 1];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) A[r][c] += v[r] * v[c];
      B[r][0] += v[r] * dst[i][0];
      B[r][1] += v[r] * dst[i][1];
    }
  });
  return solve(A, B);
}

const S = 0.1; // 模型座標先縮小，計算較穩定
const kernel = (r2) => (r2 < 1e-12 ? 0 : 0.5 * r2 * Math.log(r2));

/**
 * @param {number[][]} src 模型平面座標
 * @param {number[][]} dst 照片像素座標
 * @returns {((x:number, y:number) => [number, number]) | null}
 */
export function fitWarp(src, dst) {
  const n = src.length;
  const p = src.map(([x, y]) => [x * S, y * S]);
  const A = Array.from({ length: n + 3 }, () => new Array(n + 3).fill(0));
  const B = Array.from({ length: n + 3 }, (_, i) => (i < n ? [...dst[i]] : [0, 0]));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = kernel((p[i][0] - p[j][0]) ** 2 + (p[i][1] - p[j][1]) ** 2);
    const v = [p[i][0], p[i][1], 1];
    for (let k = 0; k < 3; k++) A[i][n + k] = A[n + k][i] = v[k];
  }
  const w = solve(A, B);
  if (!w) return null;
  const [a, b, t] = w.slice(n);
  return (x, y) => {
    const u = x * S, v = y * S;
    let ox = a[0] * u + b[0] * v + t[0];
    let oy = a[1] * u + b[1] * v + t[1];
    for (let i = 0; i < n; i++) {
      const k = kernel((u - p[i][0]) ** 2 + (v - p[i][1]) ** 2);
      ox += w[i][0] * k;
      oy += w[i][1] * k;
    }
    return [ox, oy];
  };
}

/** 整組標記一起移動、縮放、旋轉（以重心或指定的點為中心） */
export function transformPoints(points, { dx = 0, dy = 0, scale = 1, rotate = 0, center } = {}) {
  const c = center || [0, 1].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
  const cos = Math.cos(rotate) * scale, sin = Math.sin(rotate) * scale;
  return points.map(([x, y]) => {
    const px = x - c[0], py = y - c[1];
    return [c[0] + px * cos - py * sin + dx, c[1] + px * sin + py * cos + dy];
  });
}
