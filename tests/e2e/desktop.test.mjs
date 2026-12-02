// 桌機操作（Mac / 診所 Windows 電腦的 Chrome）：滾輪與觸控板、數字輸入、快捷鍵、按住比較
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cellCenter, frames, mouseDrag, openApp, setup, state, teardown, until } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

async function demo(opts) {
  const app = await openApp(env, opts);
  await app.page.evaluate(() => window.__APS__.loadDemo());
  await frames(app.page);
  return app;
}

/** 在畫布上送出自訂 wheel 事件（模擬觸控板） */
async function wheelAt(page, p, init) {
  await page.evaluate(({ p, init }) => {
    const ev = new WheelEvent('wheel', { clientX: p.x, clientY: p.y, bubbles: true, cancelable: true, ...init });
    window.__APS__.canvas.dispatchEvent(ev);
  }, { p, init });
}

test('自動模式：觸控板兩指滑動移動照片、捏合縮放、滑鼠滾輪縮放', async () => {
  const { page, context } = await demo();
  const c = await cellCenter(page, 'after');
  for (let i = 0; i < 5; i++) await wheelAt(page, c, { deltaX: 3.5, deltaY: 6.25 });
  let s = await state(page);
  assert.equal(s.photos.after.zoom, 1, '觸控板滑動不縮放');
  assert.ok(s.photos.after.panX < 0 && s.photos.after.panY < 0, '內容跟隨手指方向移動');
  await wheelAt(page, c, { deltaY: -20, ctrlKey: true });
  s = await state(page);
  assert.ok(s.photos.after.zoom > 1.15, `捏合縮放 zoom=${s.photos.after.zoom}`);
  const z = s.photos.after.zoom;
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, 100); // 滑鼠滾輪往下一格：縮小
  await page.waitForTimeout(100);
  assert.ok((await state(page)).photos.after.zoom < z);
  await context.close();
});

test('滾輪設定改為「滾輪移動」後，滑鼠滾輪移動照片，且設定會被記住', async () => {
  const { page, context } = await demo();
  await page.click('.panel-tabs [data-tab="adjust"]');
  await page.click('[data-pref="wheel"] button[data-value="pan"]');
  const c = await cellCenter(page, 'before');
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(100);
  let s = await state(page);
  assert.equal(s.photos.before.zoom, 1);
  assert.ok(s.photos.before.panY < 0);
  // Ctrl + 滾輪仍可縮放
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await page.waitForTimeout(100);
  s = await state(page);
  assert.ok(s.photos.before.zoom > 1);
  await page.reload();
  await until(page, () => !!window.__APS__);
  assert.equal(await page.evaluate(() => window.__APS__.prefs.wheel), 'pan');
  await context.close();
});

test('按住 Shift 拖曳為慢速移動（約 1/5）', async () => {
  const { page, context } = await demo();
  const c = await cellCenter(page, 'before');
  await mouseDrag(page, c, 60, 0);
  const normal = (await state(page)).photos.before.panX;
  await page.click('#btn-undo');
  await page.keyboard.down('Shift');
  await mouseDrag(page, c, 60, 0);
  await page.keyboard.up('Shift');
  const slow = (await state(page)).photos.before.panX;
  assert.ok(Math.abs(slow / normal - 0.2) < 0.03, `比例 ${slow / normal}`);
  await context.close();
});

test('數字輸入：縮放 %、旋轉 °、位置 %；無效數值恢復；可復原', async () => {
  const { page, context } = await demo();
  await page.click('.panel-tabs [data-tab="adjust"]');
  await page.click('#panel [data-active-switch] button[data-key="after"]');
  await page.fill('[data-num="zoom"]', '150');
  await page.press('[data-num="zoom"]', 'Enter');
  await page.fill('[data-num="rotation"]', '-2.35');
  await page.press('[data-num="rotation"]', 'Enter');
  await page.fill('[data-num="panX"]', '10');
  await page.press('[data-num="panX"]', 'Enter');
  let s = await state(page);
  const w = await page.evaluate(() => window.__APS__.getImage(window.__APS__.store.state.photos.after.imageId).width);
  assert.equal(s.photos.after.zoom, 1.5);
  assert.equal(s.photos.after.rotation, -2.35);
  assert.ok(Math.abs(s.photos.after.panX - w * 0.1) < 1e-6);
  assert.equal(s.photos.before.zoom, 1, '只影響目前照片');
  assert.equal(await page.inputValue('[data-num="panX"]'), '10');
  await page.fill('[data-num="zoom"]', '');
  await page.press('[data-num="zoom"]', 'Enter');
  assert.equal(await page.inputValue('[data-num="zoom"]'), '150', '空白／無效數值恢復顯示');
  await page.click('#btn-undo');
  s = await state(page);
  assert.equal(s.photos.after.panX, 0);
  assert.equal(s.photos.after.rotation, -2.35);
  await context.close();
});

