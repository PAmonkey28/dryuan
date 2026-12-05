/**
 * hairAnalysis.js — 「可見頭皮比例」分析（純函式，不依賴 DOM，可單元測試）
 *
 * 做法：在兩張已對齊照片的「同一個區域」中，把每個像素依亮度分成頭皮（較亮）與頭髮（較暗）。
 *   可見頭皮比例 ＝ 區域內被判定為頭皮的像素 ÷ 有效比較區域的像素
 *
 * 原則（為了不製造假的差異）：
 *  - 兩張照片使用「同一個」亮度門檻，不分別最佳化。
 *  - 分析使用原始像素亮度，與畫面上的顯示濾鏡無關。
 *  - 不對任何一張照片做亮度均衡化；亮度差異只用來「提出警告」。
 *  - 人工修正（標為頭皮／頭髮）與排除區域都保留紀錄，可追溯。
 *
 * 這是「待驗證的影像指標」，不是毛髮密度：髮長、髮流、分線、梳理、光線都會影響它。
 */

// 修正圖層的值
export const C_NONE = 0; // 依門檻自動判定
export const C_SCALP = 1; // 人工標為頭皮
export const C_HAIR = 2; // 人工標為頭髮

export const GLARE_LEVEL = 250; // 亮度 ≥ 此值視為過曝／反光

/** RGBA → 亮度（Rec. 601，0–255 整數） */
export function luminanceFromRGBA(rgba) {
  const n = rgba.length >> 2;
  const out = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114 + 500) / 1000;
  }
  return out;
}

/** 區域形狀遮罩：1 = 在區域內。shape = 'rect' | 'ellipse' */
export function shapeMask(w, h, shape) {
  const m = new Uint8Array(w * h);
  if (shape !== 'ellipse') return m.fill(1);
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5 - cy) / cy;
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx) / cx;
      if (dx * dx + dy * dy <= 1) m[y * w + x] = 1;
    }
  }
  return m;
}

export function histogram(lum, valid) {
  const h = new Uint32Array(256);
  for (let i = 0; i < lum.length; i++) if (!valid || valid[i]) h[lum[i]]++;
  return h;
}

/**
 * Otsu 門檻（最大化兩群之間的變異）。回傳門檻 t：亮度 > t 為頭皮。
 * separability（0–1）＝ 群間變異 ÷ 總變異；越低代表頭髮與頭皮的亮度越分不開。
 */
export function otsu(hist) {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    sum += i * hist[i];
  }
  if (!total) return { threshold: 128, separability: 0 };
  const mean = sum / total;
  let varT = 0;
  for (let i = 0; i < 256; i++) varT += hist[i] * (i - mean) * (i - mean);
  let wB = 0;
  let sumB = 0;
  let best = -1;
  let first = 128;
  let last = 128;
  for (let t = 0; t < 255; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    // 兩群之間若有一段沒有像素的亮度範圍，這段範圍內的門檻分數都相同：
    // 取這段「平台」的中點，讓門檻離兩群都最遠（結果最不敏感）
    if (between > best * (1 + 1e-12)) {
      best = between;
      first = t;
      last = t;
    } else if (between >= best * (1 - 1e-12)) {
      last = t;
    }
  }
  const threshold = Math.round((first + last) / 2);
  return { threshold, separability: varT > 0 ? best / (total * varT) : 0 };
}

/** 兩張照片的直方圖合併後計算「共用」門檻建議值 */
export function suggestSharedThreshold(lumB, lumA, valid) {
  const hb = histogram(lumB, valid);
  const ha = histogram(lumA, valid);
  const pooled = new Uint32Array(256);
  for (let i = 0; i < 256; i++) pooled[i] = hb[i] + ha[i];
  return otsu(pooled);
}

/**
 * 計算單張照片的頭皮像素。
 * @param {Uint8Array} lum   亮度
 * @param {Uint8Array} valid 有效比較區域（1 = 計入；形狀外或被排除的為 0）
 * @param {Uint8Array|null} corr 人工修正圖層（C_NONE / C_SCALP / C_HAIR）
 * @param {number} threshold 亮度 > threshold 視為頭皮
 */
export function countScalp(lum, valid, corr, threshold) {
  let validN = 0;
  let scalp = 0;
  let corrected = 0;
  for (let i = 0; i < lum.length; i++) {
    if (!valid[i]) continue;
    validN++;
    const c = corr ? corr[i] : C_NONE;
    const auto = lum[i] > threshold;
    const isScalp = c === C_SCALP ? true : c === C_HAIR ? false : auto;
    if (isScalp) scalp++;
    if (c !== C_NONE && isScalp !== auto) corrected++;
  }
  return { valid: validN, scalp, ratio: validN ? scalp / validN : 0, corrected, correctedRatio: validN ? corrected / validN : 0 };
}

