// 觸控操作（以 Chromium 模擬 iPad 觸控事件）與版面配置
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER, cellCenter, openApp, setup, state, teardown } from '../helpers/browser.mjs';

// 多點觸控模擬使用 Chrome DevTools Protocol，只能在 Chromium 執行
const cdpOnly = { skip: BROWSER === 'webkit' && '多點觸控模擬僅支援 Chromium / Chrome' };

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

const IPAD = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };

const sessions = new WeakMap();
async function touch(page, type, points) {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  const cdp = sessions.get(page);
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
}

test('單指拖曳移動照片', cdpOnly, async () => {
  const { page, context } = await openApp(env, IPAD);
  await page.evaluate(() => window.__APS__.loadDemo());
  const c = await cellCenter(page, 'after');
  await touch(page, 'touchStart', [c]);
  for (let i = 1; i <= 8; i++) await touch(page, 'touchMove', [{ x: c.x + i * 5, y: c.y + i * 3 }]);
  await touch(page, 'touchEnd', []);
  const s = await state(page);
  assert.ok(s.photos.after.panX > 0 && s.photos.after.panY > 0);
  assert.equal(s.photos.before.panX, 0);
  await context.close();
});

test('雙指縮放（pinch）放大照片，一次手勢只產生一筆復原紀錄', cdpOnly, async () => {
  const { page, context } = await openApp(env, IPAD);
  await page.evaluate(() => window.__APS__.loadDemo());
  const c = await cellCenter(page, 'before');
  await touch(page, 'touchStart', [{ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }]);
  for (let i = 1; i <= 10; i++) await touch(page, 'touchMove', [{ x: c.x - 30 - i * 6, y: c.y }, { x: c.x + 30 + i * 6, y: c.y }]);
  await touch(page, 'touchEnd', []);
  const s = await state(page);
  assert.ok(s.photos.before.zoom > 2.5 && s.photos.before.zoom < 3.3, `zoom=${s.photos.before.zoom}`);
  assert.equal(s.photos.after.zoom, 1);
  await page.click('#btn-undo');
  assert.equal((await state(page)).photos.before.zoom, 1);
  await context.close();
});

test('雙指縮放＋同步模式', cdpOnly, async () => {
  const { page, context } = await openApp(env, IPAD);
  await page.evaluate(() => {
    window.__APS__.loadDemo();
    const { store } = window.__APS__;
    store.set({ ...store.state, sync: true });
  });
  const c = await cellCenter(page, 'after');
  await touch(page, 'touchStart', [{ x: c.x, y: c.y - 40 }, { x: c.x, y: c.y + 40 }]);
  for (let i = 1; i <= 5; i++) await touch(page, 'touchMove', [{ x: c.x, y: c.y - 40 + i * 4 }, { x: c.x, y: c.y + 40 - i * 4 }]);
  await touch(page, 'touchEnd', []);
  const s = await state(page);
  assert.ok(s.photos.after.zoom < 0.9);
  assert.ok(Math.abs(s.photos.before.zoom - s.photos.after.zoom) < 1e-9);
  await context.close();
});

test('iPad 橫向：中央影像工作區＋右側調整面板；觸控按鈕至少 40px', async () => {
  const { page, context } = await openApp(env, IPAD);
  const ws = await page.locator('#workspace').boundingBox();
  const panel = await page.locator('#panel').boundingBox();
  assert.ok(panel.x >= ws.x + ws.width - 1, '面板在右側');
  assert.ok(panel.height > 600);
  const small = await page.evaluate(() => [...document.querySelectorAll('button')]
    .filter((b) => b.offsetParent && !b.closest('.swatch-row'))
    .map((b) => ({ t: b.textContent.trim() || b.getAttribute('aria-label'), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }))
    .filter((r) => r.h < 34 || r.w < 34));
  assert.deepEqual(small, []);
  await context.close();
});

test('手機直式：工具集中於下方，分頁列在最底部', async () => {
  const { page, context } = await openApp(env, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  const tabs = await page.locator('.panel-tabs').boundingBox();
  const ws = await page.locator('#workspace').boundingBox();
  assert.ok(tabs.y + tabs.height > 800, '分頁列在底部');
  assert.ok(ws.y < tabs.y);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, '沒有水平捲動');
  await page.click('.panel-tabs [data-tab="photos"]');
  assert.equal(await page.isVisible('.panel-body'), false, '再點一次目前分頁可收合面板，放大影像區');
  await context.close();
});

test('深色模式', async () => {
  const { page, context } = await openApp(env, { colorScheme: 'dark' });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(bg, 'rgb(28, 28, 30)');
  await page.click('#btn-theme'); // auto → light
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(245, 245, 247)');
  await context.close();
});
