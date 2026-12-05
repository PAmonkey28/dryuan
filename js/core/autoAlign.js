/**
 * autoAlign.js — 由臉部特徵點計算自動對齊（純數學，不依賴 DOM）
 *
 * 輸入每張照片的三個特徵點（影像像素座標）：
 *   pupilL / pupilR：兩眼瞳孔（影像左側／右側）    nose：鼻尖
 *
 * 計算步驟：
 *  1. 旋轉：術前照片使「瞳孔連線」水平（可關閉）；術後照片旋轉到與術前相同的瞳孔連線角度。
 *  2. 縮放：讓兩張照片在畫面上的「瞳孔距離」與「瞳孔中點→鼻尖距離」一致
 *     （兩個比例取幾何平均；兩者差異大時代表頭部角度或表情不同，會提出警告）。
 *  3. 位置：術後照片的瞳孔中點移到與術前相同的相對位置。
 *
 * 只使用「相似變換」（平移、等比縮放、旋轉），絕不變形影像，符合臨床照片真實性。
 */
import { applyMatrix, baseScale, clamp, MAX_ZOOM, MIN_ZOOM, mapPointBetweenCells, normalizeAngle, photoMatrix } from './geometry.js';

const deg = (rad) => (rad * 180) / Math.PI;
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** 影像像素座標（左上原點）→ 以影像中心為原點 */
function centered(p, img) {
  return { x: p.x - img.width / 2, y: p.y - img.height / 2 };
}

/** 計算 pan，讓影像點 p（中心原點座標）落在畫布上的 target */
export function placePoint(t, p, target, cell, img, fit) {
  const base = baseScale(img.width, img.height, cell.w, cell.h, fit);
  const s = base * t.zoom;
  const r = (t.rotation * Math.PI) / 180;
  const rx = s * (Math.cos(r) * p.x - Math.sin(r) * p.y);
  const ry = s * (Math.sin(r) * p.x + Math.cos(r) * p.y);
  return {
    ...t,
    panX: (target.x - (cell.x + cell.w / 2) - rx) / base,
    panY: (target.y - (cell.y + cell.h / 2) - ry) / base,
  };
}

/** 照片特徵量測：瞳孔連線角度、瞳孔距離、瞳孔中點到鼻尖距離、鼻尖左右偏移比例 */
export function measureFace(f) {
  const ipd = dist(f.pupilL, f.pupilR);
  const m = mid(f.pupilL, f.pupilR);
  const angle = deg(Math.atan2(f.pupilR.y - f.pupilL.y, f.pupilR.x - f.pupilL.x));
  // 鼻尖在「瞳孔連線方向」上的偏移，除以瞳孔距離：正面照約為 0，轉頭時變大
  const ux = (f.pupilR.x - f.pupilL.x) / ipd;
  const uy = (f.pupilR.y - f.pupilL.y) / ipd;
  const noseOffset = ((f.nose.x - m.x) * ux + (f.nose.y - m.y) * uy) / ipd;
  return { ipd, mid: m, angle, eyeNose: dist(m, f.nose), noseOffset };
}

/**
 * @param {object} p
 * @param {object} p.state       App 狀態（使用 photos、fit）
 * @param {object} p.layout      computeLayout() 的結果（使用 cells）
 * @param {object} p.images      { before:{width,height}, after:{width,height} }
 * @param {object} p.faces       { before:{pupilL,pupilR,nose,pose?}, after:{...} }
 * @param {boolean} [p.level=true] 是否將術前照片的瞳孔連線校正為水平
 * @returns {{ before:object, after:object, report:object }} 新的照片變換與報告
 */
