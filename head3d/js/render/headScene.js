/**
 * headScene.js — three.js 場景：顯示、轉動、點選位置、輸出畫面
 *
 * 只在需要時重繪。日後的頭髮或植髮圖層可用 addLayer() 加入 scene，並讀取 HeadModel 的資料。
 */
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, Mesh, MOUSE, OrbitControls, PerspectiveCamera,
  Raycaster, Scene, Spherical, TOUCH, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from '../vendor/three/three.bundle.js';
import { dot } from '../core/pose.js';
import { VIEW_KEYS } from '../core/views.js';
import { createHeadMaterial } from './headMaterial.js';

const BLUR = 0.9; // 底色與細節的分界：約 0.9 公分
const TARGET = new Vector3(0, -1.6, 0);

export class HeadScene {
  constructor(canvas, model) {
    this.model = model;
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(26, 1, 1, 400);
    this.material = createHeadMaterial();
    this.geometry = this.#createGeometry();
    this.mesh = new Mesh(this.geometry, this.material);
    this.scene.add(this.mesh);
    this.layers = new Set();

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, enablePan: false, minDistance: 26, maxDistance: 120 });
    this.controls.target.copy(TARGET);
    this.controls.addEventListener('change', () => this.invalidate());
    this.controls.addEventListener('start', () => { this.flight = null; });
    this.camera.position.set(30, 14, 62);
    this.setPainting(false);
    this.controls.update();

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  #createGeometry() {
    const m = this.model;
    const g = new BufferGeometry();
    g.setIndex(new BufferAttribute(m.index, 1));
    g.setAttribute('position', new BufferAttribute(m.positions, 3));
    g.setAttribute('base', new BufferAttribute(m.base, 3));
    g.setAttribute('blend', new BufferAttribute(m.blend, 3));
    g.setAttribute('hair', new BufferAttribute(m.hair, 1));
    g.setAttribute('loss', new BufferAttribute(m.loss, 1));
    for (const k of VIEW_KEYS) g.setAttribute(`uv_${k}`, new BufferAttribute(new Float32Array(m.count * 2), 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  /** 加入額外的 3D 圖層（例如日後的髮絲、植髮點） */
  addLayer(object) {
    this.layers.add(object);
    this.scene.add(object);
    this.invalidate();
  }

  /** 模型資料改變後更新畫面；kind 與 HeadModel.onChange 相同 */
  update(kind, view) {
    const g = this.geometry;
    if (kind === 'shape') {
      g.attributes.position.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
      for (const k of VIEW_KEYS) this.#updateUv(k);
    } else if (kind === 'warp') {
      this.#updateUv(view);
    } else if (kind === 'loss') {
      g.attributes.loss.needsUpdate = true;
    } else if (kind === 'hair') {
      g.attributes.hair.array.set(this.model.hair);
      g.attributes.hair.needsUpdate = true;
    }
    this.invalidate();
  }

  #updateUv(view) {
    const texture = this.material.uniforms[`map_${view}`].value;
    const { warp, uv, basis, camera } = this.model.views[view];
    if (!texture || !warp) return;
    const { width, height } = texture.image;
    this.material.uniforms[`dir_${view}`].value.set(...basis.dir);
    this.material.uniforms[`lod_${view}`].value = Math.max(0, Math.log2(camera.scale * BLUR));
    const attr = this.geometry.attributes[`uv_${view}`];
    for (let i = 0; i < uv.length; i += 2) {
      attr.array[i] = uv[i] / width;
      attr.array[i + 1] = uv[i + 1] / height;
    }
    attr.needsUpdate = true;
  }

  setPhoto(view, canvas) {
    const u = this.material.uniforms;
    u[`map_${view}`].value?.dispose();
    let texture = null;
    if (canvas) {
      texture = new CanvasTexture(canvas);
      texture.flipY = false;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    }
    u[`map_${view}`].value = texture;
    u[`on_${view}`].value = canvas ? 1 : 0;
    this.#updateUv(view);
    this.invalidate();
  }

  setGains(gains) {
    for (const k of VIEW_KEYS) this.material.uniforms[`gain_${k}`].value.set(...(gains[k] || [1, 1, 1]));
    this.invalidate();
  }

  setDisplay({ photoMode, overlay }) {
    if (photoMode !== undefined) this.material.uniforms.photoMode.value = photoMode ? 1 : 0;
    if (overlay !== undefined) this.material.uniforms.overlay.value = overlay;
    this.invalidate();
  }

  /** 塗抹時：單指／左鍵留給筆刷，雙指／右鍵仍可轉動 */
  setPainting(on) {
    this.controls.mouseButtons = { LEFT: on ? null : MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
    this.controls.touches = { ONE: on ? null : TOUCH.ROTATE, TWO: TOUCH.DOLLY_ROTATE };
    if (!on) this.setBrush(null);
  }

  setBrush(point, radius = 0) {
    this.material.uniforms.brushRadius.value = point ? radius : 0;
    if (point) this.material.uniforms.brush.value.set(...point);
    this.invalidate();
  }

  /** 螢幕座標對應的頭部表面位置；沒有點到頭部時回傳 null */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const p = new Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2);
    this.raycaster ??= new Raycaster();
    this.raycaster.setFromCamera(p, this.camera);
    return this.raycaster.intersectObject(this.mesh)[0]?.point.toArray() ?? null;
  }

  /** 平滑轉到指定方向 */
  flyTo(dir, instant = false) {
    const from = new Spherical().setFromVector3(this.camera.position.clone().sub(TARGET));
    const to = new Spherical().setFromVector3(new Vector3(...dir));
    if (dir[1] > 0.9) { to.theta = 0; to.phi = 0.02; } // 俯視時固定讓額頭朝下
    to.theta = from.theta + ((((to.theta - from.theta + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    to.radius = this.fitDistance;
    // 停掉先前拖曳留下的慣性，否則會偏離目標角度
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;
    this.flight = { from, to, start: performance.now(), time: instant ? 0 : 450 };
    this.invalidate();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const old = this.fitDistance;
    this.fitDistance = Math.min(118, 76 * Math.max((0.84 * h) / Math.max(1, h - 125), 0.82 / this.camera.aspect)); // 125：上下兩排按鈕的高度
    if (old !== this.fitDistance) {
      const v = this.camera.position.clone().sub(TARGET);
      this.camera.position.copy(TARGET).add(v.setLength(v.length() * (this.fitDistance / (old || v.length()))));
    }
    this.render();
  }

  invalidate() {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = null;
      this.render();
    });
  }

  render() {
    if (this.flight) {
      const { from, to, start, time } = this.flight;
      const t = time ? Math.min(1, (performance.now() - start) / time) : 1;
      const e = t * t * (3 - 2 * t);
      const s = new Spherical(...['radius', 'phi', 'theta'].map((k) => from[k] + (to[k] - from[k]) * e));
      this.camera.position.setFromSpherical(s).add(TARGET);
      if (t >= 1) this.flight = null; else this.invalidate();
    }
    this.controls.update(); // 轉動仍有慣性時會觸發 change，進而排定下一次重繪
    this.renderer.render(this.scene, this.camera);
  }

  /** 目前畫面的 PNG（加上白色背景與說明文字） */
  snapshot(caption) {
    this.material.uniforms.brushRadius.value = 0;
    this.render();
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(this.canvas, 0, 0);
    const size = Math.max(14, Math.round(c.width / 60));
    g.font = `${size}px sans-serif`;
    g.fillStyle = '#4a5560';
    g.textAlign = 'center';
    g.fillText(caption, c.width / 2, c.height - size);
    return new Promise((done) => c.toBlob(done, 'image/png'));
  }

  /**
   * 從 basis（見 pose.js 的 viewBasis）的方向繪製合成「照片」（示範與測試用）
   * @returns {{canvas:HTMLCanvasElement, toPixel:(point:number[]) => number[]}}
   */
  renderSynthetic(basis, { positions, loss, distance = 90, width = 900, height = 1100, background, tint = [1, 1, 1] }) {
    const geometry = this.geometry.clone();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('loss', new BufferAttribute(loss, 1));
    geometry.computeVertexNormals();
    const u = this.material.uniforms;
    const saved = { photoMode: u.photoMode.value, overlay: u.overlay.value, brushRadius: u.brushRadius.value };
    Object.assign(u.photoMode, { value: 0 });
    u.overlay.value = 0; u.brushRadius.value = 0; u.demo.value = 1;

    const scale = height / 34;
    const [hw, hh] = [width / scale / 2, height / scale / 2];
    const cam = new PerspectiveCamera((2 * Math.atan(hh / distance) * 180) / Math.PI, hw / hh, 1, 300);
    const center = [0, -1.5, 0];
    cam.up.set(...basis.down.map((v) => -v));
    cam.position.set(...basis.dir.map((v, i) => v * distance + center[i]));
    cam.lookAt(...center);

    const scene = new Scene();
    scene.background = new Color().setRGB(...background);
    scene.add(new Mesh(geometry, this.material));
    const target = new WebGLRenderTarget(width, height, { samples: 4 });
    this.renderer.setRenderTarget(target);
    this.renderer.render(scene, cam);
    // 讀回像素
    const data = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
    this.renderer.setRenderTarget(null);
    target.dispose();
    geometry.dispose();
    for (const k of Object.keys(saved)) u[k].value = saved[k];
    u.demo.value = 0;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    const image = g.createImageData(width, height);
    for (let y = 0; y < height; y++) { // WebGL 由下往上，照片由上往下
      for (let x = 0; x < width; x++) {
        const s = ((height - 1 - y) * width + x) * 4, d = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) image.data[d + c] = data[s + c] * tint[c];
        image.data[d + 3] = 255;
      }
    }
    g.putImageData(image, 0, 0);
    const toPixel = (p) => {
      const q = center.map((v, i) => p[i] - v);
      const g = scale / (1 - dot(q, basis.dir) / distance);
      return [width / 2 + dot(q, basis.right) * g, height / 2 + dot(q, basis.down) * g];
    };
    return { canvas, toPixel };
  }
}
