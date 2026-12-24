/** main.js — 把介面、模型資料與 3D 場景接在一起 */
import { HeadModel } from './core/headModel.js';
import { LEVELS, TEMPLATES } from './core/scalp.js';
import { snapToPhoto } from './core/contour.js';
import { balanceTones } from './core/tone.js';
import { VIEW_KEYS, VIEWS } from './core/views.js';
import { DEMO_TEMPLATE, makeDemoPhotos } from './io/demo.js';
import { loadPhoto, mirror, rotate90, thumbnail } from './io/photo.js';
import { HeadScene } from './render/headScene.js';
import { AlignEditor } from './ui/alignEditor.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let model, scene, editor;
const photos = {}; // 角度 → { canvas, pixels（縮小版像素）, scale（縮小比例）, thumb }
const loads = {}; // 角度 → 最近一次載入的編號，避免較慢的舊照片蓋掉新照片
const ui = { mode: 'sketch', tool: 'rotate', level: LEVELS[2].value, view: null, filePick: null, template: 'none' };

const press = (list, on) => list.forEach((b) => b.setAttribute('aria-pressed', String(on(b))));

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 5000);
}

/* ---------- 照片 ---------- */
function buildCards() {
  for (const view of VIEW_KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'card';
    b.dataset.view = view;
    b.innerHTML = '<span class="thumb" aria-hidden="true"></span><span class="name"></span>';
    b.title = VIEWS[view].hint;
    b.addEventListener('click', () => (photos[view] ? openAlign(view) : pickFile(view)));
    b.addEventListener('dragover', (e) => { e.preventDefault(); b.classList.add('drag'); });
    b.addEventListener('dragleave', () => b.classList.remove('drag'));
    b.addEventListener('drop', (e) => {
      e.preventDefault();
      b.classList.remove('drag');
      if (e.dataTransfer.files[0]) addFile(view, e.dataTransfer.files[0]);
    });
    $('#cards').append(b);
  }
  // 沒放準卡片時，避免瀏覽器離開頁面去開啟照片
  for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => e.preventDefault());
}

function refreshCards() {
  for (const b of $$('.card')) {
    const { view } = b.dataset;
    const has = !!photos[view];
    b.classList.toggle('loaded', has);
    b.classList.toggle('current', ui.view === view);
    b.querySelector('.thumb').style.backgroundImage = has ? `url(${photos[view].thumb})` : '';
    b.querySelector('.thumb').textContent = has ? '' : '+';
    b.querySelector('.name').textContent = VIEWS[view].label;
    b.setAttribute('aria-label', has ? `${VIEWS[view].label}照片，調整對位` : `加入${VIEWS[view].label}照片`);
  }
}

function pickFile(view) {
  ui.filePick = view;
  $('#file').value = '';
  $('#file').click();
}

async function addFile(view, file) {
  const id = (loads[view] = (loads[view] || 0) + 1);
  let canvas;
  try {
    canvas = await loadPhoto(file);
  } catch (err) {
    if (loads[view] === id) toast(err.message);
    return;
  }
  if (loads[view] !== id) return;
  if (ui.demo) clearDemo(); // 避免示範照片與真實照片混在同一個模型上
  setPhoto(view, canvas);
  setMode('photo');
  openAlign(view);
}

function setPhoto(view, canvas, points = model.defaultPoints(view, canvas.width, canvas.height)) {
  const pixels = thumbnail(canvas, 320);
  const c = document.createElement('canvas');
  c.width = pixels.width;
  c.height = pixels.height;
  c.getContext('2d').putImageData(pixels, 0, 0);
  const detail = thumbnail(canvas, 720);
  photos[view] = { canvas, pixels: detail, scale: detail.width / canvas.width, thumb: c.toDataURL('image/jpeg', 0.8) };
  model.setPhoto(view, points);
  scene.setPhoto(view, canvas);
  refreshCards();
}

function removePhoto(view) {
  closeAlign();
  loads[view] = (loads[view] || 0) + 1;
  delete photos[view];
  model.setPhoto(view, null);
  scene.setPhoto(view, null);
  refreshCards();
  commitAlign();
  if (!Object.keys(photos).length) setMode('sketch');
}

function clearDemo() {
  closeAlign();
  ui.demo = false;
  for (const k of Object.keys(photos)) {
    delete photos[k];
    model.setPhoto(k, null);
    scene.setPhoto(k, null);
  }
  model.refit();
  chooseTemplate('none');
}

