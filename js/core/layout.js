/**
 * layout.js — 依比較模式與輸出比例計算各區塊位置（純函式）
 *
 * 所有尺寸都以「畫布寬高 W×H 的比例」計算，所以同一份設定
 * 在預覽畫布與高解析度輸出畫布上會得到等比例相同的版面。
 */

export const ASPECTS = {
  '1:1': { w: 1, h: 1, label: '1:1 正方形' },
  '4:5': { w: 4, h: 5, label: '4:5 IG 貼文' },
  '9:16': { w: 9, h: 16, label: '9:16 手機直式' },
  '16:9': { w: 16, h: 9, label: '16:9 簡報' },
  '3:2': { w: 3, h: 2, label: '3:2 攝影' },
};

export const MODES = {
  side: '左右並排',
  stack: '上下排列',
  slider: '滑動比較',
  overlay: '半透明疊合',
};

export const EXPORT_SIZES = [1080, 1920, 2560];

/** 依長邊像素計算輸出尺寸（四捨五入為整數）。 */
export function exportSize(aspectKey, longEdge) {
  const a = ASPECTS[aspectKey] || ASPECTS['1:1'];
  if (a.w >= a.h) return { width: longEdge, height: Math.round((longEdge * a.h) / a.w) };
  return { width: Math.round((longEdge * a.w) / a.h), height: longEdge };
}

/** 在可用空間 (availW × availH) 內放入指定比例的最大矩形。 */
export function fitAspect(aspectKey, availW, availH) {
  const a = ASPECTS[aspectKey] || ASPECTS['1:1'];
  const ratio = a.w / a.h;
  let w = availW;
  let h = w / ratio;
  if (h > availH) {
    h = availH;
    w = h * ratio;
  }
  return { width: Math.max(1, Math.floor(w)), height: Math.max(1, Math.floor(h)) };
}

export function hasCaption(state) {
  const t = state.text;
  return !!(t.show && ((t.procedure || '').trim() || (t.followUp || '').trim()));
}

/**
 * 計算版面。
 * @returns {{unit:number, gap:number, content:Rect, caption:Rect|null,
 *            cells:{before:Rect, after:Rect}, shared:boolean}}
 */
export function computeLayout(W, H, state) {
  const unit = Math.min(W, H); // 文字大小與間距的基準長度
  const gap = Math.round((state.style.gap || 0) * unit);
  const captionH = hasCaption(state) ? Math.round(unit * 0.09) : 0;

  const content = {
    x: gap,
    y: gap,
    w: Math.max(1, W - gap * 2),
    h: Math.max(1, H - gap * 2 - captionH),
  };
  const caption = captionH
    ? { x: 0, y: content.y + content.h, w: W, h: captionH + gap }
    : null;

  let before;
  let after;
  let shared = false;
  if (state.mode === 'side') {
    const cw = (content.w - gap) / 2;
    before = { x: content.x, y: content.y, w: cw, h: content.h };
    after = { x: content.x + cw + gap, y: content.y, w: cw, h: content.h };
  } else if (state.mode === 'stack') {
    const ch = (content.h - gap) / 2;
    before = { x: content.x, y: content.y, w: content.w, h: ch };
    after = { x: content.x, y: content.y + ch + gap, w: content.w, h: ch };
  } else {
    // slider 與 overlay：兩張照片共用同一個格子
    before = { ...content };
    after = { ...content };
    shared = true;
  }
  return { unit, gap, content, caption, cells: { before, after }, shared };
}

/** 滑動比較模式分隔線的 x 座標。 */
export function sliderX(layout, pos) {
  const c = layout.cells.before;
  return c.x + c.w * pos;
}
