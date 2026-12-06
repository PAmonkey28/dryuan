/**
 * main.js — App 啟動與各模組組裝
 *
 *   store（狀態＋復原）──▶ render（預覽 Canvas）
 *        ▲                    │
 *        │                    ▼
 *   panel / interaction ◀── 使用者操作
 */
import { computeLayout, fitAspect, exportSize, MODES } from './core/layout.js';
import {
  addGuide, clearImage, compareView, createInitialState, nudge, otherKey, resetPhoto, setImage, setPath, setRotation,
  setZoom, swapPhotos, TRANSIENT_KEYS,
} from './core/state.js';
import { WHEEL_MODES } from './core/input.js';
import { createStore } from './core/store.js';
import { createDemoImage, createHairDemoImage } from './io/demoImages.js';
import { applyView, describeView, isIdentityView, viewKey } from './core/filters.js';
import { attachHair } from './ui/hairPanel.js';
import { canShareFile, downloadBlob, exportComposition, renderToCanvas, shareFile } from './io/exporter.js';
import { ACCEPT_ATTR, loadImageFile } from './io/imageLoader.js';
import { renderComposition } from './render/renderer.js';
import { attachInteraction } from './ui/interaction.js';
import { bindPanel } from './ui/panel.js';
import { attachShortcuts, MOD, renderShortcutHelp, SHIFT, IS_MAC } from './ui/shortcuts.js';
import { attachAutoAlign } from './ui/autoAlignPanel.js';
import { projectFilename, ProjectError, PROJECT_EXT, serializableState } from './core/project.js';
import { createProjectBlob, readProjectFile } from './io/projectFile.js';
import { saveFile, canPickSaveLocation } from './io/saveFile.js';
import { canCopyImage, copyImageToClipboard } from './io/clipboard.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ---------------- 影像登錄表 ----------------
 * 照片資料（大型 Canvas）放在記憶體中的 Map，不放進 state；
 * state 只記錄照片 ID，因此復原/重做（含交換、清除）都很輕量。
 * 另外為每張照片做一份「預覽用縮小版」，讓 iPad 拖曳時更流暢。 */
const images = new Map();
const previewImages = new Map();
const PREVIEW_MAX_EDGE = 2048;
let imageSeq = 0;

function registerImage(img) {
  const id = `img${++imageSeq}`;
  images.set(id, img);
  const scale = Math.min(1, PREVIEW_MAX_EDGE / Math.max(img.width, img.height));
  if (scale < 1) {
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.canvas, 0, 0, c.width, c.height);
    previewImages.set(id, { canvas: c, width: img.width, height: img.height });
  }
  return id;
}
const getImage = (id) => (id && images.get(id)) || null;
const getPreviewImage = (id) => (id && (previewImages.get(id) || images.get(id))) || null;

/* 顯示濾鏡（灰階／亮度／對比）：兩張照片共用同一組設定，結果依設定快取。
 * 只影響畫面顯示；頭髮分析一律使用原始像素。 */
const viewCache = new Map();
function viewImage(id, src, slot, view) {
  if (!src) return null;
  const key = viewKey(view);
  if (!key) return src;
  const ck = `${id}|${slot}`;
  const hit = viewCache.get(ck);
  if (hit && hit.key === key) return hit.img;
  const c = hit ? hit.img.canvas : document.createElement('canvas');
  c.width = src.canvas.width;
  c.height = src.canvas.height;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(src.canvas, 0, 0);
  const d = cx.getImageData(0, 0, c.width, c.height);
  applyView(d.data, view);
  cx.putImageData(d, 0, 0);
  const img = { canvas: c, width: src.width, height: src.height };
  viewCache.set(ck, { key, img });
  return img;
}
/** 輸出用的參數：依設定決定是否套用顯示濾鏡、是否畫出頭皮標色，並在圖上註明 */
function exportArgs(s) {
  const filtered = s.view.export && !isIdentityView(s.view);
  const hairDraw = hair ? hair.drawInfo(s, { forExport: true }) : null;
  const notes = [];
  if (filtered) notes.push(describeView(s.view));
  if (hairDraw) notes.push('洋紅色＝判定為可見頭皮（待驗證的影像指標，非毛髮密度）');
  return {
    state: s,
    getImage: filtered ? (id) => viewImage(id, getImage(id), 'f', s.view) : getImage,
    logo: getImage(s.logo.imageId),
    extra: { hairDraw, note: notes.join('｜') || null },
  };
}