/** 標記放開後：重新估計頭型、平衡色調 */
function commitAlign() {
  model.refit(photos);
  refreshTones();
  refreshAlign();
}

/** 對位畫面的角度滑桿與提示 */
function refreshAlign() {
  const { view } = ui;
  if (!view) return;
  const { camera, pose, contour, points } = model.views[view];
  const { tilt, turn, markers } = VIEWS[view];
  for (const [k, names] of [['pitch', tilt], ['yaw', turn]]) {
    const value = Math.round(camera[k]);
    $(`#pose-${k}`).value = value;
    $(`#pose-${k}`).nextElementSibling.textContent = value ? `${names[value > 0 ? 1 : 0]} ${Math.abs(value)}°` : '正對';
  }
  $('#pose-auto').disabled = !pose;
  $('#clear-contour').disabled = !contour.some(Boolean);
  const odd = points && model.oddMarker(view);
  const status = $('#align-status');
  status.classList.toggle('warn', !!odd);
  status.textContent = odd
    ? `「${markers[odd.marker].label}」和其他標記不太一致（約差 ${odd.distance.toFixed(1)} 公分），請檢查位置或拍攝角度。`
    : contour.some(Boolean) ? `已放置 ${contour.filter(Boolean).length} 個輪廓點，可拖曳黃點修正。` : '標記放好後，按「自動貼齊輪廓」讓頭型更接近照片。';
}

function snapOutline() {
  const { view } = ui;
  const { pixels, scale } = photos[view];
  const n = snapToPhoto(model, view, pixels, scale, photos);
  refreshTones();
  refreshAlign();
  if (n < VIEWS[view].contourAngles.length / 2) toast('頭部邊緣與背景不容易分辨，只找到部分輪廓。可以自己拖曳小圓點到頭部邊緣。');
}

function refreshTones() {
  const on = $('#balance').checked;
  const input = Object.fromEntries(Object.entries(photos).map(([k, p]) => [k, { dir: model.views[k].basis.dir, uv: model.views[k].uv, width: p.canvas.width, height: p.canvas.height, pixels: p.pixels }]));
  scene.setGains(on ? balanceTones({ blend: model.blend, photos: input }) : {});
}

function openAlign(view) {
  setTool('rotate');
  ui.view = view;
  $('#align-pane').hidden = false;
  $('#align-title').textContent = `${VIEWS[view].label}對位`;
  $('#align-hint').textContent = `把標記拖到照片上對應的位置。${VIEWS[view].hint}。`;
  editor.open(view, photos[view].canvas);
  scene.flyTo(model.views[view].basis.dir);
  refreshCards();
  refreshAlign();
}

function closeAlign() {
  ui.view = null;
  $('#align-pane').hidden = true;
  editor.close();
  refreshCards();
}

function changePhoto(action) {
  const view = ui.view;
  if (!view) return;
  if (action === 'replace') return pickFile(view);
  if (action === 'remove') return removePhoto(view);
  const { canvas } = photos[view];
  if (action === 'rotate') setPhoto(view, rotate90(canvas));
  if (action === 'mirror') setPhoto(view, mirror(canvas));
  if (action === 'reset') setPhoto(view, canvas);
  commitAlign();
  editor.open(view, photos[view].canvas);
}

/** 示範照片會取代目前的標示，因此已有自己的照片時不載入 */
function loadDemo() {
  if (Object.keys(photos).length && !ui.demo) return toast('已經有您放入的照片。請先移除照片，再載入示範。');
  closeAlign();
  for (const [view, { canvas, points }] of Object.entries(makeDemoPhotos(model, scene))) {
    loads[view] = (loads[view] || 0) + 1;
    setPhoto(view, canvas, points);
  }
  ui.demo = true;
  model.refit(photos);
  for (const view of VIEW_KEYS) snapToPhoto(model, view, photos[view].pixels, photos[view].scale);
  commitAlign();
  chooseTemplate(DEMO_TEMPLATE);
  setMode('photo');
  scene.flyTo([0.55, 0.62, 0.75]);
  toast('這是程式繪製的示範照片，不是真人。點照片可以看標記怎麼放。');
}

