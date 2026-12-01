// 影像調整：獨立調整、同步縮放、面板控制、參考線、裁切、恢復
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cellCenter, frames, mouseDrag, openApp, setup, state, teardown } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

async function demo() {
  const app = await openApp(env);
  await app.page.evaluate(() => window.__APS__.loadDemo());
  await frames(app.page);
  return app;
}

test('滑鼠拖曳：兩張照片可以獨立移動', async () => {
  const { page, context } = await demo();
  await mouseDrag(page, await cellCenter(page, 'after'), 40, -25);
  const s = await state(page);
  assert.ok(s.photos.after.panX > 0 && s.photos.after.panY < 0);
  assert.equal(s.photos.before.panX, 0);
  assert.equal(s.active, 'after', '點擊的照片成為調整對象');
  await context.close();
});

test('滑鼠滾輪縮放只影響游標下的照片，且游標下的影像點不移動', async () => {
  const { page, context } = await demo();
  const p = await cellCenter(page, 'before', 0.3, 0.4);
  const imgPointBefore = await page.evaluate(async (p) => {
    const g = await import('/js/core/geometry.js');
    const { canvas, getLayout, store, getPreviewImage } = window.__APS__;
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    const s = store.state;
    const m = g.photoMatrix(getLayout().cells.before, getPreviewImage(s.photos.before.imageId), s.photos.before, s.fit);
    return g.applyMatrix(g.invertMatrix(m), (p.x - r.left) * k, (p.y - r.top) * k);
  }, p);
  await page.mouse.move(p.x, p.y);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(450);
  const s = await state(page);
  assert.ok(s.photos.before.zoom > 1.3, `zoom=${s.photos.before.zoom}`);
  assert.equal(s.photos.after.zoom, 1);
  const imgPointAfter = await page.evaluate(async (p) => {
    const g = await import('/js/core/geometry.js');
    const { canvas, getLayout, store, getPreviewImage } = window.__APS__;
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    const s = store.state;
    const m = g.photoMatrix(getLayout().cells.before, getPreviewImage(s.photos.before.imageId), s.photos.before, s.fit);
    return g.applyMatrix(g.invertMatrix(m), (p.x - r.left) * k, (p.y - r.top) * k);
  }, p);
  assert.ok(Math.abs(imgPointAfter.x - imgPointBefore.x) < 1.5 && Math.abs(imgPointAfter.y - imgPointBefore.y) < 1.5,
    `縮放前 ${JSON.stringify(imgPointBefore)} 縮放後 ${JSON.stringify(imgPointAfter)}`);
  await context.close();
});

test('同步模式：拖曳與縮放同時套用到兩張照片', async () => {
  const { page, context } = await demo();
  await page.click('.panel-tabs [data-tab="adjust"]');
  await page.click('label.switch-row:has([data-path="sync"])');
  assert.equal((await state(page)).sync, true);
  await mouseDrag(page, await cellCenter(page, 'before'), 30, 0);
  let s = await state(page);
  assert.ok(s.photos.before.panX > 0 && s.photos.after.panX > 0);
  await page.mouse.move(...Object.values(await cellCenter(page, 'after')));
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(450);
  s = await state(page);
  assert.ok(Math.abs(s.photos.before.zoom - s.photos.after.zoom) < 1e-9 && s.photos.before.zoom > 1.2);
  await context.close();
});

test('面板：縮放滑桿、旋轉微調 ±0.1°、方向鍵微調、裁切、恢復原始設定', async () => {
  const { page, context } = await demo();
  await page.click('.panel-tabs [data-tab="adjust"]');
  await page.click('[data-active-switch] button[data-key="after"] >> visible=true');
  await page.locator('#zoom').fill('2');
  await page.click('[data-step="rotation"][data-delta="0.1"]');
  await page.click('[data-step="rotation"][data-delta="0.1"]');
  await page.click('[data-step="rotation"][data-delta="-1"]');
  await page.click('[data-nudge="1,0"]');
  await page.click('#crop-details summary');
  await page.locator('[data-crop="l"]').fill('0.2');
  let s = await state(page);
  assert.equal(s.photos.after.zoom, 2);
  assert.equal(s.photos.after.rotation, -0.8);
  assert.ok(s.photos.after.panX > 0);
  assert.equal(s.photos.after.crop.l, 0.2);
  assert.equal(s.photos.before.zoom, 1);
  assert.match(await page.textContent('[data-out="photo.rotation"]'), /-0\.8°/);
  await page.click('#btn-reset-active');
  s = await state(page);
  assert.deepEqual([s.photos.after.zoom, s.photos.after.rotation, s.photos.after.panX, s.photos.after.crop.l], [1, 0, 0, 0]);
  assert.ok(s.photos.after.imageId, '恢復設定不移除照片');
  await context.close();
});

test('參考線：新增、拖曳移動、拖出邊緣刪除', async () => {
  const { page, context } = await demo();
  await page.click('.panel-tabs [data-tab="guides"]');
  await page.click('#btn-guide-h');
  let s = await state(page);
  assert.equal(s.guides.lines.length, 1);
  const box = await page.locator('#preview').boundingBox();
  const y = box.y + box.height * s.guides.lines[0].pos;
  await mouseDrag(page, { x: box.x + box.width * 0.3, y }, 0, box.height * 0.1);
  s = await state(page);
  assert.ok(Math.abs(s.guides.lines[0].pos - 0.6) < 0.02, `pos=${s.guides.lines[0].pos}`);
  assert.equal(s.photos.before.panY, 0, '拖曳參考線不應移動照片');
  await mouseDrag(page, { x: box.x + box.width * 0.3, y: box.y + box.height * 0.6 }, 0, box.height * 0.6, 15);
  assert.equal((await state(page)).guides.lines.length, 0);
  await page.click('label.switch-row:has([data-path="guides.grid"])');
  assert.equal((await state(page)).guides.grid, true);
  await context.close();
});