/**
 * 影像品質量測：平均亮度、過曝比例、清晰度（Laplacian 變異數），
 * 以及「頭皮像素本身」與「頭髮像素本身」的平均亮度（用來分辨曝光差異與真正的覆蓋差異）。
 */
export function qualityMetrics(lum, w, h, valid, threshold = 128) {
  let n = 0;
  let sum = 0;
  let glare = 0;
  let sN = 0;
  let sSum = 0;
  let hN = 0;
  let hSum = 0;
  for (let i = 0; i < lum.length; i++) {
    if (!valid[i]) continue;
    n++;
    sum += lum[i];
    if (lum[i] >= GLARE_LEVEL) glare++;
    if (lum[i] > threshold) {
      sN++;
      sSum += lum[i];
    } else {
      hN++;
      hSum += lum[i];
    }
  }
  let ln = 0;
  let ls = 0;
  let ls2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!valid[i]) continue;
      const v = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - w] - lum[i + w];
      ln++;
      ls += v;
      ls2 += v * v;
    }
  }
  const sharp = ln ? ls2 / ln - (ls / ln) * (ls / ln) : 0;
  return {
    mean: n ? sum / n : 0,
    glareRatio: n ? glare / n : 0,
    sharpness: sharp,
    scalpMean: sN ? sSum / sN : null,
    hairMean: hN ? hSum / hN : null,
    scalpShare: n ? sN / n : 0,
  };
}

// 判定「不宜計算變化比例」的標準（保守設定，待以重拍資料校正）
export const LIMITS = {
  toneDiff: 14, // 兩張照片「頭皮像素」或「頭髮像素」各自平均亮度的差（0–255）
  glare: 0.03, // 過曝像素比例
  sharpRatio: 2.5, // 清晰度比值
  separability: 0.6, // 頭髮／頭皮亮度可分離度低於此值：不宜量化
  separabilityWarn: 0.78, // 低於此值：提醒（單峰分布約 0.64–0.75，清楚的雙峰 > 0.85）
  sensitivity: 0.04, // 門檻 ±delta 時「變化量」的變動（比例，0.04 = 4 個百分點）
  ambiguous: 0.15, // 亮度落在門檻 ±delta 內（難以判定）的像素比例
  minValid: 2000, // 有效像素數
};
export const SENS_DELTA = 6; // 敏感度測試：門檻 ±6（0–255）

/**
 * 完整統計。
 * @param {object} p { lumB, lumA, w, h, valid, corrB, corrA, threshold, separability }
 * @returns 兩張的比例、變化（百分點）、門檻敏感度、品質、警告與是否適合量化
 */
