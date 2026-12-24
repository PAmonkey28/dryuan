/**
 * headModel.js — 整個頭部模型的資料（不依賴 DOM 或 three.js）
 *
 * 其他模組只透過這裡讀寫：形狀、每個角度的照片對位、掉髮標示。
 * 每次改變都會呼叫 onChange(種類)，種類為 shape／warp／loss／hair。
 */
import { applyShape, blendNormals, buildBaseHead, DEFAULT_SHAPE, SHAPE_LIMITS } from './headShape.js';
import { createFitMesh, fitHead, matchPlane, matchView, outline, outlineAt, planeNormal, startCamera } from './fit.js';
import { fitCamera, dot, placement, toView, viewBasis } from './pose.js';
import { registerView } from './register.js';
import { hairRegion, lossShare, Stroke, templateLoss } from './scalp.js';
import { resolveMarkers, VIEW_KEYS, VIEWS } from './views.js';
import { fitWarp } from './warp.js';

const UNDO_LIMIT = 30;
const ODD = 0.35; // 標記與模型差多少公分以上要提醒
const CONTOUR_SLACK = 0.02;

const emptyView = (key, count) => ({
  points: null, // 標記在照片上的像素座標
  contour: VIEWS[key].contourAngles.map(() => null), // 輪廓點；null 表示尚未放置，只跟著模型顯示
  pose: null, // 手動指定的拍攝角度 { pitch, yaw }；null 表示自動估計
  hint: null, // 由影像內容推測的拍攝角度（只用於頭頂與後面）
  camera: null, // 估計出的相機
  basis: viewBasis(VIEWS[key]),
  errors: null, // 每個標記與模型的差距（公分）
  warp: null,
  uv: new Float32Array(count * 2), // 每個頂點在照片上的像素座標
});

export class HeadModel {
  constructor({ levels = 6, onChange = () => {} } = {}) {
    const head = buildBaseHead(levels);
    this.base = head.positions;
    this.index = head.index;
    this.parents = head.parents;
    this.count = this.base.length / 3;
    this.blend = blendNormals(this.base);
    this.markerVertex = resolveMarkers(this.base);
    this.fitMesh = createFitMesh({ base: this.base, coarse: head.coarse, markerVertex: this.markerVertex });
    this.fitBlend = blendNormals(this.fitMesh.base);
    this.fitUsable = this.fitMesh.mask.map((v, i) => (v && this.fitMesh.base[i * 3 + 1] > 3 ? 1 : 0));
    this.shape = { ...DEFAULT_SHAPE };
    this.autoShape = true;
    this.positions = applyShape(this.base, this.shape);
    this.hairlineOffset = 0;
    this.hair = hairRegion(this.base);
    this.loss = new Float32Array(this.count);
    this.onChange = onChange;
    this.views = Object.fromEntries(VIEW_KEYS.map((k) => [k, emptyView(k, this.count)]));
    this.past = [];
    this.future = [];
  }

  /* ---------- 頭型 ---------- */
  /** 手動頭型比例；只在 autoShape 關閉時使用 */
  setShape(patch) {
    for (const k of Object.keys(SHAPE_LIMITS)) {
      const [lo, hi] = SHAPE_LIMITS[k];
      if (patch[k] !== undefined) this.shape[k] = Math.min(hi, Math.max(lo, patch[k]));
    }
    this.refit();
  }

  /** 切換自動調整；關閉時以目前的頭寬、頭長作為手動調整的起點 */
  setAutoShape(on) {
    const now = this.proportions();
    this.autoShape = on;
    this.setShape(on ? DEFAULT_SHAPE : now);
  }

  /** 目前頭型相對於標準頭型的寬、長、高比例（高度由眼睛到頭頂） */
  proportions() {
    const size = (p) => {
      let [w, front, back, h] = [0, 0, 0, 0];
      for (let i = 0; i < p.length; i += 3) {
        if (this.base[i + 1] < 3) continue;
        w = Math.max(w, p[i]);
        front = Math.max(front, p[i + 2]);
        back = Math.min(back, p[i + 2]);
        h = Math.max(h, p[i + 1]);
      }
      return { width: w, length: front - back, height: h };
    };
    const [a, b] = [size(this.positions), size(this.base)];
    return { width: a.width / b.width, length: a.length / b.length, height: a.height / b.height };
  }

  /**
   * 依目前所有標記重新估計相機與頭型，並重新投影照片
   * @param {object} [photos] 縮小的照片；有提供時會用影像內容修正頭頂與後面照片的角度
   */
  refit(photos) {
    const targets = photos ? ['top', 'back'].filter((k) => this.views[k].points && !this.views[k].pose) : [];
    for (const k of targets) this.views[k].hint = null;
    this.#solve();
    for (const k of targets) {
      const v = this.views[k];
      v.hint = registerView(k, {
        mesh: this.fitMesh, normals: this.fitBlend, usable: this.fitUsable, views: this.views, photos,
        matches: matchView(k, v, v.camera, this.fitMesh),
      });
      if (v.hint) this.#solve();
    }
    for (const k of VIEW_KEYS) if (this.views[k].points) this.#project(k);
    this.onChange('shape');
  }