/* ---------- 顯示與掉髮標示 ---------- */
function setMode(mode) {
  ui.mode = mode;
  scene.setDisplay({ photoMode: mode === 'photo' });
  press($$('[data-mode]'), (b) => b.dataset.mode === mode);
}

function setTool(tool) {
  ui.tool = tool;
  scene.setPainting(tool !== 'rotate');
  $('#head-canvas').classList.toggle('painting', tool !== 'rotate');
  $('#brush-options').hidden = tool === 'rotate';
  $('#levels').hidden = tool === 'erase';
  press($$('[data-tool]'), (b) => b.dataset.tool === tool);
}

function chooseTemplate(key) {
  model.applyTemplate(key);
  markTemplate(key);
}

function markTemplate(key) {
  press($$('[data-template]'), (b) => b.dataset.template === key);
}

function chips(box, items, attr, onPick) {
  for (const [value, label] of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset[attr] = value;
    b.textContent = label;
    b.addEventListener('click', () => onPick(value));
    box.append(b);
  }
}

function setLevel(value) {
  ui.level = Number(value);
  press($$('[data-level]'), (b) => Number(b.dataset.level) === ui.level);
}

let shareTimer;
function refreshLoss() {
  $('#undo').disabled = !model.past.length;
  $('#redo').disabled = !model.future.length;
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => { $('#share').textContent = `${Math.round(model.share() * 100)}%`; }, 60);
}

/* ---------- 筆刷 ---------- */
function bindBrush() {
  const canvas = $('#head-canvas');
  const active = new Set();
  let last = null; // 目前這一筆的上一個螢幕位置
  const radius = () => Number($('#brush-size').value) / 10;

  const dab = (x, y) => {
    const p = scene.pick(x, y);
    scene.setBrush(p, radius());
    if (p) model.dab(p, radius());
  };
  const stop = (cancel) => {
    if (!last) return;
    last = null;
    model.endStroke(cancel);
  };
  canvas.addEventListener('pointerdown', (e) => {
    active.add(e.pointerId);
    if (ui.tool === 'rotate') return;
    if (active.size > 1) { stop(true); return; } // 第二指放下：改為轉動，取消剛開始的一筆
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!scene.pick(e.clientX, e.clientY)) return;
    canvas.setPointerCapture(e.pointerId);
    model.beginStroke(ui.tool === 'erase' ? 0 : ui.level);
    markTemplate(null);
    last = [e.clientX, e.clientY];
    dab(...last);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (ui.tool === 'rotate') return;
    if (!last) {
      if (e.pointerType === 'mouse' && !e.buttons) scene.setBrush(scene.pick(e.clientX, e.clientY), radius());
      return;
    }
    // 移動較快時補上中間的點
    const [x, y] = [e.clientX, e.clientY];
    const n = Math.min(6, Math.ceil(Math.hypot(x - last[0], y - last[1]) / 10));
    for (let i = 1; i <= n; i++) dab(last[0] + ((x - last[0]) * i) / n, last[1] + ((y - last[1]) * i) / n);
    last = [x, y];
  });
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, (e) => {
      active.delete(e.pointerId);
      stop(type === 'pointercancel');
      if (e.pointerType !== 'mouse') scene.setBrush(null);
    });
  }
  canvas.addEventListener('pointerleave', () => { if (!last) scene.setBrush(null); });
}

/* ---------- 滑桿 ---------- */
function range(id, format, onInput) {
  const input = $(id);
  const show = () => { input.nextElementSibling.textContent = format(Number(input.value)); };
  input.addEventListener('input', () => { show(); onInput(Number(input.value)); });
  show();
  return (value) => { input.value = value; show(); };
}