test('快捷鍵：模式、選擇照片、旋轉、縮放、方向鍵、同步、九宮格、復原', async () => {
  const { page, context } = await demo();
  await page.click('#preview', { position: { x: 5, y: 5 } }); // 讓焦點回到頁面
  await page.evaluate(() => document.activeElement.blur());
  for (const [key, mode] of [['2', 'stack'], ['3', 'slider'], ['4', 'overlay'], ['1', 'side']]) {
    await page.keyboard.press(key);
    assert.equal((await state(page)).mode, mode);
  }
  await page.keyboard.press('a');
  assert.equal((await state(page)).active, 'after');
  await page.keyboard.press('b');
  assert.equal((await state(page)).active, 'before');
  await page.keyboard.press('Tab');
  assert.equal((await state(page)).active, 'after');
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await page.keyboard.press('Shift+BracketLeft');
  await page.keyboard.press('Equal');
  await page.keyboard.press('ArrowRight');
  let s = await state(page);
  assert.equal(s.photos.after.rotation, -0.8);
  assert.equal(s.photos.after.zoom, 1.05);
  assert.ok(s.photos.after.panX > 0);
  await page.keyboard.press('s');
  await page.keyboard.press('g');
  s = await state(page);
  assert.equal(s.sync, true);
  assert.equal(s.guides.grid, true);
  await page.keyboard.press('Control+z');
  assert.equal((await state(page)).guides.grid, false);
  await page.keyboard.press('Control+y');
  assert.equal((await state(page)).guides.grid, true);
  await context.close();
});

test('快捷鍵：注音輸入法開啟時（key = Process）仍以實體按鍵位置運作', async () => {
  const { page, context } = await demo();
  await page.evaluate(() => {
    document.activeElement.blur();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Process', code: 'KeyA', bubbles: true }));
  });
  assert.equal((await state(page)).active, 'after');
  await context.close();
});

test('在輸入框打字時不觸發快捷鍵', async () => {
  const { page, context } = await demo();
  await page.click('.panel-tabs [data-tab="text"]');
  await page.fill('[data-path="text.procedure"]', '');
  await page.type('[data-path="text.procedure"]', '眼袋 3 a 1');
  const s = await state(page);
  assert.equal(s.mode, 'side');
  assert.equal(s.active, 'before', '打字時按 a 不應切換照片');
  assert.equal(await page.evaluate(() => window.__APS__.isComparing()), false);
  assert.equal(await page.inputValue('[data-path="text.procedure"]'), '眼袋 3 a 1');
  await context.close();
});

test('Ctrl+O 開啟照片、Ctrl+E 輸出、? 顯示快捷鍵說明（Windows 顯示 Ctrl）', async () => {
  const { page, context } = await demo();
  await page.evaluate(() => document.activeElement.blur());
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  assert.ok(chooser);
  await page.keyboard.press('Control+e');
  await page.waitForSelector('#export-dialog[open]');
  await page.click('#export-dialog [data-close]');
  await page.keyboard.press('Shift+Slash');
  await page.waitForSelector('#keys-dialog[open]');
  const text = await page.textContent('#keys-list');
  assert.match(text, /Ctrl/);
  assert.match(text, /暫時切換顯示術前／術後/);
  assert.ok((await page.$$('#keys-list .key-row')).length >= 20);
  await context.close();
});

/** 預覽畫布中心像素是否接近指定影像（比較用） */
async function centerPixel(page) {
  await frames(page);
  return page.evaluate(() => {
    const { canvas } = window.__APS__;
    return [...canvas.getContext('2d').getImageData(Math.round(canvas.width * 0.25), Math.round(canvas.height * 0.35), 1, 1).data];
  });
}

test('按住空白鍵：暫時顯示術前；放開恢復；不修改設定、不產生復原紀錄', async () => {
  const { page, context } = await demo();
  await page.click('#mode-switch [data-mode="overlay"]');
  await page.locator('#hud-opacity').fill('1');
  await page.evaluate(() => document.activeElement.blur());
  const s0 = await state(page);
  const undoBefore = await page.isDisabled('#btn-undo');
  const normal = await centerPixel(page);
  await page.keyboard.down('Space');
  assert.equal(await page.evaluate(() => window.__APS__.isComparing()), true);
  assert.equal(await page.isVisible('#compare-badge'), true);
  assert.match(await page.textContent('#compare-badge'), /術前/);
  const comparing = await centerPixel(page);
  assert.notDeepEqual(comparing, normal, '畫面應暫時改變');
  await page.keyboard.up('Space');
  assert.equal(await page.evaluate(() => window.__APS__.isComparing()), false);
  assert.deepEqual(await centerPixel(page), normal);
  assert.deepEqual(await state(page), s0);
  assert.equal(await page.isDisabled('#btn-undo'), undoBefore);
  await context.close();
});

test('「按住比較」按鈕（滑鼠按住）', async () => {
  const { page, context } = await demo();
  const b = await page.locator('#btn-compare').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => window.__APS__.isComparing()), true);
  assert.equal((await state(page)).mode, 'side', '並排模式下暫時以疊合顯示術前，但設定不變');
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.__APS__.isComparing()), false);
  await context.close();
});

test('診所桌機常見解析度（1366×768、1920×1080）版面完整、無水平捲動', async () => {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    const { page, context } = await demo({ viewport });
    const r = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      canvas: window.__APS__.canvas.getBoundingClientRect().height,
      panelRight: document.getElementById('panel').getBoundingClientRect().right,
    }));
    assert.equal(r.overflow, false);
    assert.ok(r.canvas > viewport.height * 0.6, `預覽高度 ${r.canvas}`);
    assert.ok(r.panelRight <= viewport.width + 1);
    await context.close();
  }
});