/* ---------------- 狀態 ---------------- */
const store = createStore(createInitialState(), { transientKeys: TRANSIENT_KEYS });
const exportOpts = { format: 'jpeg', longEdge: 1920 };

/* 個人偏好（存在此瀏覽器，不含照片） */
function readPref(key, allowed, fallback) {
  try {
    const v = localStorage.getItem(`aps.${key}`);
    return allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
const prefs = { wheel: readPref('wheel', WHEEL_MODES, 'auto') };
// 開啟「未含照片」的專案後，等待重新匯入的照片資訊 { name, width, height }
const pendingRelink = { before: null, after: null };

/* ---------------- 預覽畫布 ---------------- */
const canvas = $('#preview');
const wrap = $('#canvas-wrap');
let layout = null;
let activeGuideId = null;
let renderQueued = false;
let autoAlign = null; // AI 自動對齊面板（下方建立）
let hair = null; // 頭髮覆蓋比較面板（下方建立）
let comparing = null; // 按住比較時的暫時畫面 { view, showing }

function sizeCanvas() {
  const cs = getComputedStyle(wrap);
  const availW = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const { width, height } = fitAspect(store.state.aspect, Math.max(50, availW), Math.max(50, availH));
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
}

function isDarkUI() {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches);
}

function render() {
  renderQueued = false;
  sizeCanvas();
  const ctx = canvas.getContext('2d');
  const s = comparing ? comparing.view : store.state;
  layout = renderComposition(ctx, canvas.width, canvas.height, s, (id) => viewImage(id, getPreviewImage(id), 'p', s.view), {
    hairDraw: hair && !comparing ? hair.drawInfo(s) : null,
    preview: true,
    hair: canvas.width / parseFloat(canvas.style.width || canvas.width),
    darkUI: isDarkUI(),
    logo: getImage(s.logo.imageId),
    activeGuideId,
    markers: comparing ? null : autoAlign?.markers(s),
    showActive: !comparing && !!(getImage(s.photos.before.imageId) && getImage(s.photos.after.imageId)),
  });
}
function requestRender() {
  if (!renderQueued) {
    renderQueued = true;
    requestAnimationFrame(render);
  }
}

/* ---------------- 介面同步 ---------------- */
const panelRoot = document.body;
const panel = bindPanel(panelRoot, { store, onActiveChange: setActive, getImage });

function setActive(key) {
  if (store.state.active === key) return;
  store.set({ ...store.state, active: key }, { commit: false, reason: 'active' });
}

const thumbCache = { before: null, after: null };
function syncThumbs(s) {
  for (const key of ['before', 'after']) {
    const id = s.photos[key].imageId;
    const pend = !id && pendingRelink[key] ? pendingRelink[key] : null;
    const cacheKey = pend ? `pending:${pend.name}` : id;
    if (thumbCache[key] === cacheKey) continue;
    thumbCache[key] = cacheKey;
    const box = $(`[data-thumb="${key}"]`);
    const meta = $(`[data-meta="${key}"]`);
    const img = getImage(id);
    box.textContent = '';
    if (!img) {
      box.innerHTML = '<span>拖曳照片到此<br>或點下方按鈕</span>';
      meta.textContent = pend ? `需重新匯入：${pend.name}（${pend.width}×${pend.height}），對齊設定會保留` : '';
      meta.classList.toggle('pending', !!pend);
      continue;
    }
    const t = document.createElement('canvas');
    const k = Math.min(1, 240 / Math.max(img.width, img.height));
    t.width = Math.round(img.width * k);
    t.height = Math.round(img.height * k);
    t.getContext('2d').drawImage(img.canvas, 0, 0, t.width, t.height);
    t.style.cssText = 'max-width:100%;max-height:100%';
    box.appendChild(t);
    const notes = [`${img.originalWidth}×${img.originalHeight}`];
    if (img.orientation > 1) notes.push(`EXIF 方向 ${img.orientation} 已轉正`);
    if (img.downscaled) notes.push(`已縮為 ${img.width}×${img.height} 處理`);
    meta.textContent = `${img.name} · ${notes.join(' · ')}`;
  }
}

function syncUI(s) {
  panel.sync(s);
  $$('#mode-switch button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === s.mode)));
  $('#btn-undo').disabled = !store.canUndo();
  $('#btn-redo').disabled = !store.canRedo();
  $$('[data-pref]').forEach((g) => {
    $$('button', g).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === prefs[g.dataset.pref])));
  });
  $$('[data-local-choice]').forEach((g) => {
    const v = String(exportOpts[g.dataset.localChoice]);
    $$('button', g).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
  });
  const { width, height } = exportSize(s.aspect, exportOpts.longEdge);
  $('#export-size-note').textContent = `目前比例 ${s.aspect} → 輸出 ${width} × ${height} 像素（${MODES[s.mode]}）`;
  const hasAny = !!(getImage(s.photos.before.imageId) || getImage(s.photos.after.imageId));
  $('#btn-export').disabled = !hasAny;
  $('#btn-export-quick').disabled = !hasAny;
  syncThumbs(s);
}

