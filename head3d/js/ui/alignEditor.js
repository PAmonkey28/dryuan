/**
 * alignEditor.js — 照片對位畫面：把標記拖到照片上對應的位置
 *
 * 白圈是必標的位置；小圓點是頭部輪廓，虛點表示還沒放置，只跟著模型顯示。
 * 拖曳標記或圓點：移動單一個。拖曳空白處：整組移動。滾輪或雙指：整組縮放、旋轉。
 */
import { dot } from '../core/pose.js';
import { VIEWS } from '../core/views.js';
import { transformPoints } from '../core/warp.js';

const HIT = 26;
const DOT_HIT = 20;

export class AlignEditor {
  /** callbacks：onMove(points, contour) 拖曳中；onCommit() 放開後 */
  constructor(canvas, model, { onMove, onCommit }) {
    Object.assign(this, { canvas, model, onMove, onCommit, view: null, photo: null, active: -1, activeDot: -1 });
    this.pointers = new Map();
    this.edges = buildEdges(model.index);
    canvas.addEventListener('pointerdown', (e) => this.#down(e));
    canvas.addEventListener('pointermove', (e) => this.#move(e));
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => this.#up(e));
    canvas.addEventListener('wheel', (e) => this.#wheel(e), { passive: false });
    canvas.addEventListener('keydown', (e) => this.#key(e));
    new ResizeObserver(() => this.draw()).observe(canvas.parentElement);
  }

  open(view, photo) {
    this.view = view;
    this.photo = photo;
    this.active = this.activeDot = -1;
    this.pointers.clear();
    this.refreshOutline();
  }

  close() { this.view = null; this.photo = null; }

  get points() { return this.model.views[this.view].points; }

  get contour() { return this.model.views[this.view].contour; }

  /** 整組移動、縮放、旋轉：標記與已放置的輪廓點一起動 */
  #transformAll(options) {
    const center = options.center || [0, 1].map((k) => this.points.reduce((s, p) => s + p[k], 0) / this.points.length);
    const all = { ...options, center };
    this.onMove(transformPoints(this.points, all), this.contour.map((p) => p && transformPoints([p], all)[0]));
  }

  /** 頭型改變後重新計算輪廓線 */
  refreshOutline() {
    if (!this.view) return;
    this.outline = silhouette(this.edges, this.model, this.model.views[this.view]);
    this.draw();
  }

  nudge(options) {
    this.#transformAll(options);
    this.onCommit();
    this.draw();
  }

  #fit() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    const pad = 10;
    const s = Math.min((w - pad * 2) / this.photo.width, (h - pad * 2) / this.photo.height);
    return { w, h, s, x: (w - this.photo.width * s) / 2, y: (h - this.photo.height * s) / 2 };
  }

  toScreen(p, f = this.#fit()) { return [f.x + p[0] * f.s, f.y + p[1] * f.s]; }

  #local(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  #down(e) {
    if (!this.view || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.#local(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size > 1) { this.active = this.activeDot = -1; this.draw(); return; }
    const f = this.#fit();
    let best = HIT;
    this.active = -1;
    this.points.forEach((q, i) => {
      const s = this.toScreen(q, f);
      const d = Math.hypot(s[0] - p[0], s[1] - p[1]);
      if (d < best) { best = d; this.active = i; }
    });
    this.activeDot = -1;
    if (this.active < 0) {
      best = DOT_HIT;
      this.dots().forEach((q, i) => {
        const s = this.toScreen(q, f);
        const d = Math.hypot(s[0] - p[0], s[1] - p[1]);
        if (d < best) { best = d; this.activeDot = i; }
      });
    }
    this.selected = this.active >= 0 ? this.active : this.selected;
    this.draw();
  }

  /** 輪廓點的位置；尚未放置的使用模型預測的位置 */
  dots() {
    const guess = this.model.predictContour(this.view);
    return this.contour.map((p, i) => p || [guess[i].x, guess[i].y]);
  }

  #move(e) {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.view) return;
    const p = this.#local(e);
    const f = this.#fit();
    const d = [(p[0] - prev[0]) / f.s, (p[1] - prev[1]) / f.s];
    if (this.pointers.size === 1) {
      const move = (q) => this.#inside([q[0] + d[0], q[1] + d[1]]);
      if (this.active >= 0) this.onMove(this.points.map((q, i) => (i === this.active ? move(q) : q)));
      else if (this.activeDot >= 0) {
        const from = this.dots()[this.activeDot];
        this.onMove(this.points, this.contour.map((q, i) => (i === this.activeDot ? move(from) : q)));
      } else this.#transformAll({ dx: d[0], dy: d[1] });
    } else {
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)[1];
      const a = [prev[0] - other[0], prev[1] - other[1]], b = [p[0] - other[0], p[1] - other[1]];
      const la = Math.hypot(...a), lb = Math.hypot(...b);
      if (la < 10 || lb < 10) return;
      this.#transformAll({
        scale: lb / la, rotate: Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]),
        center: [(other[0] - f.x) / f.s, (other[1] - f.y) / f.s],
      });
    }
    this.pointers.set(e.pointerId, p);
    this.moved = true;
    this.draw();
  }

  #inside([x, y]) {
    return [Math.min(this.photo.width, Math.max(0, x)), Math.min(this.photo.height, Math.max(0, y))];
  }

  #up(e) {
    if (!this.pointers.delete(e.pointerId) || this.pointers.size) return;
    this.active = this.activeDot = -1;
    if (this.moved && this.view) this.onCommit();
    this.moved = false;
    this.draw();
  }

  #wheel(e) {
    if (!this.view) return;
    e.preventDefault();
    const f = this.#fit();
    const p = this.#local(e);
    this.#transformAll({ scale: Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0012), center: [(p[0] - f.x) / f.s, (p[1] - f.y) / f.s] });
    this.draw();
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => this.view && this.onCommit(), 200);
  }

  /** 鍵盤：Tab 之外的替代操作，方向鍵微調目前選取的標記，[ 與 ] 切換標記 */
  #key(e) {
    if (!this.view) return;
    const n = this.points.length;
    const step = (e.shiftKey ? 10 : 2) * (this.photo.width / 900);
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (e.key === '[' || e.key === ']') {
      this.selected = ((this.selected ?? 0) + (e.key === ']' ? 1 : -1) + n) % n;
    } else if (move) {
      const i = this.selected ?? 0;
      this.onMove(this.points.map((q, k) => (k === i ? this.#inside([q[0] + move[0], q[1] + move[1]]) : q)));
      this.onCommit();
    } else return;
    e.preventDefault();
    this.draw();
  }

  draw() {
    if (!this.view) return;
    const f = this.#fit();
    if (f.s <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = this.canvas;
    if (c.width !== Math.round(f.w * dpr) || c.height !== Math.round(f.h * dpr)) {
      c.width = Math.round(f.w * dpr);
      c.height = Math.round(f.h * dpr);
    }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, f.w, f.h);
    g.drawImage(this.photo, f.x, f.y, this.photo.width * f.s, this.photo.height * f.s);

    const uv = this.model.views[this.view].uv;
    g.beginPath();
    for (let i = 0; i < this.outline.length; i += 2) {
      const a = this.outline[i] * 2, b = this.outline[i + 1] * 2;
      g.moveTo(f.x + uv[a] * f.s, f.y + uv[a + 1] * f.s);
      g.lineTo(f.x + uv[b] * f.s, f.y + uv[b + 1] * f.s);
    }
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0, 25, 35, .55)';
    g.lineWidth = 3.5;
    g.stroke();
    g.strokeStyle = '#7fe3f2';
    g.lineWidth = 1.5;
    g.stroke();

    this.dots().forEach((p, i) => {
      const [x, y] = this.toScreen(p, f);
      const placed = !!this.contour[i];
      g.beginPath();
      g.arc(x, y, i === this.activeDot ? 7 : placed ? 5 : 3.5, 0, Math.PI * 2);
      g.fillStyle = placed ? '#ffc43d' : '#7fe3f2';
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,.75)';
      g.lineWidth = 1.5;
      g.stroke();
    });
    this.points.forEach((p, i) => this.#marker(g, this.toScreen(p, f), i, f));
    if (this.active >= 0) this.#loupe(g, f, this.points[this.active]);
    else if (this.activeDot >= 0) this.#loupe(g, f, this.dots()[this.activeDot]);
  }

  #marker(g, [x, y], i, f) {
    const on = i === this.active || (this.active < 0 && i === this.selected);
    g.beginPath();
    g.arc(x, y, 9, 0, Math.PI * 2);
    g.fillStyle = on ? 'rgba(255, 196, 61, .45)' : 'rgba(255, 255, 255, .25)';
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,.7)';
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = on ? '#ffc43d' : '#fff';
    g.lineWidth = 2;
    g.stroke();
    g.beginPath();
    g.arc(x, y, 1.8, 0, Math.PI * 2);
    g.fillStyle = on ? '#ffc43d' : '#fff';
    g.fill();
    if ((this.active >= 0 && !on) || this.activeDot >= 0) return;
    g.font = '600 13px system-ui, "PingFang TC", "Microsoft JhengHei", sans-serif';
    const text = VIEWS[this.view].markers[i].label;
    const w = g.measureText(text).width;
    const left = x + 14 + w > f.w - 4;
    const tx = left ? x - 14 - w : x + 14;
    g.lineWidth = 3.5;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(0,0,0,.75)';
    g.strokeText(text, tx, y + 4.5);
    g.fillStyle = '#fff';
    g.fillText(text, tx, y + 4.5);
  }

  /** 放大鏡：避免手指遮住正在標的位置 */
  #loupe(g, f, p) {
    const [sx, sy] = this.toScreen(p, f);
    const r = 58;
    const cx = sx < f.w / 2 ? f.w - r - 12 : r + 12;
    const cy = r + 12;
    if (sy > f.h) return;
    g.save();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = '#222';
    g.fill();
    g.clip();
    const s = f.s * 2.6;
    g.drawImage(this.photo, cx - p[0] * s, cy - p[1] * s, this.photo.width * s, this.photo.height * s);
    g.strokeStyle = '#ffc43d';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx - 14, cy); g.lineTo(cx + 14, cy);
    g.moveTo(cx, cy - 14); g.lineTo(cx, cy + 14);
    g.stroke();
    g.restore();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.stroke();
  }
}