export function analyze({ lumB, lumA, w, h, valid, corrB = null, corrA = null, threshold, separability = null }) {
  const b = countScalp(lumB, valid, corrB, threshold);
  const a = countScalp(lumA, valid, corrA, threshold);
  const change = a.ratio - b.ratio;

  const at = (t) => countScalp(lumA, valid, corrA, t).ratio - countScalp(lumB, valid, corrB, t).ratio;
  const lo = at(Math.max(0, threshold - SENS_DELTA));
  const hi = at(Math.min(254, threshold + SENS_DELTA));
  const changeMin = Math.min(lo, hi, change);
  const changeMax = Math.max(lo, hi, change);

  const qB = qualityMetrics(lumB, w, h, valid, threshold);
  const qA = qualityMetrics(lumA, w, h, valid, threshold);
  const sep = separability ?? suggestSharedThreshold(lumB, lumA, valid).separability;

  const warnings = [];
  const blocking = [];
  if (b.valid < LIMITS.minValid) blocking.push('有效比較區域太小，請放大區域或減少排除範圍。');
  // 曝光檢查：頭皮變少會讓「整個區域」變暗，那是真實差異，不能當成曝光問題。
  // 因此比較的是「頭皮像素本身」與「頭髮像素本身」的亮度：覆蓋改變時它們應大致不變，曝光或光線改變時才會一起偏移。
  const enough = (q) => q.scalpShare > 0.02 && q.scalpShare < 0.98;
  if (enough(qB) && enough(qA)) {
    const ds = Math.abs(qB.scalpMean - qA.scalpMean);
    const dh = Math.abs(qB.hairMean - qA.hairMean);
    if (Math.max(ds, dh) > LIMITS.toneDiff) {
      blocking.push(`兩張照片的${ds >= dh ? '頭皮' : '頭髮'}本身亮度相差 ${Math.max(ds, dh).toFixed(0)}（0–255），曝光或光線可能不同，共用門檻不可靠。`);
    }
  }
  for (const [q, name] of [[qB, '療程前'], [qA, '療程後']]) {
    if (q.glareRatio > LIMITS.glare) blocking.push(`${name}照片有 ${(q.glareRatio * 100).toFixed(1)}% 的像素過曝（頭皮反光），請用「排除」筆刷塗掉反光處，或改用無反光的照片。`);
  }
  const sr = Math.max(qB.sharpness, qA.sharpness) / Math.max(1e-6, Math.min(qB.sharpness, qA.sharpness));
  if (sr > LIMITS.sharpRatio) warnings.push(`兩張照片的清晰度相差約 ${sr.toFixed(1)} 倍（對焦、解析度或髮絲粗細不同），細髮絲的判定可能不一致。`);
  if (sep < LIMITS.separability) blocking.push('此區域頭髮與頭皮的亮度對比不足（例如白髮、淺色頭髮或光線平淡），亮度門檻無法可靠區分。');
  else if (sep < LIMITS.separabilityWarn) warnings.push('此區域頭髮與頭皮的亮度對比偏低，請以標色圖層目視確認判定是否合理。');
  // 難以判定的像素：亮度落在門檻附近。比例高代表頭髮與頭皮在這張照片中分不開（即使兩張剛好互相抵消）
  const ambiguous = (lum) => {
    let n = 0;
    let k = 0;
    for (let i = 0; i < lum.length; i++) {
      if (!valid[i]) continue;
      n++;
      if (Math.abs(lum[i] - threshold) <= SENS_DELTA) k++;
    }
    return n ? k / n : 0;
  };
  const ambB = ambiguous(lumB);
  const ambA = ambiguous(lumA);
  if (Math.max(ambB, ambA) > LIMITS.ambiguous) {
    blocking.push(`有 ${(Math.max(ambB, ambA) * 100).toFixed(0)}% 的像素亮度接近門檻，頭髮與頭皮難以區分，比例不可靠。`);
  }
  const spread = changeMax - changeMin;
  if (spread > LIMITS.sensitivity) blocking.push(`門檻 ±${SENS_DELTA} 時，變化量在 ${pts(changeMin)} 到 ${pts(changeMax)} 之間變動，結果對門檻過於敏感。`);
  else if (Math.sign(changeMin) !== Math.sign(changeMax) && Math.abs(change) > 0.002) warnings.push('門檻微調後變化方向會改變，差異可能在誤差範圍內。');

  return {
    threshold,
    before: b,
    after: a,
    change, // 比例差（0.08 = 8 個百分點）
    changeMin,
    changeMax,
    quality: { before: { ...qB, ambiguous: ambB }, after: { ...qA, ambiguous: ambA }, separability: sep },
    warnings,
    blocking,
    quantifiable: blocking.length === 0,
  };
}

/** 比例差 → 「±x.x 個百分點」 */
export function pts(v) {
  const n = v * 100;
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)} 個百分點`;
}

/** 結果的文字敘述（刻意不使用「密度」「髮量」等字眼） */
export function describeChange(r) {
  const d = r.change * 100;
  const dir = Math.abs(d) < 0.05 ? '無明顯變化' : d < 0 ? `下降 ${Math.abs(d).toFixed(1)} 個百分點` : `上升 ${d.toFixed(1)} 個百分點`;
  return `可見頭皮比例：療程前 ${(r.before.ratio * 100).toFixed(1)}% → 療程後 ${(r.after.ratio * 100).toFixed(1)}%（${dir}）`;
}

/* ---------- 修正圖層的壓縮（存入分析紀錄，方便追溯） ---------- */

/** 行程長度編碼：[值, 連續個數, 值, 連續個數, …] */
export function rleEncode(arr) {
  const out = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let n = 1;
    while (i + n < arr.length && arr[i + n] === v) n++;
    out.push(v, n);
    i += n;
  }
  return out;
}

export function rleDecode(rle, length) {
  const out = new Uint8Array(length);
  let i = 0;
  for (let k = 0; k + 1 < rle.length && i < length; k += 2) {
    const n = Math.min(rle[k + 1] | 0, length - i);
    if (n > 0) out.fill(rle[k] & 255, i, i + n);
    i += Math.max(0, n);
  }
  return out;
}

/** 在圖層上畫圓形筆刷（從 (x0,y0) 到 (x1,y1) 的線段），只影響 mask 內的像素。回傳是否有變更 */
export function paintStroke(layer, w, h, x0, y0, x1, y1, radius, value, mask = null) {
  let changed = false;
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, radius / 2)));
  const r2 = radius * radius;
  for (let s = 0; s <= steps; s++) {
    const cx = x0 + ((x1 - x0) * s) / steps;
    const cy = y0 + ((y1 - y0) * s) / steps;
    const xa = Math.max(0, Math.floor(cx - radius));
    const xb = Math.min(w - 1, Math.ceil(cx + radius));
    const ya = Math.max(0, Math.floor(cy - radius));
    const yb = Math.min(h - 1, Math.ceil(cy + radius));
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > r2) continue;
        const i = y * w + x;
        if (mask && !mask[i]) continue;
        if (layer[i] !== value) {
          layer[i] = value;
          changed = true;
        }
      }
    }
  }
  return changed;
}
