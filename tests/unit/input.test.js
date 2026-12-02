import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyWheel, wheelAction, wheelDelta, wheelZoomFactor } from '../../js/core/input.js';

const ev = (o) => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });

// 實際瀏覽器的典型數值
const winMouse = ev({ deltaY: 100, wheelDeltaY: -120 }); // Windows Chrome 滑鼠滾輪一格
const macMouse = ev({ deltaY: 4, wheelDeltaY: -120 }); // Mac Chrome 滑鼠滾輪慢速一格
const ffMouse = ev({ deltaY: 3, deltaMode: 1 }); // Firefox 以「行」為單位
const trackpadV = ev({ deltaY: 7.5, wheelDeltaY: -22.5 }); // Mac 觸控板兩指上下滑
const trackpadH = ev({ deltaX: -12, deltaY: 1, wheelDeltaY: -3 }); // 兩指斜向滑
const pinch = ev({ deltaY: -3.2, ctrlKey: true, wheelDeltaY: 9.6 }); // 觸控板捏合

test('分辨滑鼠滾輪與觸控板', () => {
  assert.equal(classifyWheel(winMouse), 'mouse');
  assert.equal(classifyWheel(macMouse), 'mouse');
  assert.equal(classifyWheel(ffMouse), 'mouse');
  assert.equal(classifyWheel(trackpadV), 'trackpad');
  assert.equal(classifyWheel(trackpadH), 'trackpad');
  assert.equal(classifyWheel(ev({ deltaY: 0.75 })), 'trackpad', '無 wheelDeltaY 時以小數判斷');
});

test('自動模式：滑鼠滾輪縮放、觸控板滑動移動、捏合縮放', () => {
  assert.equal(wheelAction(winMouse, 'auto'), 'zoom');
  assert.equal(wheelAction(trackpadV, 'auto'), 'pan');
  assert.equal(wheelAction(trackpadH, 'auto'), 'pan');
  assert.equal(wheelAction(pinch, 'auto'), 'zoom');
});

test('Ctrl / ⌘ / Alt + 滾輪一律縮放；Shift + 滾輪移動', () => {
  for (const mode of ['auto', 'zoom', 'pan']) {
    assert.equal(wheelAction({ ...trackpadV, altKey: true }, mode), 'zoom');
    assert.equal(wheelAction({ ...winMouse, ctrlKey: true }, mode), 'zoom');
    assert.equal(wheelAction({ ...winMouse, metaKey: true }, mode), 'zoom');
  }
  assert.equal(wheelAction({ ...winMouse, shiftKey: true }, 'zoom'), 'pan');
});

test('固定模式', () => {
  assert.equal(wheelAction(trackpadV, 'zoom'), 'zoom');
  assert.equal(wheelAction(winMouse, 'pan'), 'pan');
});

test('位移換算：行模式 ×16；Shift+滾輪轉為水平', () => {
  assert.deepEqual(wheelDelta(ffMouse), { dx: 0, dy: 48 });
  assert.deepEqual(wheelDelta({ ...winMouse, shiftKey: true }), { dx: 100, dy: 0 });
});

test('滑鼠滾輪一格約 12%，往上滾放大', () => {
  const f = wheelZoomFactor(ev({ deltaY: -100 }));
  assert.ok(f > 1.12 && f < 1.14, String(f));
  assert.ok(wheelZoomFactor(winMouse) < 1);
});