store.subscribe((s) => {
  syncUI(s);
  requestRender();
});

/* ---------------- 互動 ---------------- */
attachInteraction(canvas, {
  getState: () => store.state,
  setState: (next, opts) => store.set(next, opts),
  commit: () => store.commit(),
  // 依「目前」狀態即時計算版面（不使用上一幀的結果），
  // 避免切換模式後立刻觸控時，互動判斷用到舊版面
  getLayout: () => computeLayout(canvas.width, canvas.height, store.state),
  getImage: getPreviewImage,
  setActive,
  onEmptyCellTap: (key) => pickFile(key),
  getWheelMode: () => prefs.wheel,
  tool: {
    down: (...a) => !!hair && hair.tool.down(...a),
    move: (...a) => hair.tool.move(...a),
    up: () => hair.tool.up(),
    cursor: (...a) => (hair ? hair.tool.cursor(...a) : null),
  },
  setActiveGuide: (id) => {
    activeGuideId = id;
    requestRender();
  },
});

new ResizeObserver(requestRender).observe(wrap);
window.addEventListener('orientationchange', () => setTimeout(requestRender, 250));
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', requestRender);

/* ---------------- 提示訊息 ---------------- */
let toastTimer;
function toast(msg, { error = false, ms = 2600 } = {}) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), error ? Math.max(ms, 6000) : ms);
}

/* ---------------- 匯入照片 ---------------- */
const fileInput = $('#file-input');
fileInput.accept = ACCEPT_ATTR;
let pendingKey = 'before';

function pickFile(key) {
  pendingKey = key;
  fileInput.value = '';
  fileInput.click();
}
fileInput.addEventListener('change', () => {
  const f = fileInput.files && fileInput.files[0];
  if (f) importFile(pendingKey, f);
});

async function importFile(key, file) {
  toast(`讀取中：${file.name}`, { ms: 10000 });
  try {
    const img = await loadImageFile(file);
    const id = registerImage(img);
    const label = key === 'before' ? '術前' : '術後';
    const relink = pendingRelink[key];
    pendingRelink[key] = null;
    let s;
    let msg = img.supportedType ? `已匯入${label}照片` : `已匯入${label}照片（非標準格式，建議改用 JPEG／PNG／WebP）`;
    if (relink && relink.width === img.width && relink.height === img.height) {
      // 專案未含照片：重新匯入同一張照片時保留原本的對齊設定
      s = { ...store.state, photos: { ...store.state.photos, [key]: { ...store.state.photos[key], imageId: id } } };
      msg = `已重新連結${label}照片，保留原本的對齊設定`;
    } else {
      s = setImage(store.state, key, id);
      if (relink) msg = `${label}照片尺寸與專案記錄不同（${relink.width}×${relink.height}），已重設對齊`;
    }
    s = { ...s, active: key };
    store.set(s);
    toast(msg);
    return id;
  } catch (err) {
    console.error(err);
    toast(err.message || '無法讀取照片', { error: true });
    return null;
  }
}

$$('[data-pick]').forEach((b) => b.addEventListener('click', () => pickFile(b.dataset.pick)));
$$('[data-clear]').forEach((b) => b.addEventListener('click', () => store.set(clearImage(store.state, b.dataset.clear))));
$('#btn-swap').addEventListener('click', () => {
  [pendingRelink.before, pendingRelink.after] = [pendingRelink.after, pendingRelink.before];
  store.set(swapPhotos(store.state));
  toast('已交換術前／術後照片');
});
$('#btn-demo').addEventListener('click', loadDemo);

