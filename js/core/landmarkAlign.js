/**
 * landmarkAlign.js — 依「部位」選擇特徵點的對齊（純數學，不依賴 DOM）
 *
 * 核心想法：對齊應該以「這次治療不會改變的結構」為基準。
 *   雙眼皮手術不該拿眼瞼當基準、髮際線植髮不該拿髮際線當基準。
 * 因此把臉部特徵點分成幾組，每種臨床用途（preset）預設使用其中穩定的幾組，使用者可以增減。
 *
 * 計算：最小平方相似變換（只有平移、等比縮放、旋轉；不變形）。
 *   把 2D 點當成複數，術後點 a_i、目標點 b_i（各自減去重心）：
 *     z = Σ conj(a_i)·b_i ÷ Σ |a_i|²     → 縮放 = |z|，旋轉 = arg(z)
 *   點數 ≥ 2 即可；點越多，單一點的偵測誤差影響越小。
 *
 * 對齊後回報每一組的「殘差」（對不上的程度，以瞳孔距離的百分比表示）：
 *   殘差大的組別代表該部位在兩張照片中的相對位置不同——可能是表情、頭部角度，或是治療本身的改變。
 */
import { applyMatrix, baseScale, clamp, MAX_ZOOM, MIN_ZOOM, mapPointBetweenCells, normalizeAngle, photoMatrix } from './geometry.js';

/** 特徵點分組（編號為 MediaPipe Face Landmarker 478 點模型） */
export const GROUPS = {
  iris: { label: '瞳孔', ids: [468, 473], note: '視線方向相同時最穩定' },
  outerCanthus: { label: '外眼角', ids: [33, 263], note: '開眼尾手術會改變' },
  innerCanthus: { label: '內眼角', ids: [133, 362], note: '開眼頭手術會改變' },
  nasion: { label: '鼻根', ids: [168, 6], note: '骨性結構，最不受表情影響' },
  nose: { label: '鼻部', ids: [1, 2, 129, 358], note: '鼻尖、鼻基底、鼻翼；隆鼻或鼻翼手術會改變' },
  brows: { label: '眉毛', ids: [105, 334, 107, 336], note: '隨表情移動（抬眉、皺眉），肉毒或提眉會改變' },
  sides: { label: '臉側輪廓', ids: [234, 454], note: '接近耳前；轉頭時不穩定。模型沒有耳朵特徵點' },
  lower: { label: '嘴角與下巴', ids: [61, 291, 152], note: '隨表情與咬合移動；下巴手術、臉部抽脂會改變' },
};
export const GROUP_KEYS = Object.keys(GROUPS);
export const ALL_IDS = [...new Set(GROUP_KEYS.flatMap((g) => GROUPS[g].ids))];

/** 臨床用途 → 預設使用的組別與說明 */
export const PRESETS = {
  general: {
    label: '一般臉部',
    groups: ['iris', 'outerCanthus', 'innerCanthus', 'nasion', 'nose'],
    note: '以眼睛、鼻根、鼻部對齊；不使用會隨表情移動的眉毛、嘴角與下巴。',
  },
  eyelid: {
    label: '雙眼皮',
    groups: ['iris', 'outerCanthus', 'innerCanthus', 'nasion', 'nose'],
    note: '以瞳孔、眼角、鼻根、鼻部對齊，不使用眼瞼本身。若手術合併開眼頭或開眼尾，請取消對應的眼角。',
  },
  eyebag: {
    label: '眼袋',
    groups: ['iris', 'outerCanthus', 'innerCanthus', 'nasion'],
    note: '以瞳孔、內外眼角、鼻根對齊。若合併外眥固定（canthopexy），請取消外眼角。',
  },
  hairlineF: {
    label: '女性髮際線',
    groups: ['iris', 'outerCanthus', 'innerCanthus', 'nasion', 'nose'],
    note: '以眼睛、鼻根、鼻部對齊，不使用額頭與髮際線。眉毛會隨表情移動，預設不用；兩張表情一致時可加入。',
  },
  hairlineM: {
    label: '男性前額',
    groups: ['iris', 'outerCanthus', 'innerCanthus', 'nasion', 'nose', 'sides'],
    note: '加入臉側輪廓以穩定臉寬。此模型沒有耳朵特徵點；兩張轉頭角度不同時請取消臉側輪廓。',
  },
};
export const PRESET_KEYS = Object.keys(PRESETS);

/** 不適用臉部自動對齊的部位：說明替代做法 */
export const MANUAL_ONLY = {
  vertex: '頭頂沒有臉部特徵，且頭髮本身是治療後會改變的結構。請固定拍攝角度並使用定位標記，以「頭髮」分頁的手動標記點對齊。',
  body: '抽脂等身體照片請固定姿勢，以解剖標記（肚臍、痣、髂前上棘）用手動標記點對齊；拍攝時放置比例尺可檢查縮放是否合理。',
};