/** 每條邊的兩個端點與相鄰兩個三角形 */
function buildEdges(index) {
  const open = new Map();
  const out = new Uint32Array((index.length / 2) * 4);
  let n = 0;
  for (let i = 0; i < index.length; i++) {
    const tri = Math.floor(i / 3);
    const a = index[i], b = index[tri * 3 + ((i + 1) % 3)];
    const key = a < b ? a * 1e6 + b : b * 1e6 + a;
    if (open.has(key)) {
      out.set([a, b, tri, open.get(key)], n);
      n += 4;
      open.delete(key);
    } else open.set(key, tri);
  }
  return { list: out.subarray(0, n), index };
}

/** 從某方向看過去、沒有被擋住的輪廓線：一側朝向鏡頭、另一側背向鏡頭的邊 */
function silhouette({ list, index }, { positions: p }, { basis: { right, down, dir }, camera }) {
  const eye = dir.map((v) => v / camera.near); // 鏡頭位置
  const facing = new Uint8Array(index.length / 3);
  for (let t = 0; t < facing.length; t++) {
    const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    facing[t] = (uy * vz - uz * vy) * (eye[0] - p[a]) + (uz * vx - ux * vz) * (eye[1] - p[a + 1]) + (ux * vy - uy * vx) * (eye[2] - p[a + 2]) > 0 ? 1 : 0;
  }
  // 粗略深度圖（每格 0.5 公分）：比同一格最前面的表面深 4 公分以上，視為被擋住（邊緣本身的深度變化就有約 3 公分）
  const cells = new Map();
  const cell = (v) => {
    const q = p.subarray(v * 3, v * 3 + 3);
    return Math.round(dot(q, right) * 2) * 1000 + Math.round(dot(q, down) * 2);
  };
  const depth = (v) => p[v * 3] * dir[0] + p[v * 3 + 1] * dir[1] + p[v * 3 + 2] * dir[2];
  for (let v = 0; v < p.length / 3; v++) {
    const c = cell(v), d = depth(v);
    if (!(cells.get(c) >= d)) cells.set(c, d);
  }
  const visible = (v) => depth(v) > cells.get(cell(v)) - 4;
  const out = [];
  for (let i = 0; i < list.length; i += 4) {
    if (facing[list[i + 2]] !== facing[list[i + 3]] && visible(list[i])) out.push(list[i], list[i + 1]);
  }
  return out;
}
