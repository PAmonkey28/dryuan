/**
 * interaction.js — 預覽畫布的觸控 / 滑鼠 / 觸控板操作
 *
 * 使用 Pointer Events（同時支援手指、Apple Pencil、滑鼠），
 * 用一個 Map 記錄「目前在螢幕上的每一根手指」：
 *   1 根手指 → 拖曳移動照片（或拖曳參考線、滑動分隔線）
 *   2 根手指 → 雙指縮放（以兩指中點為中心）＋同時平移
 *   觸控板兩指滑動 → 移動；觸控板捏合／滑鼠滾輪 → 以游標位置為中心縮放（見 core/input.js）
 *   按住 Shift 拖曳 → 慢速微調（移動量 1/5）
 * 手勢進行中只更新畫面（commit:false），手指全部離開才存一筆復原紀錄。
 */
import { distance, mapPointBetweenCells, midpoint, panBy, pointInRect, zoomAt } from '../core/geometry.js';
import { wheelAction, wheelDelta, wheelZoomFactor } from '../core/input.js';
import { sliderX } from '../core/layout.js';
import { moveGuide, otherKey, removeGuide } from '../core/state.js';

const TAP_SLOP_CSS = 8;

function withTransform(state, key, t) {
  return { ...state, photos: { ...state.photos, [key]: { ...state.photos[key], ...t } } };
}

/** 平移照片（同步模式下兩張一起） */
export function applyPan(state, key, dx, dy, layout, getImage) {
  let s = state;
  const keys = state.sync ? [key, otherKey(key)] : [key];
  for (const k of keys) {
    const img = getImage(s.photos[k].imageId);
    if (!img) continue;
    s = withTransform(s, k, panBy(s.photos[k], dx, dy, layout.cells[k], img, s.fit));
  }
  return s;
}

/** 以畫布點 (px,py) 為中心縮放（同步模式下，另一張以相對應位置縮放） */
export function applyZoom(state, key, factor, px, py, layout, getImage) {
  let s = state;
  const keys = state.sync ? [key, otherKey(key)] : [key];
  for (const k of keys) {
    const img = getImage(s.photos[k].imageId);
    if (!img) continue;
    const p = k === key ? { x: px, y: py } : mapPointBetweenCells(px, py, layout.cells[key], layout.cells[k]);
    s = withTransform(s, k, zoomAt(s.photos[k], factor, p.x, p.y, layout.cells[k], img, s.fit));
  }
  return s;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} app { getState, setState(next,{commit}), commit, getLayout, getImage,
 *                       setActive(key), onEmptyCellTap(key), setActiveGuide(id|null),
 *                       getWheelMode() → 'auto'|'zoom'|'pan' }
 */
