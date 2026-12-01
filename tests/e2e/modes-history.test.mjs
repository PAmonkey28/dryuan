// 比較模式切換、滑動分隔線、透明度、復原重做
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cellCenter, mouseDrag, openApp, setup, state, teardown } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

test('切換四種比較模式時保留位置、旋轉與縮放', async () => {
  const { page, context, errors } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    const { store } = window.__APS__;
    let s = st.setZoom(store.state, 'after', 1.6);
    s = st.setRotation(s, 'after', -4);
    s = st.nudge(s, 'after', -120, 60);
    s = st.setRotation(s, 'before', 1.5);
    store.set(s);
  });
  const photos0 = (await state(page)).photos;
  for (const mode of ['stack', 'slider', 'overlay', 'side']) {
    await page.click(`#mode-switch [data-mode="${mode}"]`);
    await page.waitForTimeout(60);
    const s = await state(page);
    assert.equal(s.mode, mode);
    assert.deepEqual(s.photos, photos0, `${mode} 模式應保留調整設定`);
    assert.equal(await page.getAttribute(`#mode-switch [data-mode="${mode}"]`, 'aria-selected'), 'true');
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('滑動比較：拖曳分隔線改變位置；疊合：透明度滑桿 0–100%', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  await page.click('#mode-switch [data-mode="slider"]');
  const box = await page.locator('#preview').boundingBox();
  const L = await page.evaluate(() => {
    const { canvas, getLayout } = window.__APS__;
    const c = getLayout().cells.before;
    return { x: c.x / canvas.width, w: c.w / canvas.width };
  });
  const startX = box.x + box.width * (L.x + L.w * 0.5);
  await mouseDrag(page, { x: startX, y: box.y + box.height * 0.5 }, box.width * L.w * 0.25, 0);
  let s = await state(page);
  assert.ok(Math.abs(s.slider.pos - 0.75) < 0.02, `pos=${s.slider.pos}`);
  assert.equal(s.photos.before.panX, 0, '拖曳分隔線不應移動照片');

  await page.click('#mode-switch [data-mode="overlay"]');
  assert.equal((await state(page)).active, 'after', '疊合模式預設調整術後照片');
  await page.locator('#hud-opacity').fill('0');
  assert.equal((await state(page)).overlay.opacity, 0);
  await page.locator('#hud-opacity').fill('1');
  assert.equal((await state(page)).overlay.opacity, 1);
  assert.equal(await page.textContent('#hud [data-out="overlay.opacity"]'), '100%');
  // 共用格子模式下，拖曳作用在目前選擇的照片（術後）
  await mouseDrag(page, await cellCenter(page, 'after'), 20, 0);
  s = await state(page);
  assert.ok(s.photos.after.panX > 0 && s.photos.before.panX === 0);
  await context.close();
});

test('復原及重做：手勢、按鈕、鍵盤快捷鍵、交換照片', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  assert.equal(await page.isDisabled('#btn-undo'), false);
  const loaded = await state(page);

  await mouseDrag(page, await cellCenter(page, 'before'), 50, 0, 12);
  const dragged = await state(page);
  assert.ok(dragged.photos.before.panX > 0);

  await page.click('#btn-undo');
  assert.equal((await state(page)).photos.before.panX, 0, '一次拖曳只需一次復原');
  await page.click('#btn-redo');
  assert.equal((await state(page)).photos.before.panX, dragged.photos.before.panX);

  await page.click('#btn-swap');
  await page.keyboard.press('Control+z');
  assert.equal((await state(page)).photos.before.imageId, loaded.photos.before.imageId);
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await state(page)).photos.before.imageId, loaded.photos.after.imageId);

  await page.click('#mode-switch [data-mode="stack"]');
  await page.click('#btn-undo');
  assert.equal((await state(page)).mode, 'side');
  // 回到最初
  while (!(await page.isDisabled('#btn-undo'))) await page.click('#btn-undo');
  const s = await state(page);
  assert.equal(s.photos.before.imageId, null);
  assert.equal(await page.isDisabled('#btn-redo'), false);
  await context.close();
});