const centroid = (pts) => {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
};

/**
 * 最小平方相似變換：找出 s、θ、t，使 s·R(θ)·a_i + t 最接近 b_i。
 * @returns {{scale:number, rotation:number(度), tx:number, ty:number, map:(p)=>{x,y}}}
 */
export function fitSimilarity(a, b) {
  if (a.length !== b.length || a.length < 2) throw new Error('至少需要兩組對應點');
  const ca = centroid(a);
  const cb = centroid(b);
  let re = 0;
  let im = 0;
  let den = 0;
  for (let i = 0; i < a.length; i++) {
    const ax = a[i].x - ca.x;
    const ay = a[i].y - ca.y;
    const bx = b[i].x - cb.x;
    const by = b[i].y - cb.y;
    re += ax * bx + ay * by; // conj(a)·b 的實部
    im += ax * by - ay * bx; // 虛部
    den += ax * ax + ay * ay;
  }
  if (den < 1e-9) throw new Error('標記點幾乎重疊，無法計算');
  const scale = Math.hypot(re, im) / den;
  if (scale < 1e-9) throw new Error('標記點無法對應');
  const rot = Math.atan2(im, re);
  const cos = Math.cos(rot) * scale;
  const sin = Math.sin(rot) * scale;
  const tx = cb.x - (cos * ca.x - sin * ca.y);
  const ty = cb.y - (sin * ca.x + cos * ca.y);
  return {
    scale,
    rotation: (rot * 180) / Math.PI,
    tx,
    ty,
    map: (p) => ({ x: cos * p.x - sin * p.y + tx, y: sin * p.x + cos * p.y + ty }),
  };
}

const center = (p, img) => ({ x: p.x - img.width / 2, y: p.y - img.height / 2 });

/** 由「影像中心座標 → 畫布」的相似變換，換算成本 App 的 zoom / rotation / pan */
function toTransform(fit, cell, img, fitMode, prev) {
  const base = baseScale(img.width, img.height, cell.w, cell.h, fitMode);
  return {
    ...prev,
    zoom: clamp(fit.scale / base, MIN_ZOOM, MAX_ZOOM),
    rotation: normalizeAngle(fit.rotation),
    panX: (fit.tx - (cell.x + cell.w / 2)) / base,
    panY: (fit.ty - (cell.y + cell.h / 2)) / base,
  };
}

/**
 * 以多個對應點對齊：術後照片移動到術前照片的位置（術前不動）。
 * @param {object} p
 * @param {Array<{x,y}>} p.before 術前照片上的點（影像像素）
 * @param {Array<{x,y}>} p.after  術後照片上相同順序的點
 * @returns {{after:object, residuals:number[], fit:object}} residuals 為各點對齊後的距離（畫布像素）
 */
export function alignPoints({ state, layout, images, before, after, beforeTransform = state.photos.before }) {
  const fitMode = state.fit;
  const cB = layout.cells.before;
  const cA = layout.cells.after;
  const mB = photoMatrix(cB, images.before, beforeTransform, fitMode);
  const targets = before.map((p) => {
    const c = center(p, images.before);
    const s = applyMatrix(mB, c.x, c.y);
    return mapPointBetweenCells(s.x, s.y, cB, cA);
  });
  const src = after.map((p) => center(p, images.after));
  const fit = fitSimilarity(src, targets);
  const tA = toTransform(fit, cA, images.after, fitMode, state.photos.after);
  const residuals = src.map((p, i) => {
    const q = fit.map(p);
    return Math.hypot(q.x - targets[i].x, q.y - targets[i].y);
  });
  return { after: tA, residuals, fit, targets };
}

const rms = (list) => (list.length ? Math.sqrt(list.reduce((s, v) => s + v * v, 0) / list.length) : 0);

/**
 * 依選定的特徵點組別自動對齊。
 * @param {object} p
 * @param {object} p.faces  { before:{points:{[id]:{x,y}}, pose?}, after:{…} }
 * @param {string[]} p.groups 使用的組別
 * @param {boolean} [p.level] 是否先把術前照片的瞳孔連線校正為水平
 */