export function attachInteraction(canvas, app) {
  const pointers = new Map();
  let gesture = null;
  let wheelTimer = null;

  const pxPerCss = () => canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  };

  function hitTest(p, pointerType) {
    const s = app.getState();
    const L = app.getLayout();
    if (!L) return null;
    const tol = (pointerType === 'touch' ? 20 : 10) * pxPerCss();
    // 1. 可移動參考線（後加入的在上層）
    for (let i = s.guides.lines.length - 1; i >= 0; i--) {
      const g = s.guides.lines[i];
      const d = g.type === 'h' ? Math.abs(p.y - g.pos * canvas.height) : Math.abs(p.x - g.pos * canvas.width);
      if (d <= tol) return { type: 'guide', id: g.id, axis: g.type };
    }
    // 2. 滑動比較的分隔線
    if (s.mode === 'slider') {
      const c = L.cells.before;
      const x = sliderX(L, s.slider.pos);
      if (Math.abs(p.x - x) <= tol * 1.8 && p.y >= c.y && p.y <= c.y + c.h) return { type: 'divider' };
    }
    // 3. 照片格子
    if (!L.shared) {
      for (const k of ['before', 'after']) if (pointInRect(p.x, p.y, L.cells[k])) return { type: 'photo', key: k };
    } else if (pointInRect(p.x, p.y, L.cells.before)) {
      return { type: 'photo', key: s.active };
    }
    return null;
  }

  function onDown(e) {
    if (e.button !== undefined && e.button > 0) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    const p = toCanvas(e);
    pointers.set(e.pointerId, p);

    if (pointers.size === 1) {
      // 分析工具（區域框、標記點、筆刷）優先處理；它不處理時才是一般的照片拖曳
      if (app.tool && app.tool.down(p, e, pxPerCss())) {
        gesture = { custom: true };
        return;
      }
      const hit = hitTest(p, e.pointerType);
      gesture = { hit, start: p, last: p, moved: false, changed: false };
      if (hit?.type === 'photo' && !app.getLayout().shared && app.getState().active !== hit.key) {
        app.setActive(hit.key);
      }
      if (hit?.type === 'guide') app.setActiveGuide(hit.id);
    } else if (pointers.size === 2 && gesture?.hit?.type === 'photo') {
      const [a, b] = [...pointers.values()];
      gesture.pinch = { dist: distance(a, b), mid: midpoint(a, b) };
      gesture.moved = true;
    }
  }

  function onMove(e) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    e.preventDefault();
    const p = toCanvas(e);
    pointers.set(e.pointerId, p);
    if (gesture.custom) {
      app.tool.move(p, e, pxPerCss());
      return;
    }
    const s = app.getState();
    const L = app.getLayout();
    const hit = gesture.hit;
    if (!hit) return;

    if (!gesture.moved && distance(p, gesture.start) > TAP_SLOP_CSS * pxPerCss()) gesture.moved = true;
    if (!gesture.moved) return;

    if (hit.type === 'guide') {
      const pos = hit.axis === 'h' ? p.y / canvas.height : p.x / canvas.width;
      app.setState(moveGuide(s, hit.id, pos), { commit: false });
      gesture.changed = true;
      return;
    }
    if (hit.type === 'divider') {
      const c = L.cells.before;
      const pos = Math.min(1, Math.max(0, (p.x - c.x) / c.w));
      app.setState({ ...s, slider: { ...s.slider, pos } }, { commit: false });
      gesture.changed = true;
      return;
    }
    if (hit.type !== 'photo') return;
    const key = hit.key;
    if (!app.getImage(s.photos[key].imageId)) return;

    if (pointers.size >= 2 && gesture.pinch) {
      const [a, b] = [...pointers.values()];
      const dist = distance(a, b);
      const mid = midpoint(a, b);
      let next = s;
      if (gesture.pinch.dist > 0 && dist > 0) {
        next = applyZoom(next, key, dist / gesture.pinch.dist, mid.x, mid.y, L, app.getImage);
      }
      next = applyPan(next, key, mid.x - gesture.pinch.mid.x, mid.y - gesture.pinch.mid.y, L, app.getImage);
      gesture.pinch = { dist, mid };
      app.setState(next, { commit: false });
      gesture.changed = true;
    } else if (pointers.size === 1) {
      const slow = e.shiftKey ? 0.2 : 1; // Shift：慢速精細移動
      const dx = (p.x - gesture.last.x) * slow;
      const dy = (p.y - gesture.last.y) * slow;
      app.setState(applyPan(s, key, dx, dy, L, app.getImage), { commit: false });
      gesture.changed = true;
    }
    gesture.last = p;
  }

  function onUp(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.custom) {
      if (pointers.size === 0) {
        gesture = null;
        app.tool.up();
      }
      return;
    }

    if (pointers.size === 1) {
      // 雙指變單指：從剩下那根手指繼續拖曳，避免畫面跳動
      gesture.pinch = null;
      gesture.last = [...pointers.values()][0];
      return;
    }
    if (pointers.size > 0) return;

    const g = gesture;
    gesture = null;
    const s = app.getState();
    if (g.hit?.type === 'guide') {
      const line = s.guides.lines.find((l) => l.id === g.hit.id);
      // 把參考線拖出畫面邊緣即刪除
      if (line && (line.pos <= 0.01 || line.pos >= 0.99)) app.setState(removeGuide(s, line.id), { commit: false });
      app.setActiveGuide(null);
    }
    if (g.changed) app.commit();
    else if (!g.moved && e.type === 'pointerup' && g.hit?.type === 'photo') {
      if (!app.getImage(s.photos[g.hit.key].imageId)) app.onEmptyCellTap(g.hit.key);
    } else if (!g.moved && e.type === 'pointerup' && !g.hit && app.getLayout()?.shared) {
      // 點擊共用格外側：不處理
    }
  }

  function onWheel(e) {
    const p = toCanvas(e);
    const hit = hitTest(p, 'mouse');
    if (!hit || hit.type !== 'photo') return;
    const s = app.getState();
    if (!app.getImage(s.photos[hit.key].imageId)) return;
    e.preventDefault();
    if (!app.getLayout().shared && s.active !== hit.key) app.setActive(hit.key);
    const L = app.getLayout();
    if (wheelAction(e, app.getWheelMode ? app.getWheelMode() : 'auto') === 'pan') {
      const { dx, dy } = wheelDelta(e);
      const k = pxPerCss();
      // 內容跟著手指方向移動（與 Mac「自然捲動」一致）
      app.setState(applyPan(app.getState(), hit.key, -dx * k, -dy * k, L, app.getImage), { commit: false });
    } else {
      app.setState(applyZoom(app.getState(), hit.key, wheelZoomFactor(e), p.x, p.y, L, app.getImage), { commit: false });
    }
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => app.commit(), 350);
  }

  function onHover(e) {
    if (gesture || e.pointerType !== 'mouse') return;
    const toolCursor = app.tool && app.tool.cursor(toCanvas(e), pxPerCss());
    if (toolCursor) {
      canvas.style.cursor = toolCursor;
      return;
    }
    const hit = hitTest(toCanvas(e), 'mouse');
    canvas.style.cursor = !hit ? 'default'
      : hit.type === 'guide' ? (hit.axis === 'h' ? 'row-resize' : 'col-resize')
        : hit.type === 'divider' ? 'ew-resize'
          : app.getImage(app.getState().photos[hit.key].imageId) ? 'grab' : 'pointer';
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', (e) => {
    onHover(e);
    onMove(e);
  });
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('lostpointercapture', (e) => onUp({ ...e, pointerId: e.pointerId, type: 'pointercancel' }));
  canvas.addEventListener('wheel', onWheel, { passive: false });
  // iOS Safari：阻止畫布上的捲動與整頁縮放（Safari 專有的 gesture 事件）
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    canvas.addEventListener(type, (e) => e.preventDefault());
  }

  return {
    get activePointers() {
      return pointers.size;
    },
  };
}