function loadDemo() {
  const b = registerImage(createDemoImage('before'));
  const a = registerImage(createDemoImage('after'));
  let s = setImage(store.state, 'before', b);
  s = setImage(s, 'after', a);
  s = setPath(s, 'text.procedure', s.text.procedure || '示範：下眼瞼整形（眼袋）');
  s = setPath(s, 'text.followUp', s.text.followUp || '術後三個月');
  store.set(s);
  toast('已載入示範圖片（非真實患者）。試著把術後照片縮放、旋轉並對齊術前照片。');
}

/* 拖曳匯入（電腦版） */
const workspace = $('#workspace');
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
workspace.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  workspace.classList.add('dragging');
});
workspace.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) workspace.classList.remove('dragging');
});
workspace.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
workspace.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  workspace.classList.remove('dragging');
  const files = [...(e.dataTransfer?.files || [])];
  const proj = files.find((f) => f.name.toLowerCase().endsWith(PROJECT_EXT));
  if (proj) {
    openProject(proj);
    return;
  }
  if (!files.length) return;
  if (files.length >= 2) {
    importFile('before', files[0]).then(() => importFile('after', files[1]));
    return;
  }
  // 依放下的位置決定是術前或術後
  const r = canvas.getBoundingClientRect();
  const p = { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  let key = null;
  if (layout && !layout.shared) {
    for (const k of ['before', 'after']) {
      const c = layout.cells[k];
      if (p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h) key = k;
    }
  }
  if (!key) {
    const s = store.state;
    key = !getImage(s.photos.before.imageId) ? 'before' : !getImage(s.photos.after.imageId) ? 'after' : s.active;
  }
  importFile(key, files[0]);
});
$$('[data-import]').forEach((card) => {
  card.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    card.classList.add('drop-hover');
  });
  card.addEventListener('dragleave', () => card.classList.remove('drop-hover'));
  card.addEventListener('drop', (e) => {
    e.preventDefault();
    card.classList.remove('drop-hover');
    const f = e.dataTransfer?.files?.[0];
    if (f) importFile(card.dataset.import, f);
  });
});
// 避免拖到其他地方時瀏覽器直接開啟圖片
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

/* ---------------- 工具列與面板 ---------------- */
$$('#mode-switch button').forEach((b) => b.addEventListener('click', () => {
  let s = setPath(store.state, 'mode', b.dataset.mode);
  // 疊合模式通常是把術後對齊到術前，因此預設調整術後照片
  if (b.dataset.mode === 'overlay' && store.state.mode !== 'overlay' && getImage(s.photos.after.imageId)) s = { ...s, active: 'after' };
  store.set(s);
}));
$('#btn-undo').addEventListener('click', () => store.undo());
$('#btn-redo').addEventListener('click', () => store.redo());