export function computeLandmarkAlign({ state, layout, images, faces, groups, level = true }) {
  const used = groups.filter((g) => GROUPS[g]);
  const ids = [...new Set(used.flatMap((g) => GROUPS[g].ids))].filter((id) => faces.before.points[id] && faces.after.points[id]);
  if (ids.length < 2) throw new Error('請至少選擇一組特徵點');

  // 術前：瞳孔連線校正為水平（繞瞳孔中點旋轉，中點在畫面上的位置不變）
  let tB = { ...state.photos.before };
  const fitMode = state.fit;
  const cB = layout.cells.before;
  const [iL, iR] = GROUPS.iris.ids.map((id) => faces.before.points[id]);
  let ipdScreen = null;
  if (iL && iR) {
    const [l, r] = iL.x <= iR.x ? [iL, iR] : [iR, iL];
    if (level) {
      const ang = (Math.atan2(r.y - l.y, r.x - l.x) * 180) / Math.PI;
      const midImg = center({ x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 }, images.before);
      const keep = applyMatrix(photoMatrix(cB, images.before, tB, fitMode), midImg.x, midImg.y);
      tB = { ...tB, rotation: normalizeAngle(-ang) };
      const base = baseScale(images.before.width, images.before.height, cB.w, cB.h, fitMode);
      const s = base * tB.zoom;
      const rad = (tB.rotation * Math.PI) / 180;
      tB.panX = (keep.x - (cB.x + cB.w / 2) - s * (Math.cos(rad) * midImg.x - Math.sin(rad) * midImg.y)) / base;
      tB.panY = (keep.y - (cB.y + cB.h / 2) - s * (Math.sin(rad) * midImg.x + Math.cos(rad) * midImg.y)) / base;
    }
    const base = baseScale(images.before.width, images.before.height, cB.w, cB.h, fitMode);
    ipdScreen = Math.hypot(r.x - l.x, r.y - l.y) * base * tB.zoom;
  }

  const pick = (face, list) => list.map((id) => face.points[id]);
  const r = alignPoints({ state, layout, images, before: pick(faces.before, ids), after: pick(faces.after, ids), beforeTransform: tB });

  // 各組殘差（包含未使用的組別，作為參考），以瞳孔距離的百分比表示
  const unit = ipdScreen || Math.hypot(layout.cells.before.w, layout.cells.before.h) * 0.2;
  const mB = photoMatrix(cB, images.before, tB, fitMode);
  const cA = layout.cells.after;
  const groupResiduals = {};
  for (const g of GROUP_KEYS) {
    const d = [];
    for (const id of GROUPS[g].ids) {
      const pb = faces.before.points[id];
      const pa = faces.after.points[id];
      if (!pb || !pa) continue;
      const cb = center(pb, images.before);
      const sb = applyMatrix(mB, cb.x, cb.y);
      const t = mapPointBetweenCells(sb.x, sb.y, cB, cA);
      const q = r.fit.map(center(pa, images.after));
      d.push(Math.hypot(q.x - t.x, q.y - t.y));
    }
    if (d.length) groupResiduals[g] = { rms: rms(d) / unit, used: used.includes(g) };
  }
  const overall = rms(r.residuals) / unit;

  const warnings = [];
  // 平面上的特徵點殘差對轉頭並不敏感（轉頭 28° 也只產生約 4%），所以門檻設得低；轉頭主要靠下方的頭部姿勢估計
  if (overall > 0.025) warnings.push(`所選特徵點的整體偏差為瞳孔距離的 ${(overall * 100).toFixed(1)}%：兩張照片的頭部角度、表情或拍攝距離可能不同。`);
  for (const g of used) {
    const gr = groupResiduals[g];
    if (gr && gr.rms > 0.035 && gr.rms > overall * 1.3) {
      warnings.push(`「${GROUPS[g].label}」偏差較大（${(gr.rms * 100).toFixed(1)}%）。${GROUPS[g].note}；若這是治療改變的部位，請取消這一組後重新對齊。`);
    }
  }
  const pB = faces.before.pose;
  const pA = faces.after.pose;
  if (pB && pA) {
    const dy = Math.abs(pB.yaw - pA.yaw);
    const dp = Math.abs(pB.pitch - pA.pitch);
    if (dy > 5) warnings.push(`估計左右轉頭角度相差約 ${dy.toFixed(0)}°。`);
    if (dp > 5) warnings.push(`估計抬頭／低頭角度相差約 ${dp.toFixed(0)}°。`);
    if (Math.max(Math.abs(pB.yaw), Math.abs(pA.yaw)) > 30) warnings.push('偵測到接近側面的照片，臉部特徵點可能不準確，請手動確認。');
  }
  return {
    before: tB,
    after: r.after,
    report: {
      usedGroups: used,
      pointCount: ids.length,
      rotationBefore: tB.rotation,
      rotationAfter: r.after.rotation,
      zoomAfter: r.after.zoom,
      overall,
      groupResiduals,
      warnings,
    },
  };
}