export function computeAutoAlign({ state, layout, images, faces, level = true }) {
  const fit = state.fit;
  const cB = layout.cells.before;
  const cA = layout.cells.after;
  const iB = images.before;
  const iA = images.after;
  const mB = measureFace(faces.before);
  const mA = measureFace(faces.after);
  if (mB.ipd < 2 || mA.ipd < 2) throw new Error('瞳孔距離過小，無法對齊');

  // 1. 術前：瞳孔連線水平，且瞳孔中點留在畫面上原來的位置
  let tB = { ...state.photos.before };
  const midB = centered(mB.mid, iB);
  const screenMidOld = applyMatrix(photoMatrix(cB, iB, tB, fit), midB.x, midB.y);
  if (level) {
    tB = { ...tB, rotation: normalizeAngle(-mB.angle) };
    tB = placePoint(tB, midB, screenMidOld, cB, iB, fit);
  }
  const screenAngle = mB.angle + tB.rotation; // 術前瞳孔連線在畫面上的角度
  const screenMidB = applyMatrix(photoMatrix(cB, iB, tB, fit), midB.x, midB.y);

  // 2. 術後：旋轉到相同角度，並依瞳孔距離與眼鼻距離計算縮放
  const baseB = baseScale(iB.width, iB.height, cB.w, cB.h, fit);
  const baseA = baseScale(iA.width, iA.height, cA.w, cA.h, fit);
  const ipdRatio = (mB.ipd * baseB * tB.zoom) / (mA.ipd * baseA);
  const eyeNoseRatio = mB.eyeNose > 1 && mA.eyeNose > 1 ? (mB.eyeNose * baseB * tB.zoom) / (mA.eyeNose * baseA) : ipdRatio;
  const zoomA = clamp(Math.sqrt(ipdRatio * eyeNoseRatio), MIN_ZOOM, MAX_ZOOM);
  let tA = { ...state.photos.after, rotation: normalizeAngle(screenAngle - mA.angle), zoom: zoomA };

  // 3. 術後瞳孔中點移到術前的相對位置
  const target = mapPointBetweenCells(screenMidB.x, screenMidB.y, cB, cA);
  tA = placePoint(tA, centered(mA.mid, iA), target, cA, iA, fit);

  // 報告與警告
  const warnings = [];
  const scaleMismatch = Math.abs(ipdRatio / eyeNoseRatio - 1);
  if (scaleMismatch > 0.08) {
    warnings.push(`瞳孔距離與眼鼻距離的比例相差 ${(scaleMismatch * 100).toFixed(0)}%：兩張照片的頭部角度（抬頭／低頭、轉頭）或表情可能不一致。`);
  }
  const offsetDiff = Math.abs(mB.noseOffset - mA.noseOffset);
  if (offsetDiff > 0.06) warnings.push('鼻尖相對雙眼的位置不同：兩張照片左右轉頭的角度可能不一致。');
  const pB = faces.before.pose;
  const pA = faces.after.pose;
  if (pB && pA) {
    const dy = Math.abs(pB.yaw - pA.yaw);
    const dp = Math.abs(pB.pitch - pA.pitch);
    if (dy > 5) warnings.push(`估計左右轉頭角度相差約 ${dy.toFixed(0)}°。`);
    if (dp > 5) warnings.push(`估計抬頭／低頭角度相差約 ${dp.toFixed(0)}°。`);
    if (Math.max(Math.abs(pB.yaw), Math.abs(pA.yaw)) > 30) warnings.push('偵測到接近側面的照片，自動對齊（依雙眼）可能不準確，請手動確認。');
  }
  return {
    before: tB,
    after: tA,
    report: {
      rotationBefore: tB.rotation,
      rotationAfter: tA.rotation,
      zoomAfter: zoomA,
      ipdRatio,
      eyeNoseRatio,
      scaleMismatch,
      warnings,
    },
  };
}

/** 驗證用：特徵點經變換後在畫布上的位置 */
export function screenPoints(face, img, cell, t, fit) {
  const m = photoMatrix(cell, img, t, fit);
  const map = (p) => {
    const c = centered(p, img);
    return applyMatrix(m, c.x, c.y);
  };
  return { pupilL: map(face.pupilL), pupilR: map(face.pupilR), nose: map(face.nose) };
}

/**
 * 兩點手動對齊：使用者在兩張照片上各標記兩個相同的固定標記（例如髮旋中心與一顆痣）。
 * 術前照片不動；術後照片旋轉、縮放、移動，使兩個標記落在與術前相同的相對位置。
 * 適用於 AI 偵測不到臉的照片（頭頂、身體部位）。
 * @param {object} p.points { before:[{x,y},{x,y}], after:[{x,y},{x,y}] } 影像像素座標
 */
export function computeTwoPointAlign({ state, layout, images, points }) {
  const fit = state.fit;
  const cB = layout.cells.before;
  const cA = layout.cells.after;
  const iB = images.before;
  const iA = images.after;
  const [b1, b2] = points.before;
  const [a1, a2] = points.after;
  const dB = dist(b1, b2);
  const dA = dist(a1, a2);
  const minB = Math.max(iB.width, iB.height) * 0.02;
  const minA = Math.max(iA.width, iA.height) * 0.02;
  if (dB < minB || dA < minA) throw new Error('兩個標記點距離太近，請選擇相距較遠的兩個標記');
  const tB = state.photos.before;
  const angB = deg(Math.atan2(b2.y - b1.y, b2.x - b1.x));
  const angA = deg(Math.atan2(a2.y - a1.y, a2.x - a1.x));
  const baseB = baseScale(iB.width, iB.height, cB.w, cB.h, fit);
  const baseA = baseScale(iA.width, iA.height, cA.w, cA.h, fit);
  const zoom = clamp((dB * baseB * tB.zoom) / (dA * baseA), MIN_ZOOM, MAX_ZOOM);
  let tA = { ...state.photos.after, rotation: normalizeAngle(angB + tB.rotation - angA), zoom };
  const midB = centered(mid(b1, b2), iB);
  const screenMidB = applyMatrix(photoMatrix(cB, iB, tB, fit), midB.x, midB.y);
  const target = mapPointBetweenCells(screenMidB.x, screenMidB.y, cB, cA);
  tA = placePoint(tA, centered(mid(a1, a2), iA), target, cA, iA, fit);
  return { after: tA, report: { rotationAfter: tA.rotation, zoomAfter: zoom, distanceRatio: dB / dA } };
}
