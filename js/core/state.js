/**
 * state.js — App 的設定資料結構與「動作」（純函式）
 *
 * 每個動作接收舊 state，回傳新 state，不直接修改舊物件。
 * 這種寫法讓復原/重做、測試與除錯都很容易。
 */
import { clamp, createPhotoTransform, MAX_ZOOM, MIN_ZOOM, normalizeAngle, normalizeCrop } from './geometry.js';
import { deepClone } from './history.js';

export const PHOTO_KEYS = ['before', 'after'];

export function otherKey(key) {
  return key === 'before' ? 'after' : 'before';
}

export function createPhoto() {
  return { imageId: null, ...createPhotoTransform() };
}

export function createInitialState() {
  return {
    version: 1,
    mode: 'side', // side | stack | slider | overlay
    aspect: '4:5',
    fit: 'contain', // contain = 完整顯示；cover = 填滿格子
    photos: { before: createPhoto(), after: createPhoto() },
    active: 'before', // 目前調整的照片（介面狀態，不列入復原紀錄）
    sync: false,
    slider: { pos: 0.5 },
    overlay: { opacity: 0.5 },
    guides: { grid: false, center: false, lines: [], export: false },
    text: {
      show: true,
      beforeLabel: 'Before',
      afterLabel: 'After',
      beforeDate: '',
      afterDate: '',
      procedure: '',
      followUp: '',
    },
    style: { bg: '#ffffff', gap: 0.015 },
    logo: { imageId: null, position: 'br', size: 0.18 },
    // 分析檢視：兩張照片共用的顯示濾鏡（不影響數值分析）
    view: { gray: false, brightness: 0, contrast: 0, export: false },
    // 頭髮覆蓋分析：比較區域以「格子的相對位置」記錄（兩張照片對齊後即為同一解剖區域）
    hair: { roi: { x: 0.3, y: 0.39, w: 0.4, h: 0.22, shape: 'ellipse' }, showRoi: false, showMask: true, exportMask: false },
  };
}

/** 不列入復原紀錄的欄位 */
export const TRANSIENT_KEYS = ['active'];

function withPhoto(state, key, fn) {
  const s = deepClone(state);
  s.photos[key] = fn(s.photos[key]);
  return s;
}

/** 對照片套用變換；同步模式下另一張照片也一起套用（用於縮放、移動）。 */
export function transformPhotos(state, key, fn, { allowSync = true } = {}) {
  let s = withPhoto(state, key, (p) => ({ ...p, ...fn(p, key) }));
  if (allowSync && state.sync) {
    const o = otherKey(key);
    s = withPhoto(s, o, (p) => ({ ...p, ...fn(p, o) }));
  }
  return s;
}

/** 以格子中心為基準縮放：中心點的內容保持不動，所以 pan 也要乘上同比例。 */
export function zoomAboutCenter(t, newZoom) {
  const z = clamp(newZoom, MIN_ZOOM, MAX_ZOOM);
  const k = z / t.zoom;
  return { zoom: z, panX: t.panX * k, panY: t.panY * k };
}

export function setZoom(state, key, value) {
  const factor = clamp(value, MIN_ZOOM, MAX_ZOOM) / state.photos[key].zoom;
  return transformPhotos(state, key, (p) => zoomAboutCenter(p, p.zoom * factor));
}

/** 以 pan 單位位移（同步模式下兩張一起移動） */
export function nudge(state, key, dx, dy) {
  return transformPhotos(state, key, (p) => ({ panX: p.panX + dx, panY: p.panY + dy }));
}

export function setPan(state, key, axis, value) {
  const delta = value - state.photos[key][axis];
  return transformPhotos(state, key, (p) => ({ [axis]: p[axis] + delta }));
}

/** 旋轉不同步：每張照片的拍攝角度不同，需要個別校正。 */
export function setRotation(state, key, deg) {
  return withPhoto(state, key, (p) => ({ ...p, rotation: normalizeAngle(deg) }));
}

export function setCrop(state, key, patch) {
  return withPhoto(state, key, (p) => ({ ...p, crop: normalizeCrop({ ...p.crop, ...patch }) }));
}

export function resetPhoto(state, key) {
  return withPhoto(state, key, (p) => ({ ...createPhoto(), imageId: p.imageId }));
}

export function setImage(state, key, imageId) {
  return withPhoto(state, key, () => ({ ...createPhoto(), imageId }));
}

export function clearImage(state, key) {
  return withPhoto(state, key, () => createPhoto());
}

/** 交換術前術後：照片與其對齊設定一起交換（對齊設定屬於該張照片）。 */
export function swapPhotos(state) {
  const s = deepClone(state);
  const b = s.photos.before;
  s.photos.before = s.photos.after;
  s.photos.after = b;
  const t = s.text;
  [t.beforeDate, t.afterDate] = [t.afterDate, t.beforeDate];
  return s;
}

let guideSeq = 0;
export function addGuide(state, type) {
  const s = deepClone(state);
  const existing = s.guides.lines.filter((g) => g.type === type).length;
  // 第一條在正中央，之後依序 +10%、−10%、+20%、−20%… 避免重疊
  const offsets = [0, 0.1, -0.1, 0.2, -0.2];
  const pos = clamp(0.5 + offsets[existing % 5] + (existing >= 5 ? 0.05 : 0), 0.05, 0.95);
  s.guides.lines.push({ id: `g${Date.now().toString(36)}${guideSeq++}`, type, pos });
  return s;
}

export function moveGuide(state, id, pos) {
  const s = deepClone(state);
  const g = s.guides.lines.find((l) => l.id === id);
  if (g) g.pos = clamp(pos, 0, 1);
  return s;
}

export function removeGuide(state, id) {
  const s = deepClone(state);
  s.guides.lines = s.guides.lines.filter((l) => l.id !== id);
  return s;
}

/** 依路徑設定值，例如 setPath(state, 'text.procedure', '眼袋') */
export function setPath(state, path, value) {
  const s = deepClone(state);
  const parts = path.split('.');
  let o = s;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  o[parts[parts.length - 1]] = value;
  return s;
}

export function getPath(state, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), state);
}

/**
 * 「按住比較」時暫時顯示的畫面（不修改 state、不列入復原）：
 *  - 疊合模式：透明度在「只看術前」與「只看術後」之間切換（閃爍比較法）
 *  - 其他模式：暫時改為疊合並只顯示術前照片
 */
export function compareView(state) {
  if (state.mode === 'overlay') {
    const showBefore = state.overlay.opacity >= 0.5;
    return { view: { ...state, overlay: { ...state.overlay, opacity: showBefore ? 0 : 1 } }, showing: showBefore ? 'before' : 'after' };
  }
  return { view: { ...state, mode: 'overlay', overlay: { ...state.overlay, opacity: 0 } }, showing: 'before' };
}
