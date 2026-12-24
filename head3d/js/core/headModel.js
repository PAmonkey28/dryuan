/**
 * headModel.js — 整個頭部模型的資料（不依賴 DOM 或 three.js）
 *
 * 其他模組只透過這裡讀寫：形狀、每個角度的照片對位、掉髮標示。
 * 每次改變都會呼叫 onChange(種類)，種類為 shape／warp／loss／hair。
 */
import { applyShape, blendNormals, buildBaseHead, DEFAULT_SHAPE, SHAPE_LIMITS } from './headShape.js';
import { hairRegion, lossShare, Stroke, templateLoss } from './scalp.js';
import { resolveMarkers, VIEW_KEYS, VIEWS } from './views.js';
import { fitAffine, fitWarp } from './warp.js';

const UNDO_LIMIT = 30;

export class HeadModel {
  constructor({ levels = 6, onChange = () => {} } = {}) {
    const { positions, index } = buildBaseHead(levels);
    this.base = positions;
    this.index = index;
    this.count = positions.length / 3;
    this.blend = blendNormals(positions);
    this.markerVertex = resolveMarkers(positions);
    this.shape = { ...DEFAULT_SHAPE };
    this.positions = applyShape(positions, this.shape);
    this.hairlineOffset = 0;
    this.hair = hairRegion(positions);
    this.loss = new Float32Array(this.count);
    this.onChange = onChange;
    /** 每個角度的對位：points 為照片像素座標，uv 為每個頂點在照片上的位置（像素） */
    this.views = Object.fromEntries(VIEW_KEYS.map((k) => [k, { points: null, warp: null, uv: new Float32Array(this.count * 2) }]));
    this.past = [];
    this.future = [];
  }

  /* ---------- 頭型 ---------- */
  setShape(patch) {
    for (const k of Object.keys(SHAPE_LIMITS)) {
      const [lo, hi] = SHAPE_LIMITS[k];
      if (patch[k] !== undefined) this.shape[k] = Math.min(hi, Math.max(lo, patch[k]));
    }
    applyShape(this.base, this.shape, this.positions);
    for (const k of VIEW_KEYS) if (this.views[k].points) this.#project(k);
    this.onChange('shape');
  }

  /** 由照片標點估計頭寬與頭長的比例；沒有足夠照片的方向維持原值 */
  estimateShape() {
    const ratio = {};
    for (const k of VIEW_KEYS) {
      const { points } = this.views[k];
      const fit = points && fitAffine(this.markerPlane(k, this.base), points);
      const r = fit && Math.hypot(...fit[0]) / Math.hypot(...fit[1]);
      if (r > 0.5 && r < 2) ratio[k] = r; // 標記還沒放好（重疊或擠成一線）時不採用
    }
    const mean = (list) => (list.length ? list.reduce((a, b) => a + b) / list.length : null);
    const out = {};
    const width = mean(['front', 'back'].filter((k) => ratio[k]).map((k) => ratio[k]));
    const length = mean(['left', 'right'].filter((k) => ratio[k]).map((k) => ratio[k]));
    if (width) out.width = width;
    if (length) out.length = length;
    if (ratio.top) { // 俯視只能知道寬與長的比例
      if (width && !length) out.length = width / ratio.top;
      else if (length && !width) out.width = length * ratio.top;
      else if (!width) { out.width = Math.sqrt(ratio.top); out.length = 1 / Math.sqrt(ratio.top); }
    }
    return out;
  }

  /* ---------- 照片對位 ---------- */
  /** 某個角度的標記在模型平面上的座標 */
  markerPlane(view, positions = this.positions) {
    return this.markerVertex[view].map((v) => VIEWS[view].project(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]));
  }

  /** 照片剛放入時的預設標記位置：頭部置中，約占畫面 72% */
  defaultPoints(view, width, height) {
    const plane = this.markerPlane(view, this.base);
    const range = [0, 1].map((k) => [Math.min(...plane.map((p) => p[k])), Math.max(...plane.map((p) => p[k]))]);
    const s = 0.72 * Math.min(width / (range[0][1] - range[0][0]), height / (range[1][1] - range[1][0]));
    return plane.map((p) => [width / 2 + (p[0] - (range[0][0] + range[0][1]) / 2) * s, height / 2 + (p[1] - (range[1][0] + range[1][1]) / 2) * s]);
  }

  /** 設定標記；points 為 null 表示移除 */
  setPoints(view, points) {
    const v = this.views[view];
    v.points = points && points.map((p) => [...p]);
    if (points) this.#project(view);
    else v.warp = null;
    this.onChange('warp', view);
  }

  #project(view) {
    const v = this.views[view];
    const warp = fitWarp(this.markerPlane(view), v.points);
    if (!warp) return;
    v.warp = warp;
    const p = this.positions;
    const { project } = VIEWS[view];
    for (let i = 0; i < this.count; i++) {
      const [a, b] = project(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      const q = warp(a, b);
      v.uv[i * 2] = q[0];
      v.uv[i * 2 + 1] = q[1];
    }
  }

  /* ---------- 掉髮標示 ---------- */
  setHairline(offset) {
    this.hairlineOffset = offset;
    this.hair = hairRegion(this.base, offset);
    this.onChange('hair');
  }

  #remember() {
    this.past.push(Float32Array.from(this.loss));
    if (this.past.length > UNDO_LIMIT) this.past.shift();
    this.future = [];
  }

  setLoss(values) {
    this.#remember();
    this.loss.set(values);
    this.onChange('loss');
  }

  applyTemplate(key) { this.setLoss(templateLoss(this.base, key)); }

  beginStroke(target) {
    this.#remember();
    this.stroke = new Stroke(this.loss, target);
  }

  dab(point, radius) {
    if (this.stroke?.dab(this.positions, point, radius)) this.onChange('loss');
  }

  /** 結束一筆；cancel 為 true 時還原（例如第二根手指放下，改為轉動） */
  endStroke(cancel = false) {
    if (!this.stroke) return;
    const { start } = this.stroke;
    this.stroke = null;
    const same = start.every((v, i) => v === this.loss[i]);
    if (cancel || same) {
      this.loss.set(start);
      this.past.pop();
    }
    this.onChange('loss');
  }

  #step(from, to) {
    if (!from.length) return;
    to.push(Float32Array.from(this.loss));
    this.loss.set(from.pop());
    this.onChange('loss');
  }

  undo() { this.#step(this.past, this.future); }

  redo() { this.#step(this.future, this.past); }

  share() { return lossShare(this.positions, this.index, this.hair, this.loss); }
}