const panelEl = $('#panel');
function showTab(tab, { toggle = false } = {}) {
  const current = panelEl.dataset.tab;
  const small = matchMedia('(max-width: 899px)').matches;
  if (toggle && small && current === tab) {
    panelEl.classList.toggle('collapsed');
  } else {
    panelEl.classList.remove('collapsed');
  }
  panelEl.dataset.tab = tab;
  $$('.panel-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $$('.panel-section').forEach((sec) => sec.classList.toggle('active', sec.dataset.section === tab));
  requestRender();
}
$$('.panel-tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab, { toggle: true })));
showTab('photos');

$$('[data-nudge]').forEach((b) => b.addEventListener('click', (e) => nudgeActive(b.dataset.nudge, e.shiftKey ? 10 : 1)));
function nudgeActive(dir, mult = 1) {
  const s = store.state;
  const img = getImage(s.photos[s.active].imageId);
  if (!img) return;
  const [dx, dy] = dir.split(',').map(Number);
  const step = Math.max(img.width, img.height) * 0.002 * mult; // 每次約為照片長邊的 0.2%
  store.set(nudge(s, s.active, dx * step, dy * step));
}
$('#btn-reset-active').addEventListener('click', () => store.set(resetPhoto(store.state, store.state.active)));
$('#btn-reset-both').addEventListener('click', () => store.set(resetPhoto(resetPhoto(store.state, 'before'), 'after')));
$('#btn-guide-h').addEventListener('click', () => store.set(addGuide(store.state, 'h')));
$('#btn-guide-v').addEventListener('click', () => store.set(addGuide(store.state, 'v')));
$('#btn-guide-clear').addEventListener('click', () => store.set(setPath(store.state, 'guides.lines', [])));

$$('[data-local-choice]').forEach((g) => {
  $$('button', g).forEach((b) => b.addEventListener('click', () => {
    const key = g.dataset.localChoice;
    exportOpts[key] = key === 'longEdge' ? Number(b.dataset.value) : b.dataset.value;
    syncUI(store.state);
  }));
});

/* Logo */
const logoInput = $('#logo-input');
$('#btn-logo').addEventListener('click', () => {
  logoInput.value = '';
  logoInput.click();
});
logoInput.addEventListener('change', async () => {
  const f = logoInput.files && logoInput.files[0];
  if (!f) return;
  try {
    const img = await loadImageFile(f, { maxEdge: 1200 });
    const id = registerImage(img);
    store.set(setPath(store.state, 'logo.imageId', id));
    toast('已加入 Logo');
  } catch (err) {
    toast(err.message, { error: true });
  }
});
$('#btn-logo-clear').addEventListener('click', () => store.set(setPath(store.state, 'logo.imageId', null)));

/* ---------------- 對話框 ---------------- */
function openDialog(d) {
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
}
function closeDialog(d) {
  if (typeof d.close === 'function') d.close();
  else d.removeAttribute('open');
}
$$('dialog [data-close]').forEach((b) => b.addEventListener('click', () => closeDialog(b.closest('dialog'))));

const infoDialog = $('#info-dialog');
const storageGet = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const storageSet = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* 私密瀏覽模式可能無法使用 localStorage */
  }
};
$('#btn-info').addEventListener('click', () => openDialog(infoDialog));
infoDialog.addEventListener('close', () => storageSet('aps.hideInfo', $('#info-dont-show').checked ? '1' : null));
if (storageGet('aps.hideInfo') !== '1') openDialog(infoDialog);
else $('#info-dont-show').checked = true;

/* ---------------- 外觀（自動 / 淺色 / 深色） ---------------- */
const THEMES = ['auto', 'light', 'dark'];
const THEME_LABEL = { auto: '自動（跟隨系統）', light: '淺色', dark: '深色' };
function applyTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  requestRender();
}
let theme = THEMES.includes(storageGet('aps.theme')) ? storageGet('aps.theme') : 'auto';
applyTheme(theme);
$('#btn-theme').addEventListener('click', () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  storageSet('aps.theme', theme);
  applyTheme(theme);
  toast(`外觀：${THEME_LABEL[theme]}`);
});

/* ---------------- 輸出 ---------------- */
const exportDialog = $('#export-dialog');
let lastExport = null;

async function doExport() {
  const s = store.state;
  if (!getImage(s.photos.before.imageId) && !getImage(s.photos.after.imageId)) {
    toast('請先匯入照片', { error: true });
    return null;
  }
  toast('產生圖片中…', { ms: 10000 });
  try {
    const res = await exportComposition({ ...exportArgs(s), format: exportOpts.format, longEdge: exportOpts.longEdge });
    if (lastExport) URL.revokeObjectURL(lastExport.url);
    lastExport = { ...res, url: URL.createObjectURL(res.blob) };
    $('#export-img').src = lastExport.url;
    $('#export-info').textContent = `${res.width} × ${res.height} px · ${res.mime === 'image/png' ? 'PNG' : 'JPEG'} · ${(res.blob.size / 1024).toFixed(0)} KB · ${res.filename}`;
    $('#btn-share').hidden = !canShareFile(res.blob, res.filename);
    $('#toast').classList.remove('show');
    openDialog(exportDialog);
    return res;
  } catch (err) {
    console.error(err);
    toast(err.message || '輸出失敗', { error: true });
    return null;
  }
}
$('#btn-export').addEventListener('click', doExport);
$('#btn-export-quick').addEventListener('click', () => {
  showTab('export');
  doExport();
});
$('#btn-share').addEventListener('click', async () => {
  if (!lastExport) return;
  try {
    const r = await shareFile(lastExport.blob, lastExport.filename);
    if (r === 'shared') toast('已分享');
  } catch {
    toast('此瀏覽器無法使用分享功能，請改用「下載檔案」或長按圖片儲存', { error: true });
  }
});
$('#btn-download').addEventListener('click', () => {
  if (!lastExport) return;
  downloadBlob(lastExport.blob, lastExport.filename);
  toast('已開始下載（iPad：可在「檔案」App 的「下載項目」找到）');
});

