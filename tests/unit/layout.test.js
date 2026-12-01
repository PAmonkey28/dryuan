import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASPECTS, computeLayout, exportSize, fitAspect, EXPORT_SIZES } from '../../js/core/layout.js';
import { createInitialState, setPath } from '../../js/core/state.js';

test('所有輸出比例 × 解析度：長邊等於指定像素且比例正確', () => {
  for (const key of Object.keys(ASPECTS)) {
    for (const L of EXPORT_SIZES) {
      const { width, height } = exportSize(key, L);
      assert.equal(Math.max(width, height), L, `${key}@${L}`);
      const a = ASPECTS[key];
      assert.ok(Math.abs(width / height - a.w / a.h) < 0.002, `${key}@${L} ratio`);
    }
  }
  assert.deepEqual(exportSize('4:5', 1080), { width: 864, height: 1080 });
  assert.deepEqual(exportSize('16:9', 1920), { width: 1920, height: 1080 });
});

test('fitAspect 在可用空間內放入最大比例矩形', () => {
  assert.deepEqual(fitAspect('16:9', 1000, 1000), { width: 1000, height: 562 });
  assert.deepEqual(fitAspect('9:16', 1000, 800), { width: 450, height: 800 });
});

test('左右並排：兩格大小相同且不重疊', () => {
  const s = createInitialState();
  const L = computeLayout(1000, 800, s);
  const { before, after } = L.cells;
  assert.equal(before.w, after.w); assert.equal(before.h, after.h);
  assert.ok(before.x + before.w <= after.x);
  assert.equal(L.shared, false);
});

test('上下排列：兩格大小相同且上下排列', () => {
  const s = setPath(createInitialState(), 'mode', 'stack');
  const { before, after } = computeLayout(900, 1600, s).cells;
  assert.equal(before.h, after.h);
  assert.ok(before.y + before.h <= after.y);
});

test('滑動 / 疊合模式共用同一格子', () => {
  for (const mode of ['slider', 'overlay']) {
    const L = computeLayout(1000, 1000, setPath(createInitialState(), 'mode', mode));
    assert.deepEqual(L.cells.before, L.cells.after);
    assert.equal(L.shared, true);
  }
});

test('版面與畫布尺寸成比例（預覽與輸出一致的基礎）', () => {
  let s = createInitialState();
  s = setPath(s, 'text.procedure', '下眼瞼整形');
  const a = computeLayout(500, 625, s);
  const b = computeLayout(2000, 2500, s);
  const k = 4;
  for (const key of ['before', 'after']) {
    for (const p of ['x', 'y', 'w', 'h']) {
      assert.ok(Math.abs(a.cells[key][p] * k - b.cells[key][p]) <= k * 1.01, `${key}.${p}`);
    }
  }
  assert.ok(a.caption && b.caption);
});

test('間距為 0 時照片填滿整個內容區', () => {
  const s = setPath(createInitialState(), 'style.gap', 0);
  const L = computeLayout(1000, 500, s);
  assert.equal(L.cells.before.x, 0);
  assert.equal(L.cells.after.x + L.cells.after.w, 1000);
});
