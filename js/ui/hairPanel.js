/**
 * hairPanel.js — 頭髮覆蓋比較（頭頂、髮際線、分線照片）
 *
 * 流程：① 兩點對齊 → ② 共用顯示設定 → ③ 選定比較區域 → ④ 鎖定並標色、人工修正 → 結果與紀錄
 *
 * 「鎖定」時，把兩張照片在比較區域內的像素各取樣成一張相同大小的分析圖（長邊 512 像素），
 * 之後的門檻、修正、統計都只依這份取樣，因此結果可重現、可追溯。
 * 分析圖與原照片的對應關係（仿射矩陣）也一併保存，標色圖層因此能貼在照片上顯示。
 */
import { alignPoints } from '../core/landmarkAlign.js';
import { applyMatrix, cropRect, invertMatrix, multiplyMatrix, photoMatrix, pointInRect } from '../core/geometry.js';
import {
  analyze, C_HAIR, C_NONE, C_SCALP, describeChange, LIMITS, luminanceFromRGBA, paintStroke, pts, rleEncode, SENS_DELTA,
  shapeMask, suggestSharedThreshold,
} from '../core/hairAnalysis.js';
import { setPath } from '../core/state.js';
import { roiRect, SCALP_TINT } from '../render/renderer.js';

const HAIR_KEYS = ['before', 'after'];
const HAIR_LABEL = { before: '療程前', after: '療程後' };
const RASTER_LONG = 512;
const UNDO_LIMIT = 25;
const CONDITIONS = [
  ['light', '光線與曝光相同（無閃光、無反光）'],
  ['dry', '頭髮乾濕狀態相同'],
  ['comb', '分線與梳理方式相同'],
  ['length', '髮長相近'],
  ['dye', '髮色相同（期間未染髮）'],
  ['fiber', '未使用增髮纖維、遮瑕或造型品'],
];

