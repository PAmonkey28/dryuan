import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addGuide, createInitialState, moveGuide, nudge, removeGuide, resetPhoto, setCrop, setImage, setRotation,
  setZoom, swapPhotos, setPath, TRANSIENT_KEYS,
} from '../../js/core/state.js';
import { createStore } from '../../js/core/store.js';
import { History } from '../../js/core/history.js';

const fresh = () => {
  let s = createInitialState();
  s = setImage(s, 'before', 'imgA');
  s = setImage(s, 'after', 'imgB');
  return s;
};

test('兩張照片可獨立調整（非同步模式）', () => {
  let s = fresh();
  s = setZoom(s, 'before', 2);
  s = nudge(s, 'before', 10, 5);
  s = setRotation(s, 'after', 3.5);
  assert.equal(s.photos.before.zoom, 2);
  assert.equal(s.photos.after.zoom, 1);
  assert.equal(s.photos.after.panX, 0);
  assert.equal(s.photos.before.rotation, 0);
  assert.equal(s.photos.after.rotation, 3.5);
});

test('同步模式：縮放與移動同時套用到兩張照片（相對比例），旋轉不同步', () => {
  let s = fresh();
  s = setZoom(s, 'after', 1.5); // 先讓兩張不同
  s = setPath(s, 'sync', true);
  s = setZoom(s, 'before', 2); // before 1 → 2（×2）
  assert.equal(s.photos.before.zoom, 2);
  assert.equal(s.photos.after.zoom, 3);
  s = nudge(s, 'after', 7, -3);
  assert.equal(s.photos.before.panX, 7);
  assert.equal(s.photos.after.panY, -3);
  s = setRotation(s, 'before', 2);
  assert.equal(s.photos.after.rotation, 0);
});

test('交換術前術後：照片與對齊設定一起交換', () => {
  let s = fresh();
  s = setZoom(s, 'before', 2);
  s = setPath(s, 'text.beforeDate', '2026-01-01');
  s = swapPhotos(s);
  assert.equal(s.photos.before.imageId, 'imgB');
  assert.equal(s.photos.after.imageId, 'imgA');
  assert.equal(s.photos.after.zoom, 2);
  assert.equal(s.text.afterDate, '2026-01-01');
});

test('恢復原始設定保留照片', () => {
  let s = fresh();
  s = setZoom(s, 'before', 3);
  s = setCrop(s, 'before', { l: 0.2 });
  s = resetPhoto(s, 'before');
  assert.equal(s.photos.before.zoom, 1);
  assert.equal(s.photos.before.crop.l, 0);
  assert.equal(s.photos.before.imageId, 'imgA');
});

test('參考線新增、移動、刪除', () => {
  let s = addGuide(createInitialState(), 'h');
  const id = s.guides.lines[0].id;
  s = moveGuide(s, id, 1.4);
  assert.equal(s.guides.lines[0].pos, 1);
  s = removeGuide(s, id);
  assert.equal(s.guides.lines.length, 0);
});

test('History：undo / redo / 中途分支 / 上限', () => {
  const h = new History(3);
  h.reset({ v: 0 });
  h.push({ v: 1 }); h.push({ v: 2 });
  assert.equal(h.push({ v: 2 }), false, '相同快照不重複記錄');
  assert.deepEqual(h.undo(), { v: 1 });
  h.push({ v: 9 });
  assert.equal(h.canRedo(), false, '新操作會清除 redo');
  h.push({ v: 10 });
  assert.equal(h.stack.length, 3, '超過上限丟棄最舊');
});

test('Store：手勢過程不記錄，commit 後一次復原', () => {
  const store = createStore(fresh(), { transientKeys: TRANSIENT_KEYS });
  for (let i = 1; i <= 10; i++) store.set(nudge(store.state, 'before', 1, 0), { commit: false });
  store.commit();
  assert.equal(store.state.photos.before.panX, 10);
  store.undo();
  assert.equal(store.state.photos.before.panX, 0);
  store.redo();
  assert.equal(store.state.photos.before.panX, 10);
});

test('Store：未 commit 的變更在 undo 前會先保存，可再 redo 回來', () => {
  const store = createStore(fresh(), { transientKeys: TRANSIENT_KEYS });
  store.set(setZoom(store.state, 'after', 2), { commit: false });
  store.undo();
  assert.equal(store.state.photos.after.zoom, 1);
  store.redo();
  assert.equal(store.state.photos.after.zoom, 2);
});

test('Store：目前選取的照片（active）不受復原影響', () => {
  const store = createStore(fresh(), { transientKeys: TRANSIENT_KEYS });
  store.set(setZoom(store.state, 'before', 2));
  store.set({ ...store.state, active: 'after' }, { commit: false });
  store.undo();
  assert.equal(store.state.active, 'after');
  assert.equal(store.canUndo(), false);
});

test('第一條參考線位於正中央，後續錯開', () => {
  let s = addGuide(createInitialState(), 'v');
  s = addGuide(s, 'v');
  s = addGuide(s, 'v');
  assert.deepEqual(s.guides.lines.map((l) => Math.round(l.pos * 100)), [50, 60, 40]);
});

test('按住比較的暫時畫面：疊合模式切換透明度，其他模式只顯示術前；不修改原 state', async () => {
  const { compareView } = await import('../../js/core/state.js');
  let s = setPath(fresh(), 'mode', 'overlay');
  s = setPath(s, 'overlay.opacity', 0.8);
  const a = compareView(s);
  assert.equal(a.view.overlay.opacity, 0);
  assert.equal(a.showing, 'before');
  assert.equal(compareView(setPath(s, 'overlay.opacity', 0.2)).view.overlay.opacity, 1);
  const b = compareView(fresh());
  assert.equal(b.view.mode, 'overlay');
  assert.equal(b.view.overlay.opacity, 0);
  assert.equal(s.overlay.opacity, 0.8, '原 state 不變');
});