/* ---------------- AI 自動對齊（本機 MediaPipe） ---------------- */
autoAlign = attachAutoAlign({
  store,
  getImage,
  getPreviewImage,
  getLayout: () => computeLayout(canvas.width, canvas.height, store.state),
  requestRender,
  toast,
});

/* ---------------- 頭髮覆蓋比較 ---------------- */
const hairTabActive = () => panelEl.dataset.tab === 'hair' && !panelEl.classList.contains('collapsed');
hair = attachHair({
  store,
  getImage,
  getLayout: () => computeLayout(canvas.width, canvas.height, store.state),
  isActive: hairTabActive,
  requestRender,
  toast,
  setMode: (mode) => store.set(setPath(store.state, 'mode', mode)),
  download: downloadBlob,
});
$('#view-reset').addEventListener('click', () => store.set({ ...store.state, view: { ...store.state.view, gray: false, brightness: 0, contrast: 0 } }));
$('#btn-demo-hair').addEventListener('click', () => {
  const b = registerImage(createHairDemoImage('before'));
  const a = registerImage(createHairDemoImage('after'));
  let s = setImage(setImage(store.state, 'before', b), 'after', a);
  s = setPath(s, 'text.procedure', '示範：生髮療程（頭頂）');
  s = setPath(s, 'text.followUp', '療程後六個月');
  s = setPath(setPath(s, 'mode', 'side'), 'hair.showRoi', true);
  store.set(s);
  showTab('hair');
  toast('已載入頭頂示範圖（非真實患者）。先用「兩點對齊」點選兩個藍色標記，再鎖定區域分析。', { ms: 6000 });
});

$('#btn-go-manual').addEventListener('click', () => showTab('hair'));

/* ---------------- 偏好設定：滾輪行為 ---------------- */
$$('[data-pref]').forEach((g) => {
  $$('button', g).forEach((b) => b.addEventListener('click', () => {
    prefs[g.dataset.pref] = b.dataset.value;
    try {
      localStorage.setItem(`aps.${g.dataset.pref}`, b.dataset.value);
    } catch {
      /* 無法儲存時仍在本次使用中生效 */
    }
    syncUI(store.state);
  }));
});

/* ---------------- 按住比較（空白鍵或「按住比較」按鈕） ---------------- */
const compareBadge = $('#compare-badge');
const compareBtn = $('#btn-compare');
function compareStart() {
  const s = store.state;
  if (comparing || !(getImage(s.photos.before.imageId) || getImage(s.photos.after.imageId))) return;
  comparing = compareView(s);
  compareBadge.textContent = `暫時顯示：${comparing.showing === 'before' ? '術前' : '術後'}`;
  compareBadge.hidden = false;
  compareBtn.classList.add('active');
  requestRender();
}
function compareEnd() {
  if (!comparing) return;
  comparing = null;
  compareBadge.hidden = true;
  compareBtn.classList.remove('active');
  requestRender();
}
compareBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  compareBtn.setPointerCapture?.(e.pointerId);
  compareStart();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) compareBtn.addEventListener(type, compareEnd);
compareBtn.addEventListener('contextmenu', (e) => e.preventDefault());