export function attachHair({ store, getImage, getLayout, isActive, requestRender, toast, setMode, download }) {
  const $ = (id) => document.getElementById(id);
  const points = new Map(); // imageId → [{x,y}]（影像像素座標）
  let picking = null; // 標記點對齊進行中：{ step }
  let lastPickNote = '';
  let session = null; // 鎖定後的分析資料
  let tool = 'move';
  let brush = 10;
  let drag = null;
  let result = null;

  const img = (key) => getImage(store.state.photos[key].imageId);
  const matrix = (key, L = getLayout()) => photoMatrix(L.cells[key], img(key), store.state.photos[key], store.state.fit);

  /* ---------------- ① 兩點對齊 ---------------- */
  let pickCount = 2; // 每張照片的標記點數量（2–4）
  const pickSteps = () => [...Array(pickCount)].map((_, i) => ['before', i]).concat([...Array(pickCount)].map((_, i) => ['after', i]));
  document.querySelectorAll('#hair-pick-count button').forEach((b) => b.addEventListener('click', () => {
    pickCount = +b.dataset.count;
    picking = null;
    pickStatus();
    requestRender();
  }));
  function pickStatus() {
    const el = $('hair-pick-status');
    if (!picking) {
      const n = HAIR_KEYS.map((k) => (points.get(store.state.photos[k].imageId) || []).length);
      document.querySelectorAll('#hair-pick-count button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.count === pickCount)));
      el.textContent = n[0] >= 2 && n[0] === n[1] ? `已標記兩張照片各 ${n[0]} 個標記點。${lastPickNote}` : `在兩張照片上依相同順序各點選 ${pickCount} 個固定標記（例如髮旋中心、痣、疤痕、髮際線轉角、肚臍）。`;
      $('hair-pick').textContent = '開始標記';
      return;
    }
    const [key, i] = pickSteps()[picking.step];
    el.textContent = `請在「${HAIR_LABEL[key]}」照片上點選標記 ${i + 1}（${picking.step + 1}／${pickCount * 2}）`;
    $('hair-pick').textContent = '取消標記';
  }
  function startPicking() {
    if (picking) {
      picking = null;
      pickStatus();
      requestRender();
      return;
    }
    if (!img('before') || !img('after')) {
      toast('請先匯入兩張照片', { error: true });
      return;
    }
    if (getLayout().shared) setMode('side');
    for (const k of HAIR_KEYS) points.delete(store.state.photos[k].imageId);
    lastPickNote = '';
    picking = { step: 0 };
    pickStatus();
    requestRender();
  }
  function addPoint(p) {
    const [key, i] = pickSteps()[picking.step];
    const L = getLayout();
    if (!pointInRect(p.x, p.y, L.cells[key])) {
      toast(`請點在「${HAIR_LABEL[key]}」照片上`);
      return;
    }
    const im = img(key);
    const q = applyMatrix(invertMatrix(matrix(key, L)), p.x, p.y);
    const id = store.state.photos[key].imageId;
    const list = points.get(id) || [];
    list[i] = { x: q.x + im.width / 2, y: q.y + im.height / 2 };
    points.set(id, list);
    picking.step += 1;
    if (picking.step >= pickCount * 2) {
      picking = null;
      applyTwoPoint();
    }
    pickStatus();
    requestRender();
  }
  function applyTwoPoint() {
    const s = store.state;
    try {
      const before = points.get(s.photos.before.imageId) || [];
      const after = points.get(s.photos.after.imageId) || [];
      if (before.length < 2 || before.length !== after.length) throw new Error('兩張照片需要相同數量（至少 2 個）的標記點');
      const im = img('before');
      const far = Math.max(...before.map((p) => Math.hypot(p.x - before[0].x, p.y - before[0].y)));
      if (far < Math.max(im.width, im.height) * 0.02) throw new Error('標記點距離太近，請選擇相距較遠的標記');
      const L = getLayout();
      const r = alignPoints({ state: s, layout: L, images: { before: im, after: img('after') }, before, after });
      store.set({ ...s, photos: { ...s.photos, after: { ...s.photos.after, ...r.after } } });
      // 各點偏差：以標記點分布範圍的百分比表示（2 點時必為 0）
      const span = Math.max(...r.targets.map((p) => Math.hypot(p.x - r.targets[0].x, p.y - r.targets[0].y))) || 1;
      const pct = r.residuals.map((d) => (d / span) * 100);
      const worst = pct.indexOf(Math.max(...pct));
      lastPickNote = before.length > 2
        ? ` 各點偏差：${pct.map((v, i) => `${i + 1} 號 ${v.toFixed(1)}%`).join('、')}。${pct[worst] > 4 ? `${worst + 1} 號標記偏差較大，可能點錯位置，或兩張照片的視角不同。` : ''}`
        : '';
      toast(`已依 ${before.length} 個標記點對齊：療程後照片旋轉 ${r.after.rotation.toFixed(1)}°、縮放 ${(r.after.zoom * 100).toFixed(0)}%。按「復原」可回到對齊前。`, { ms: 5000 });
      return { ...r, report: { rotationAfter: r.after.rotation, zoomAfter: r.after.zoom, residualPercent: pct } };
    } catch (err) {
      toast(err.message, { error: true });
      return null;
    }
  }
  $('hair-pick').addEventListener('click', startPicking);
  $('hair-pick-clear').addEventListener('click', () => {
    picking = null;
    for (const k of HAIR_KEYS) points.delete(store.state.photos[k].imageId);
    pickStatus();
    requestRender();
  });

  /* ---------------- ④ 鎖定：取樣分析圖 ---------------- */
  function sample(key, L, w, h, k) {
    const im = img(key);
    const st = store.state.photos[key];
    const r = roiRect(L.cells[key], store.state.hair.roi);
    // 分析圖座標 (u,v) → 畫布座標 → 影像座標（以影像中心為原點）
    const toCanvas = { a: 1 / k, b: 0, c: 0, d: 1 / k, e: r.x, f: r.y };
    const affine = multiplyMatrix(invertMatrix(photoMatrix(L.cells[key], im, st, store.state.fit)), toCanvas);
    const inv = invertMatrix(affine);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(inv.a, inv.b, inv.c, inv.d, inv.e, inv.f);
    const cr = cropRect(im, st.crop); // 被裁切掉的部分不取樣（保持透明 → 不計入）
    const kk = im.canvas.width / im.width;
    ctx.drawImage(im.canvas, cr.sx * kk, cr.sy * kk, cr.sw * kk, cr.sh * kk, cr.dx, cr.dy, cr.sw, cr.sh);
    const data = ctx.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3] === 255 ? 1 : 0;
    return { lum: luminanceFromRGBA(data), alpha, affine };
  }

  function lock() {
    if (!img('before') || !img('after')) {
      toast('請先匯入兩張照片', { error: true });
      return null;
    }
    if (getLayout().shared) setMode('side');
    const s = store.state;
    const L = getLayout();
    const rB = roiRect(L.cells.before, s.hair.roi);
    const k = RASTER_LONG / Math.max(rB.w, rB.h);
    const w = Math.max(16, Math.round(rB.w * k));
    const h = Math.max(16, Math.round(rB.h * k));
    const sb = sample('before', L, w, h, k);
    const sa = sample('after', L, w, h, k);
    const shape = shapeMask(w, h, s.hair.roi.shape);
    const base = new Uint8Array(w * h); // 形狀內、且兩張照片都有影像的像素
    for (let i = 0; i < base.length; i++) base[i] = shape[i] && sb.alpha[i] && sa.alpha[i] ? 1 : 0;
    const sug = suggestSharedThreshold(sb.lum, sa.lum, base);
    session = {
      w, h, shape: s.hair.roi.shape, base,
      valid: base.slice(),
      excl: new Uint8Array(w * h),
      lum: { before: sb.lum, after: sa.lum },
      corr: { before: new Uint8Array(w * h), after: new Uint8Array(w * h) },
      affine: { before: sb.affine, after: sa.affine },
      overlay: { before: null, after: null },
      labels: null,
      threshold: sug.threshold,
      suggested: sug.threshold,
      separability: sug.separability,
      undo: [],
      redo: [],
      lockedAt: new Date().toISOString(),
      snapshot: {
        mode: s.mode, aspect: s.aspect, fit: s.fit, roi: { ...s.hair.roi },
        photos: Object.fromEntries(HAIR_KEYS.map((key) => {
          const { imageId, ...t } = s.photos[key];
          const im = img(key);
          return [key, { name: im.name, width: im.width, height: im.height, transform: t }];
        })),
        points: Object.fromEntries(HAIR_KEYS.map((key) => [key, points.get(s.photos[key].imageId) || null])),
      },
    };
    if (!s.hair.showMask) store.set(setPath(s, 'hair.showMask', true), { commit: false });
    recompute();
    syncPanel();
    return result;
  }

  function unlock() {
    session = null;
    result = null;
    setTool('move');
    syncPanel();
    requestRender();
  }

  /* ---------------- 標色圖層與統計 ---------------- */
  function buildOverlay(key) {
    const { w, h, lum, corr, valid, base, threshold } = session;
    const c = session.overlay[key] || document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const id = ctx.createImageData(w, h);
    const d = id.data;
    const l = lum[key];
    const co = corr[key];
    for (let i = 0, j = 0; i < l.length; i++, j += 4) {
      if (!base[i]) continue;
      if (!valid[i]) { // 排除區域：灰色
        d[j] = 110; d[j + 1] = 110; d[j + 2] = 110; d[j + 3] = 170;
        continue;
      }
      const cv = co[i];
      const scalp = cv === C_SCALP ? true : cv === C_HAIR ? false : l[i] > threshold;
      if (scalp) {
        d[j] = SCALP_TINT[0]; d[j + 1] = SCALP_TINT[1]; d[j + 2] = SCALP_TINT[2]; d[j + 3] = cv === C_SCALP ? 190 : 135;
      } else if (cv === C_HAIR) { // 人工改標為頭髮：淡青色，方便辨識修正過的位置
        d[j] = 0; d[j + 1] = 200; d[j + 2] = 255; d[j + 3] = 90;
      }
    }
    ctx.putImageData(id, 0, 0);
    session.overlay[key] = c;
  }

  function recompute() {
    if (!session) return;
    const { w, h, lum, corr, valid, threshold, separability } = session;
    result = analyze({ lumB: lum.before, lumA: lum.after, w, h, valid, corrB: corr.before, corrA: corr.after, threshold, separability });
    session.labels = {
      before: `可見頭皮 ${(result.before.ratio * 100).toFixed(1)}%`,
      after: `可見頭皮 ${(result.after.ratio * 100).toFixed(1)}%`,
    };
    for (const k of HAIR_KEYS) buildOverlay(k);
    showResult();
    requestRender();
  }

  function unconfirmed() {
    return CONDITIONS.filter(([id]) => !document.querySelector(`[data-cond="${id}"]`).checked).map(([, text]) => text);
  }

  function showResult() {
    const box = $('hair-result');
    box.textContent = '';
    if (!session || !result) {
      box.hidden = true;
      return;
    }
    const add = (tag, text, cls) => {
      const el = document.createElement(tag);
      el.textContent = text;
      if (cls) el.className = cls;
      box.appendChild(el);
      return el;
    };
    const r = result;
    const pending = unconfirmed();
    const ok = r.quantifiable && pending.length === 0;
    add('div', ok ? '可計算（待驗證的輔助指標）' : '適合視覺比較，不宜計算變化比例', ok ? 'verdict ok' : 'verdict no');
    if (r.quantifiable) {
      add('div', describeChange(r), 'main');
      add('div', `門檻 ±${SENS_DELTA} 時的變化範圍：${pts(r.changeMin)} ～ ${pts(r.changeMax)}`);
    } else {
      add('div', `可見頭皮比例（僅供參考）：療程前 ${(r.before.ratio * 100).toFixed(1)}%、療程後 ${(r.after.ratio * 100).toFixed(1)}%`);
    }
    add('div', `有效比較區域 ${r.before.valid.toLocaleString()} 像素；人工修正：療程前 ${(r.before.correctedRatio * 100).toFixed(1)}%、療程後 ${(r.after.correctedRatio * 100).toFixed(1)}%`);
    const list = [...r.blocking, ...r.warnings];
    if (pending.length) list.push(`尚未確認拍攝條件一致：${pending.map((t) => t.replace(/（.*）/, '')).join('、')}`);
    if (list.length) {
      const ul = document.createElement('ul');
      for (const t of list) {
        const li = document.createElement('li');
        li.className = 'warn';
        li.textContent = t;
        ul.appendChild(li);
      }
      box.appendChild(ul);
    }
    add('div', '此數字反映「頭皮被遮蓋的程度」，會受髮長、髮流、分線、梳理與光線影響，不等於毛髮密度或髮量。重拍誤差尚未驗證前，請勿作為療效結論。', 'fine');
    box.hidden = false;
  }

  /* ---------------- 人工修正：筆刷、復原 ---------------- */
  function snapshotLayers() {
    return { b: session.corr.before.slice(), a: session.corr.after.slice(), e: session.excl.slice() };
  }
  function restoreLayers(s) {
    session.corr.before = s.b;
    session.corr.after = s.a;
    session.excl = s.e;
    refreshValid();
  }
  function refreshValid() {
    const { base, excl, valid } = session;
    for (let i = 0; i < valid.length; i++) valid[i] = base[i] && !excl[i] ? 1 : 0;
  }
  function undo() {
    if (!session || !session.undo.length) return false;
    session.redo.push(snapshotLayers());
    restoreLayers(session.undo.pop());
    recompute();
    syncPanel();
    return true;
  }
  function redo() {
    if (!session || !session.redo.length) return false;
    session.undo.push(snapshotLayers());
    restoreLayers(session.redo.pop());
    recompute();
    syncPanel();
    return true;
  }

  /** 畫布座標 → 某張照片的分析圖座標 */
  function toRaster(key, p, L) {
    const q = applyMatrix(invertMatrix(matrix(key, L)), p.x, p.y);
    return applyMatrix(invertMatrix(session.affine[key]), q.x, q.y);
  }
  function strokeTo(p) {
    const L = getLayout();
    const key = drag.key;
    const r = toRaster(key, p, L);
    const { w, h, base } = session;
    const from = drag.last || r;
    let changed;
    if (tool === 'exclude') changed = paintStroke(session.excl, w, h, from.x, from.y, r.x, r.y, brush, 1, base);
    else if (tool === 'erase') {
      const a = paintStroke(session.corr[key], w, h, from.x, from.y, r.x, r.y, brush, C_NONE, base);
      const b = paintStroke(session.excl, w, h, from.x, from.y, r.x, r.y, brush, 0, base);
      changed = a || b;
    } else changed = paintStroke(session.corr[key], w, h, from.x, from.y, r.x, r.y, brush, tool === 'scalp' ? C_SCALP : C_HAIR, session.valid);
    drag.last = r;
    if (changed) {
      drag.changed = true;
      if (tool === 'exclude' || tool === 'erase') {
        refreshValid();
        for (const k of HAIR_KEYS) buildOverlay(k);
      } else buildOverlay(key);
      requestRender();
    }
  }

  /* ---------------- 畫布上的操作（由 interaction.js 轉交） ---------------- */
  function cellAt(p, L) {
    if (L.shared) return pointInRect(p.x, p.y, L.cells.before) ? store.state.active : null;
    return HAIR_KEYS.find((k) => pointInRect(p.x, p.y, L.cells[k])) || null;
  }
  /** 比較區域的點擊判定：四個角落（調整大小）或內部（移動） */
  function roiHit(p, L, tol) {
    for (const key of L.shared ? [store.state.active] : HAIR_KEYS) {
      const r = roiRect(L.cells[key], store.state.hair.roi);
      const corners = { nw: [r.x, r.y], ne: [r.x + r.w, r.y], sw: [r.x, r.y + r.h], se: [r.x + r.w, r.y + r.h] };
      for (const [name, [cx, cy]] of Object.entries(corners)) {
        if (Math.abs(p.x - cx) <= tol && Math.abs(p.y - cy) <= tol) return { key, part: name };
      }
      if (pointInRect(p.x, p.y, r)) return { key, part: 'move' };
    }
    return null;
  }
  const roiEditable = () => isActive() && !session && store.state.hair.showRoi && !picking;

  const canvasTool = {
    down(p, e, pxPerCss) {
      const L = getLayout();
      if (picking) {
        addPoint(p);
        drag = { type: 'pick' };
        return true;
      }
      if (session && tool !== 'move' && isActive()) {
        const key = cellAt(p, L);
        if (!key || !img(key)) return false;
        session.undo.push(snapshotLayers());
        if (session.undo.length > UNDO_LIMIT) session.undo.shift();
        session.redo = [];
        drag = { type: 'brush', key, last: null, changed: false };
        strokeTo(p);
        return true;
      }
      if (roiEditable()) {
        const hit = roiHit(p, L, (e.pointerType === 'touch' ? 22 : 12) * pxPerCss);
        if (!hit) return false;
        drag = { type: 'roi', ...hit, start: p, roi0: { ...store.state.hair.roi }, cell: L.cells[hit.key] };
        return true;
      }
      return false;
    },
    move(p) {
      if (!drag) return;
      if (drag.type === 'brush') strokeTo(p);
      else if (drag.type === 'roi') {
        const dx = (p.x - drag.start.x) / drag.cell.w;
        const dy = (p.y - drag.start.y) / drag.cell.h;
        const r0 = drag.roi0;
        let { x, y, w, h } = r0;
        const MIN = 0.05;
        if (drag.part === 'move') {
          x = Math.min(1 - w, Math.max(0, r0.x + dx));
          y = Math.min(1 - h, Math.max(0, r0.y + dy));
        } else {
          let x2 = r0.x + r0.w;
          let y2 = r0.y + r0.h;
          if (drag.part.includes('w')) x = Math.min(x2 - MIN, Math.max(0, r0.x + dx));
          if (drag.part.includes('e')) x2 = Math.max(x + MIN, Math.min(1, x2 + dx));
          if (drag.part.includes('n')) y = Math.min(y2 - MIN, Math.max(0, r0.y + dy));
          if (drag.part.includes('s')) y2 = Math.max(y + MIN, Math.min(1, y2 + dy));
          w = x2 - x;
          h = y2 - y;
        }
        store.set(setPath(store.state, 'hair.roi', { ...r0, x, y, w, h }), { commit: false });
      }
    },
    up() {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.type === 'roi') store.commit();
      if (d.type === 'brush') {
        if (!d.changed) session.undo.pop();
        else recompute();
        syncPanel();
      }
    },
    cursor(p, pxPerCss) {
      if (picking) return 'crosshair';
      if (session && tool !== 'move' && isActive()) return cellAt(p, getLayout()) ? 'crosshair' : null;
      if (roiEditable()) {
        const hit = roiHit(p, getLayout(), 12 * pxPerCss);
        if (!hit) return null;
        return hit.part === 'move' ? 'move' : hit.part === 'nw' || hit.part === 'se' ? 'nwse-resize' : 'nesw-resize';
      }
      return null;
    },
  };

  /* ---------------- 面板控制 ---------------- */
  function setTool(t) {
    tool = t;
    document.querySelectorAll('#hair-tools button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  }
  function syncPanel() {
    $('hair-session').hidden = !session;
    $('hair-lock').hidden = !!session;
    $('hair-roi-fields').classList.toggle('locked', !!session);
    if (session) {
      $('hair-threshold').value = session.threshold;
      $('hair-threshold-out').textContent = `${session.threshold}（建議 ${session.suggested}）`;
      $('hair-undo').disabled = !session.undo.length;
      $('hair-redo').disabled = !session.redo.length;
    }
    showResult();
    pickStatus();
  }
  $('hair-lock').addEventListener('click', lock);
  $('hair-unlock').addEventListener('click', unlock);
  $('hair-threshold').addEventListener('input', (e) => {
    if (!session) return;
    session.threshold = Math.round(+e.target.value);
    recompute();
    syncPanel();
  });
  $('hair-suggest').addEventListener('click', () => {
    if (!session) return;
    session.threshold = session.suggested;
    recompute();
    syncPanel();
  });
  document.querySelectorAll('#hair-tools button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('hair-brush').addEventListener('input', (e) => {
    brush = +e.target.value;
  });
  $('hair-undo').addEventListener('click', undo);
  $('hair-redo').addEventListener('click', redo);
  const condBox = $('hair-conditions');
  for (const [id, text] of CONDITIONS) {
    const label = document.createElement('label');
    label.className = 'check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.cond = id;
    cb.addEventListener('change', showResult);
    label.append(cb, ` ${text}`);
    condBox.appendChild(label);
  }

  /** 分析紀錄：所有參數、區域、對齊與人工修正，足以重現結果 */
  function record() {
    if (!session || !result) return null;
    const round = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v)));
    return round({
      app: 'aesthetic-photo-studio',
      kind: 'scalp-visibility-analysis',
      note: '可見頭皮比例為待驗證的影像指標，不等於毛髮密度；需先以同日重拍評估量測誤差。',
      createdAt: new Date().toISOString(),
      lockedAt: session.lockedAt,
      method: {
        metric: '可見頭皮比例 = 判定為頭皮的像素 ÷ 有效比較區域的像素',
        classifier: '原始像素亮度（Rec.601）> 門檻 → 頭皮；兩張照片共用同一門檻；未做亮度均衡',
        threshold: session.threshold,
        suggestedThreshold: session.suggested,
        sensitivityDelta: SENS_DELTA,
        limits: LIMITS,
        raster: { width: session.w, height: session.h, shape: session.shape },
      },
      source: session.snapshot,
      conditionsConfirmed: Object.fromEntries(CONDITIONS.map(([id]) => [id, document.querySelector(`[data-cond="${id}"]`).checked])),
      result: {
        before: result.before, after: result.after, change: result.change, changeMin: result.changeMin, changeMax: result.changeMax,
        quantifiable: result.quantifiable && unconfirmed().length === 0, blocking: result.blocking, warnings: result.warnings, quality: result.quality,
      },
      corrections: {
        encoding: 'rle [value,count,…]；0=自動 1=頭皮 2=頭髮；excluded: 1=排除',
        before: rleEncode(session.corr.before), after: rleEncode(session.corr.after), excluded: rleEncode(session.excl),
      },
    });
  }
  $('hair-record').addEventListener('click', () => {
    const rec = record();
    if (!rec) return;
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    download(new Blob([JSON.stringify(rec, null, 1)], { type: 'application/json' }), `APS_scalp-analysis_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`);
    toast('已下載分析紀錄（不含照片）');
  });

  // 照片被更換或清除時，鎖定的分析不再對應目前的照片 → 自動解除
  let lastIds = HAIR_KEYS.map((k) => store.state.photos[k].imageId).join('|');
  store.subscribe((s) => {
    const ids = HAIR_KEYS.map((k) => s.photos[k].imageId).join('|');
    $('hair-stale').hidden = !api.alignmentChanged(s);
    if (ids !== lastIds) {
      lastIds = ids;
      picking = null;
      if (session) {
        unlock();
        toast('照片已變更，已解除頭髮分析的鎖定');
      } else pickStatus();
    }
  });

  setTool('move');
  syncPanel();

  const api = {
    tool: canvasTool,
    lock,
    unlock,
    undo,
    redo,
    record,
    applyTwoPoint,
    points,
    canUndo: () => !!(session && session.undo.length),
    canRedo: () => !!(session && session.redo.length),
    get session() {
      return session;
    },
    get result() {
      return result;
    },
    setTool,
    setThreshold(t) {
      if (!session) return;
      session.threshold = t;
      recompute();
      syncPanel();
    },
    /** 提供給繪製模組的資料 */
    drawInfo(state, { forExport = false } = {}) {
      if (forExport) return session && state.hair.exportMask && state.hair.showMask ? { session } : null;
      const pts2 = Object.fromEntries(HAIR_KEYS.map((k) => [k, points.get(state.photos[k].imageId) || null]));
      return { session, showRoi: state.hair.showRoi && isActive(), points: pts2.before || pts2.after ? pts2 : null };
    },
    /** 對齊在鎖定後是否被更動（提醒使用者重新鎖定） */
    alignmentChanged(state) {
      if (!session) return false;
      return HAIR_KEYS.some((k) => {
        const { imageId, ...t } = state.photos[k];
        return JSON.stringify(t) !== JSON.stringify(session.snapshot.photos[k].transform);
      });
    },
  };
  return api;
}