  #solve() {
    applyShape(this.base, this.shape, this.positions);
    this.fitMesh.reset(this.positions);
    const cameras = fitHead(this.fitMesh, this.views, this.autoShape);
    this.#deformFull();
    for (const k of Object.keys(cameras)) this.#setCamera(k, cameras[k]);
  }

  /** 把較粗網格的變形量平滑帶到完整網格 */
  #deformFull() {
    const { surface, start, positions } = this.fitMesh;
    const move = new Float32Array(this.count * 3);
    for (let i = 0; i < surface * 3; i++) move[i] = positions[i] - start[i];
    const first = this.count - this.parents.length / 2;
    for (let v = surface; v < this.count; v++) {
      const a = this.parents[(v - first) * 2] * 3, b = this.parents[(v - first) * 2 + 1] * 3;
      for (let k = 0; k < 3; k++) move[v * 3 + k] = (move[a + k] + move[b + k]) / 2;
    }
    for (let i = 0; i < move.length; i++) this.positions[i] += move[i];
  }

  /* ---------- 照片對位 ---------- */
  #setCamera(view, camera) {
    const v = this.views[view];
    v.camera = camera;
    v.basis = viewBasis(VIEWS[view], camera);
  }

  /** 頂點從某個角度看的平面座標 */
  plane(view, vertex, positions = this.positions) {
    const p = positions.subarray(vertex * 3, vertex * 3 + 3);
    const { basis, camera } = this.views[view];
    return toView(p, basis, camera.near);
  }

  /** 照片剛放入時的預設標記位置：頭部置中，約占畫面 72% */
  defaultPoints(view, width, height) {
    const basis = viewBasis(VIEWS[view]);
    const plane = this.markerVertex[view].map((v) => [basis.right, basis.down].map((a) => dot(this.base.subarray(v * 3, v * 3 + 3), a)));
    const range = [0, 1].map((k) => [Math.min(...plane.map((p) => p[k])), Math.max(...plane.map((p) => p[k]))]);
    const s = 0.72 * Math.min(width / (range[0][1] - range[0][0]), height / (range[1][1] - range[1][0]));
    return plane.map((p) => [width / 2 + (p[0] - (range[0][0] + range[0][1]) / 2) * s, height / 2 + (p[1] - (range[1][0] + range[1][1]) / 2) * s]);
  }

  /** 放入新照片的標記；points 為 null 表示移除照片 */
  setPhoto(view, points) {
    this.views[view] = emptyView(view, this.count);
    if (points) this.movePoints(view, points);
    else this.onChange('warp', view);
  }

  /**
   * 移動標記（拖曳中）：只更新這張照片的投影，頭型等放開後再由 refit() 重新估計。
   * @param {Array} [contour] 同時更新輪廓點
   */
  movePoints(view, points, contour) {
    const v = this.views[view];
    v.points = points.map((p) => [...p]);
    if (contour) v.contour = contour.map((p) => p && [...p]);
    const matches = matchView(view, v, v.camera || startCamera(view, v, this.fitMesh), this.fitMesh);
    this.#setCamera(view, fitCamera(VIEWS[view], matches, v.camera || startCamera(view, v, this.fitMesh), { fixed: true }));
    this.#project(view);
    this.onChange('warp', view);
  }

  /** 手動指定拍攝角度；null 恢復自動估計 */
  setPose(view, pose) {
    const v = this.views[view];
    v.pose = pose && { ...pose };
    this.refit();
  }

  /**
   * 目前模型的輪廓點在照片上的位置與朝外方向（以照片像素表示）
   * @param {number[]} [angles] 方位；省略時為該角度預設的輪廓點
   */
  predictContour(view, angles = VIEWS[view].contourAngles) {
    const v = this.views[view];
    const line = outline(this.fitMesh.positions, this.fitMesh.mask, v.basis, v.camera.near);
    const { toPhoto } = placement(v.camera);
    const c = Math.cos(v.camera.roll), s = Math.sin(v.camera.roll);
    return angles.map((angle) => {
      const vertex = outlineAt(line, angle);
      const p = this.fitMesh.positions.subarray(vertex * 3, vertex * 3 + 3);
      const [x, y] = toPhoto(...toView(p, v.basis, v.camera.near));
      const [a, b] = planeNormal(this.fitMesh.normals, vertex, v.basis);
      return { x, y, nx: a * c - b * s, ny: a * s + b * c };
    });
  }

  /** 與模型最不一致的標記；都在合理範圍內時回傳 null */
  oddMarker(view) {
    const { errors } = this.views[view];
    const distance = Math.max(...errors);
    return distance > ODD ? { marker: errors.indexOf(distance), distance } : null;
  }

  #project(view) {
    const v = this.views[view];
    const { toPlane, toPhoto } = placement(v.camera);
    const matches = matchView(view, v, v.camera, this.fitMesh);
    const src = matches.map((m) => matchPlane(m, v.basis, v.camera.near, toPlane));
    v.errors = matches.filter((m) => m.marker !== undefined).map((m, i) => {
      const o = toPlane(...m.photo);
      return Math.hypot(o[0] - src[i][0], o[1] - src[i][1]);
    });
    // 只把「相機解釋不了的差距」交給薄板樣條，標記很少或擠在一起時仍然穩定
    const warp = fitWarp(src, matches.map((m) => m.photo), matches.map((m) => (m.marker === undefined ? CONTOUR_SLACK : 0)));
    v.warp = warp || toPhoto;
    const p = this.positions;
    const { right: r, down: d, dir: e } = v.basis;
    const { near } = v.camera;
    for (let i = 0; i < this.count; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      const g = 1 / (1 - near * (x * e[0] + y * e[1] + z * e[2]));
      const q = v.warp((x * r[0] + y * r[1] + z * r[2]) * g, (x * d[0] + y * d[1] + z * d[2]) * g);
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