/* ---------------- 鍵盤快捷鍵（Mac：⌘；Windows：Ctrl） ---------------- */
const keysDialog = $('#keys-dialog');
const ARROWS = { ArrowUp: '0,-1', ArrowDown: '0,1', ArrowLeft: '-1,0', ArrowRight: '1,0' };
const shortcutActions = {
  openPhoto: () => pickFile(store.state.active),
  exportImage: () => {
    showTab('export');
    doExport();
  },
  // 在「頭髮」分頁修正標色時，復原／重做作用於筆畫
  undo: () => (hairTabActive() && hair.canUndo() ? hair.undo() : store.undo()),
  redo: () => (hairTabActive() && hair.canRedo() ? hair.redo() : store.redo()),
  compareStart,
  compareEnd,
  setMode: (mode) => $(`#mode-switch [data-mode="${mode}"]`).click(),
  setActive,
  toggleActive: () => setActive(otherKey(store.state.active)),
  // Tab 只在焦點不在介面元件上時使用，保留鍵盤巡覽（無障礙）功能
  canUseTab: (e) => !e.shiftKey && (e.target === document.body || e.target === canvas),
  nudge: (code, mult) => nudgeActive(ARROWS[code], mult),
  zoomBy: (d) => {
    const s = store.state;
    if (!getImage(s.photos[s.active].imageId)) return;
    store.set(setZoom(s, s.active, Math.round((s.photos[s.active].zoom + d) * 1000) / 1000));
  },
  rotate: (d) => {
    const s = store.state;
    if (!getImage(s.photos[s.active].imageId)) return;
    store.set(setRotation(s, s.active, s.photos[s.active].rotation + d));
  },
  toggleSync: () => {
    store.set(setPath(store.state, 'sync', !store.state.sync));
    toast(store.state.sync ? '同步縮放及移動：開' : '同步縮放及移動：關');
  },
  toggleGrid: () => store.set(setPath(store.state, 'guides.grid', !store.state.guides.grid)),
  toggleCenter: () => store.set(setPath(store.state, 'guides.center', !store.state.guides.center)),
  showHelp: () => openDialog(keysDialog),
  saveProject: () => saveProject(),
  copyImage: () => copyImage(),
  // 有選取文字時讓瀏覽器照常複製文字
  canCopyNow: () => (window.getSelection?.().isCollapsed ?? true) && hasAnyImage(),
};
renderShortcutHelp($('#keys-list'), attachShortcuts(shortcutActions));
$('#btn-keys').addEventListener('click', () => openDialog(keysDialog));
$('#btn-undo').title = `復原（${MOD}${IS_MAC ? '' : '+'}Z）`;
$('#btn-redo').title = IS_MAC ? `重做（${SHIFT}${MOD}Z）` : '重做（Ctrl+Y）';
$('#btn-compare').title = '按住比較（也可以按住空白鍵）';