async function saveImage() {
  const blob = await scene.snapshot('雄性禿 3D 頭部模型：粗略示意，不是診斷或精準測量');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'head3d.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function start() {
  const setShapeInputs = {};
  model = new HeadModel({
    onChange(kind, view) {
      scene.update(kind, view);
      if (kind === 'shape') {
        for (const k of Object.keys(setShapeInputs)) setShapeInputs[k](Math.round(model.shape[k] * 100));
        const p = model.proportions();
        const text = (v) => `${Math.round(v * 100)}%`;
        $('#proportions').textContent = `與通用頭型相比：頭寬 ${text(p.width)}、頭長 ${text(p.length)}、頭頂高度 ${text(p.height)}`;
        editor.refreshOutline();
      }
      if (kind === 'loss' || kind === 'hair') refreshLoss();
    },
  });
  scene = new HeadScene($('#head-canvas'), model);
  editor = new AlignEditor($('#align-canvas'), model, {
    onMove: (points, contour) => model.movePoints(ui.view, points, contour),
    onCommit: commitAlign,
  });

  buildCards();
  refreshCards();
  chips($('#templates'), Object.entries(TEMPLATES).map(([k, t]) => [k, t.label]), 'template', chooseTemplate);
  chips($('#levels'), LEVELS.map((l) => [l.value, l.label]), 'level', setLevel);
  const percent = (v) => `${v}%`;
  for (const k of ['width', 'length', 'jaw']) {
    setShapeInputs[k] = range(`#shape-${k}`, percent, (v) => {
      model.setShape({ [k]: v / 100 });
      refreshTones();
    });
    setShapeInputs[k](100);
  }
  range('#brush-size', (v) => `${(v / 10).toFixed(1)}`, () => {});
  range('#hairline', (v) => (v > 0 ? `高 ${v}` : v < 0 ? `低 ${-v}` : '標準'), (v) => model.setHairline(v / 10));
  range('#overlay', percent, (v) => scene.setDisplay({ overlay: v / 100 }));

  $('#file').addEventListener('change', (e) => { if (e.target.files[0]) addFile(ui.filePick, e.target.files[0]); });
  $('#demo').addEventListener('click', loadDemo);
  $('#align-done').addEventListener('click', closeAlign);
  $('#auto-shape').addEventListener('change', (e) => {
    $('#shape-manual').hidden = e.target.checked;
    model.setAutoShape(e.target.checked);
    commitAlign();
  });
  $('#snap').addEventListener('click', snapOutline);
  $('#clear-contour').addEventListener('click', () => {
    const { points, contour } = model.views[ui.view];
    model.movePoints(ui.view, points, contour.map(() => null));
    commitAlign();
  });
  const setPose = (pose) => {
    model.setPose(ui.view, pose);
    refreshAlign();
  };
  for (const k of ['pitch', 'yaw']) {
    $(`#pose-${k}`).addEventListener('input', () => setPose({ pitch: Number($('#pose-pitch').value), yaw: Number($('#pose-yaw').value) }));
    $(`#pose-${k}`).addEventListener('change', commitAlign);
  }
  $('#pose-auto').addEventListener('click', () => { setPose(null); commitAlign(); });
  $('#balance').addEventListener('change', refreshTones);
  $('#undo').addEventListener('click', () => { model.undo(); markTemplate(null); });
  $('#redo').addEventListener('click', () => { model.redo(); markTemplate(null); });
  $('#save-image').addEventListener('click', saveImage);
  const nudges = { smaller: { scale: 0.97 }, bigger: { scale: 1 / 0.97 }, ccw: { rotate: -0.02 }, cw: { rotate: 0.02 } };
  $$('[data-nudge]').forEach((b) => b.addEventListener('click', () => editor.nudge(nudges[b.dataset.nudge])));
  $$('[data-photo]').forEach((b) => b.addEventListener('click', () => changePhoto(b.dataset.photo)));
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $$('[data-tool]').forEach((b) => b.addEventListener('click', () => { if (ui.view) closeAlign(); setTool(b.dataset.tool); }));
  $$('[data-fly]').forEach((b) => b.addEventListener('click', () => scene.flyTo(VIEWS[b.dataset.fly].dir)));
  window.addEventListener('beforeunload', (e) => { if (Object.keys(photos).length && !ui.demo) e.preventDefault(); });

  bindBrush();
  setMode('sketch');
  setTool('rotate');
  setLevel(ui.level);
  markTemplate('none');
  scene.setDisplay({ overlay: 0.45 });
  refreshLoss();
  $('#busy').hidden = true;
  window.__HEAD3D__ = { model, scene, editor, photos, ui }; // 供自動測試與除錯
}

// 先讓「正在建立」的文字顯示出來再開始計算
requestAnimationFrame(() => setTimeout(() => {
  try {
    start();
  } catch (err) {
    console.error(err);
    $('#busy').hidden = false;
    $('#busy').textContent = '無法建立 3D 模型。請確認瀏覽器已開啟硬體加速（WebGL），或改用最新版 Chrome、Edge、Safari。';
  }
}));
