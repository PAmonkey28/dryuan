/**
 * panel.js — 設定面板的「資料綁定」
 *
 * HTML 元素用 data-* 屬性宣告它對應哪個設定，例如：
 *   <input type="range" data-path="overlay.opacity" data-type="number">
 * 這裡用通用的程式處理所有欄位，新增設定時通常只需改 HTML。
 *
 *  data-path      直接對應 state 路徑
 *  data-photo     對應「目前調整中照片」的 zoom / rotation
 *  data-crop      對應目前照片的裁切（t/b/l/r）
 *  data-choice    一組按鈕，點選後設定 state 路徑
 *  data-out       顯示數值（data-format 決定格式）
 *  data-show-mode 只在特定比較模式顯示
 *  data-num       數字輸入：zoom（%）、rotation（°）、panX/panY（照片寬高的 %）
 */
import { getPath, setCrop, setPan, setPath, setRotation, setZoom } from '../core/state.js';

const FORMATTERS = {
  percent: (v) => `${Math.round(v * 100)}%`,
  percent1: (v) => `${(v * 100).toFixed(1)}%`,
  zoom: (v) => `${Math.round(v * 100)}%`,
  deg: (v) => `${(+v).toFixed(1)}°`,
  signed: (v) => `${v > 0 ? '+' : ''}${v}`,
};

function readValue(el) {
  const type = el.dataset.type;
  if (type === 'bool') return el.checked;
  if (type === 'number') return parseFloat(el.value);
  return el.value;
}

export function bindPanel(root, { store, onActiveChange, getImage = () => null }) {
  const active = () => store.state.active;
  const live = (next) => store.set(next, { commit: false, reason: 'panel' });

  // data-path：一般設定
  root.querySelectorAll('[data-path]').forEach((el) => {
    el.addEventListener('input', () => live(setPath(store.state, el.dataset.path, readValue(el))));
    el.addEventListener('change', () => {
      store.set(setPath(store.state, el.dataset.path, readValue(el)), { commit: false });
      store.commit();
    });
  });

  // data-photo：目前照片的縮放（同步模式會一起縮放）與旋轉
  root.querySelectorAll('[data-photo]').forEach((el) => {
    const apply = () => {
      const v = parseFloat(el.value);
      const s = store.state;
      return el.dataset.photo === 'zoom' ? setZoom(s, active(), v) : setRotation(s, active(), v);
    };
    el.addEventListener('input', () => live(apply()));
    el.addEventListener('change', () => {
      live(apply());
      store.commit();
    });
  });

  // data-crop
  root.querySelectorAll('[data-crop]').forEach((el) => {
    const apply = () => setCrop(store.state, active(), { [el.dataset.crop]: parseFloat(el.value) });
    el.addEventListener('input', () => live(apply()));
    el.addEventListener('change', () => {
      live(apply());
      store.commit();
    });
  });

  // data-step：微調按鈕
  root.querySelectorAll('[data-step]').forEach((el) => {
    el.addEventListener('click', () => {
      const s = store.state;
      const p = s.photos[active()];
      const d = parseFloat(el.dataset.delta);
      const next = el.dataset.step === 'zoom'
        ? setZoom(s, active(), Math.round((p.zoom + d) * 100) / 100)
        : setRotation(s, active(), p.rotation + d);
      store.set(next);
    });
  });

  // data-choice：按鈕組
  root.querySelectorAll('[data-choice]').forEach((group) => {
    group.querySelectorAll('button[data-value]').forEach((btn) => {
      btn.addEventListener('click', () => store.set(setPath(store.state, group.dataset.choice, btn.dataset.value)));
    });
  });

  // data-active-switch：選擇調整術前或術後
  root.querySelectorAll('[data-active-switch]').forEach((group) => {
    group.querySelectorAll('button[data-key]').forEach((btn) => {
      btn.addEventListener('click', () => onActiveChange(btn.dataset.key));
    });
  });

  // data-num：直接輸入數值（按 Enter 或離開欄位時套用；上下鍵可微調）
  const numToState = (el) => {
    const v = parseFloat(el.value);
    if (!Number.isFinite(v)) return null;
    const s = store.state;
    const key = active();
    const field = el.dataset.num;
    if (field === 'zoom') return setZoom(s, key, v / 100);
    if (field === 'rotation') return setRotation(s, key, v);
    const img = getImage(s.photos[key].imageId);
    if (!img) return null;
    return setPan(s, key, field, (v / 100) * (field === 'panX' ? img.width : img.height));
  };
  root.querySelectorAll('[data-num]').forEach((el) => {
    el.addEventListener('change', () => {
      const next = numToState(el);
      if (next) store.set(next);
      else sync(store.state); // 無效數值：恢復顯示目前設定
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') el.blur();
      if (e.key === 'Escape') {
        sync(store.state);
        el.blur();
      }
    });
  });

  /** 依 state 更新所有欄位顯示（正在輸入的欄位不覆寫，避免游標跳動） */
  function sync(state) {
    const photo = state.photos[state.active];
    root.querySelectorAll('[data-path]').forEach((el) => {
      if (el === document.activeElement && el.type !== 'range' && el.type !== 'checkbox') return;
      const v = getPath(state, el.dataset.path);
      if (el.dataset.type === 'bool') el.checked = !!v;
      else if (el.type === 'color') el.value = /^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff';
      else if (String(el.value) !== String(v ?? '')) el.value = v ?? '';
    });
    root.querySelectorAll('[data-photo]').forEach((el) => {
      el.value = photo[el.dataset.photo];
    });
    root.querySelectorAll('[data-crop]').forEach((el) => {
      el.value = photo.crop[el.dataset.crop];
    });
    const img = getImage(photo.imageId);
    root.querySelectorAll('[data-num]').forEach((el) => {
      if (el === document.activeElement) return;
      const f = el.dataset.num;
      let v;
      if (f === 'zoom') v = Math.round(photo.zoom * 1000) / 10;
      else if (f === 'rotation') v = Math.round(photo.rotation * 100) / 100;
      else v = img ? Math.round((photo[f] / (f === 'panX' ? img.width : img.height)) * 1000) / 10 : '';
      el.value = v;
      el.disabled = !img;
    });
    root.querySelectorAll('[data-choice]').forEach((group) => {
      const v = getPath(state, group.dataset.choice);
      group.querySelectorAll('button[data-value]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
    });
    root.querySelectorAll('[data-active-switch] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === state.active)));
    root.querySelectorAll('[data-out]').forEach((el) => {
      const path = el.dataset.out;
      const v = path.startsWith('photo.') ? photo[path.slice(6)] : getPath(state, path);
      el.textContent = (FORMATTERS[el.dataset.format] || String)(v);
    });
    const shared = state.mode === 'slider' || state.mode === 'overlay';
    root.querySelectorAll('[data-show-mode]').forEach((el) => {
      el.hidden = el.dataset.showMode !== state.mode;
    });
    root.querySelectorAll('[data-show-shared]').forEach((el) => {
      el.hidden = !shared;
    });
    const hasImage = !!(getImage(state.photos.before.imageId) || getImage(state.photos.after.imageId));
    root.querySelectorAll('[data-show-has-image]').forEach((el) => {
      el.hidden = !hasImage;
    });
  }

  return { sync };
}