/* ---------------- 專案檔：儲存與開啟 ---------------- */
const hasAnyImage = () => !!(getImage(store.state.photos.before.imageId) || getImage(store.state.photos.after.imageId));
// 「已儲存」的基準：最後一次儲存或開啟時的設定與照片
const snapshotOf = (s) => JSON.stringify({ st: serializableState(s), ids: [s.photos.before.imageId, s.photos.after.imageId, s.logo.imageId] });
let savedSnapshot = snapshotOf(store.state);
function isDirty() {
  return hasAnyImage() && snapshotOf(store.state) !== savedSnapshot;
}
const baseTitle = document.title;
function syncDirty() {
  const d = isDirty();
  $('#dirty-badge').hidden = !d;
  document.title = d ? `● ${baseTitle}` : baseTitle;
}
store.subscribe(syncDirty);
// 關閉分頁或重新整理前，若有尚未儲存的編輯則提醒
window.addEventListener('beforeunload', (e) => {
  if (!isDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});

async function saveProject() {
  const s = store.state;
  if (!hasAnyImage()) {
    toast('請先匯入照片', { error: true });
    return null;
  }
  const includePhotos = $('#project-photos').checked;
  try {
    const r = await saveFile({
      suggestedName: projectFilename(),
      description: 'Aesthetic Photo Studio 專案',
      mime: 'application/json',
      extensions: [PROJECT_EXT],
      produce: async () => {
        toast('儲存專案中…', { ms: 15000 });
        return createProjectBlob({ state: s, getImage, includePhotos });
      },
    });
    if (r.result === 'cancelled') {
      $('#toast').classList.remove('show');
      return r;
    }
    savedSnapshot = snapshotOf(s);
    syncDirty();
    const size = r.blob ? `（${(r.blob.size / 1048576).toFixed(1)} MB）` : '';
    toast(r.result === 'saved' ? `已儲存專案：${r.name}${size}` : `已下載專案檔：${r.name}${size}`);
    return r;
  } catch (err) {
    console.error(err);
    toast(`儲存失敗：${err.message || err}`, { error: true });
    return null;
  }
}

async function openProject(file) {
  toast(`開啟專案中：${file.name}`, { ms: 15000 });
  try {
    const p = await readProjectFile(file, loadImageFile);
    const s = { ...p.state, active: 'before' };
    for (const key of ['before', 'after']) {
      if (p.loaded[key]) s.photos[key].imageId = registerImage(p.loaded[key]);
      pendingRelink[key] = p.pending[key];
    }
    if (p.loaded.logo) s.logo.imageId = registerImage(p.loaded.logo);
    autoAlign?.detections.clear();
    // 以一般操作寫入：開錯檔案時可按「復原」回到原本的編輯
    store.set(s);
    savedSnapshot = snapshotOf(store.state);
    syncDirty();
    const need = ['before', 'after'].filter((k) => p.pending[k]).map((k) => (k === 'before' ? '術前' : '術後'));
    const notes = [...p.warnings];
    if (need.length) notes.unshift(`專案未包含照片，請重新匯入${need.join('與')}照片（對齊設定會保留）`);
    showTab('photos');
    toast(notes.length ? `已開啟專案。${notes.join('；')}` : '已開啟專案', { ms: notes.length ? 8000 : 2600 });
    return p;
  } catch (err) {
    console.error(err);
    toast(err instanceof ProjectError ? err.message : `無法開啟專案：${err.message || err}`, { error: true });
    return null;
  }
}

const projectInput = $('#project-input');
$('#btn-project-open').addEventListener('click', () => {
  projectInput.value = '';
  projectInput.click();
});
projectInput.addEventListener('change', () => {
  const f = projectInput.files && projectInput.files[0];
  if (f) openProject(f);
});
$('#btn-project-save').addEventListener('click', () => saveProject());
$('#btn-project-save').title = canPickSaveLocation() ? `儲存專案（${MOD}${IS_MAC ? '' : '+'}S），可選擇位置` : `儲存專案（${MOD}${IS_MAC ? '' : '+'}S）`;

/* ---------------- 複製圖片到剪貼簿 ---------------- */
async function copyImage() {
  const s = store.state;
  if (!hasAnyImage()) {
    toast('請先匯入照片', { error: true });
    return false;
  }
  try {
    // 剪貼簿使用 PNG；若剛輸出的就是 PNG 直接沿用，否則依目前設定重新繪製
    const reuse = lastExport && lastExport.mime === 'image/png' && exportDialog.open;
    const blob = reuse
      ? lastExport.blob
      : exportComposition({ ...exportArgs(s), format: 'png', longEdge: exportOpts.longEdge }).then((r) => r.blob);
    await copyImageToClipboard(blob);
    toast('已複製圖片，可直接貼到簡報、LINE 或文件（Ctrl/⌘+V）');
    return true;
  } catch (err) {
    console.error(err);
    toast(err.message && /不支援/.test(err.message) ? err.message : '無法複製圖片。請在輸出預覽圖上按右鍵 →「複製圖片」。', { error: true });
    return false;
  }
}
$('#btn-copy').addEventListener('click', () => copyImage());
$('#btn-copy-dialog').addEventListener('click', () => copyImage());
if (!canCopyImage()) {
  $('#btn-copy').title = '此瀏覽器或連線方式不支援，請在輸出預覽圖上按右鍵複製';
}


// iOS Safari：阻止整頁的雙指縮放（畫布本身另有處理）
document.addEventListener('gesturestart', (e) => e.preventDefault());

/* ---------------- 初始化 ---------------- */
syncUI(store.state);
requestRender();

// 提供給自動化測試與開發者主控台使用（不含任何網路功能）
window.__APS__ = {
  store,
  getImage,
  getPreviewImage,
  // 依目前狀態即時計算（不依賴上一幀是否已繪製）
  getLayout: () => computeLayout(canvas.width, canvas.height, store.state),
  registerImage,
  importFile,
  loadDemo,
  doExport,
  exportOpts,
  prefs,
  isComparing: () => !!comparing,
  autoAlign: () => autoAlign,
  hair: () => hair,
  showTab,
  saveProject,
  openProject,
  copyImage,
  isDirty,
  pendingRelink,
  renderToCanvas,
  exportComposition,
  renderNow: render,
  canvas,
};
