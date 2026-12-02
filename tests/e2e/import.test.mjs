// 照片匯入：不同比例、橫式直式、EXIF 方向、不支援格式、交換與清除、隱私（CSP）
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { importViaUI, makeImageFile, openApp, setup, state, teardown } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

test('啟動時顯示標準化提醒，且頁面無 JavaScript 錯誤', async () => {
  const { page, context, errors } = await openApp(env, {}, { showInfo: true });
  assert.equal(await page.isVisible('#info-dialog'), true);
  await page.click('#info-dialog .btn.primary[data-close]');
  assert.equal(await page.isVisible('#info-dialog'), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('隱私：CSP 禁止任何網路連線（照片無法被上傳）', async () => {
  const { page, context } = await openApp(env);
  const result = await page.evaluate(async () => {
    try { await fetch('https://example.com/upload', { method: 'POST', body: 'x' }); return 'sent'; }
    catch { return 'blocked'; }
  });
  assert.equal(result, 'blocked');
  // 連同一網站（例如 GitHub Pages 主機）也無法傳送；只允許讀取本機記憶體中的 blob:
  const sameOrigin = await page.evaluate(async () => {
    try { await fetch('/index.html', { method: 'POST', body: 'x' }); return 'sent'; } catch { return 'blocked'; }
  });
  assert.equal(sameOrigin, 'blocked');
  const blob = await page.evaluate(async () => (await fetch(URL.createObjectURL(new Blob(['ok'])))).text());
  assert.equal(blob, 'ok');
  await context.close();
});

test('匯入不同比例的直式／橫式／正方形照片（JPEG / PNG / WebP），保持原始尺寸與比例', async () => {
  const { page, context, errors } = await openApp(env);
  const cases = [
    { key: 'before', width: 600, height: 900, type: 'image/jpeg' },
    { key: 'after', width: 1200, height: 500, type: 'image/png' },
    { key: 'before', width: 700, height: 700, type: 'image/webp' },
    { key: 'after', width: 400, height: 1600, type: 'image/jpeg' },
  ];
  for (const c of cases) {
    const file = await makeImageFile(page, c);
    await importViaUI(page, c.key, file);
    const dims = await page.evaluate((k) => {
      const s = window.__APS__.store.state;
      const img = window.__APS__.getImage(s.photos[k].imageId);
      return [img.width, img.height];
    }, c.key);
    assert.deepEqual(dims, [c.width, c.height], `${c.type} ${c.width}x${c.height}`);
  }
  // 版面上兩格大小相同，照片等比例縮放（不變形）
  const check = await page.evaluate(async () => {
    const { photoMatrix } = await import('/js/core/geometry.js');
    const s = window.__APS__.store.state;
    const L = window.__APS__.getLayout();
    return ['before', 'after'].map((k) => {
      const m = photoMatrix(L.cells[k], window.__APS__.getImage(s.photos[k].imageId), s.photos[k], s.fit);
      return Math.abs(m.a - m.d) < 1e-9 && Math.abs(m.b) < 1e-9;
    });
  });
  assert.deepEqual(check, [true, true]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('EXIF Orientation=6 的 JPEG 會被正確轉正（寬高交換，左側紅色轉到上方）', async () => {
  const { page, context } = await openApp(env);
  const file = await makeImageFile(page, { width: 400, height: 200, orientation: 6, name: 'rotated.jpg' });
  await importViaUI(page, 'before', file);
  const info = await page.evaluate(() => {
    const s = window.__APS__.store.state;
    const img = window.__APS__.getImage(s.photos.before.imageId);
    const g = img.canvas.getContext('2d');
    const top = g.getImageData(img.width / 2, 5, 1, 1).data;
    const bottom = g.getImageData(img.width / 2, img.height - 5, 1, 1).data;
    return { w: img.width, h: img.height, top: [...top], bottom: [...bottom] };
  });
  assert.deepEqual([info.w, info.h], [200, 400]);
  assert.ok(info.top[0] > 150 && info.top[2] < 100, `上方應為紅色 ${info.top}`);
  assert.ok(info.bottom[2] > 150 && info.bottom[0] < 100, `下方應為藍色 ${info.bottom}`);
  assert.match(await page.textContent('[data-meta="before"]'), /EXIF 方向 6/);
  await context.close();
});

test('無法讀取的格式顯示清楚提示，且不影響目前照片', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  const id = (await state(page)).photos.before.imageId;
  await page.click('.panel-tabs [data-tab="photos"]');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-pick="before"]')]);
  await chooser.setFiles({ name: 'scan.heic', mimeType: 'image/heic', buffer: Buffer.from('not really an image') });
  await page.waitForSelector('#toast.show.error');
  assert.match(await page.textContent('#toast'), /無法讀取.*JPEG、PNG、WebP 或 HEIC/);
  assert.equal((await state(page)).photos.before.imageId, id);
  await context.close();
});

test('交換、清除、重新匯入', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  const s0 = await state(page);
  await page.click('#btn-swap');
  const s1 = await state(page);
  assert.equal(s1.photos.before.imageId, s0.photos.after.imageId);
  assert.equal(s1.photos.after.imageId, s0.photos.before.imageId);
  await page.click('[data-clear="after"]');
  assert.equal((await state(page)).photos.after.imageId, null);
  const file = await makeImageFile(page, { width: 320, height: 240 });
  await importViaUI(page, 'after', file);
  assert.ok((await state(page)).photos.after.imageId);
  await context.close();
});

test('點擊空白格子會開啟照片選擇（觸控）', async () => {
  const { page, context } = await openApp(env, { hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } });
  const box = await page.locator('#preview').boundingBox();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.touchscreen.tap(box.x + box.width * 0.75, box.y + box.height * 0.4),
  ]);
  assert.ok(chooser);
  await context.close();
});

test('HEIC 照片（iPhone）可在 Chrome 中以本機解碼器讀取，方向與尺寸正確', async () => {
  const { page, context, errors } = await openApp(env);
  const { readFile } = await import('node:fs/promises');
  const buffer = await readFile(new URL('../fixtures/test-portrait.heic', import.meta.url));
  await importViaUI(page, 'before', { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer });
  const info = await page.evaluate(() => {
    const s = window.__APS__.store.state;
    const img = window.__APS__.getImage(s.photos.before.imageId);
    const g = img.canvas.getContext('2d');
    return { w: img.width, h: img.height, top: [...g.getImageData(150, 20, 1, 1).data], bottom: [...g.getImageData(150, 480, 1, 1).data] };
  });
  assert.deepEqual([info.w, info.h], [300, 500]);
  assert.ok(info.top[0] > 150 && info.top[2] < 80, `上方紅色 ${info.top}`);
  assert.ok(info.bottom[2] > 150 && info.bottom[0] < 80, `下方藍色 ${info.bottom}`);
  assert.deepEqual(errors, [], '解碼過程不應違反安全設定（CSP）');
  await context.close();
});

test('檔案選擇視窗接受 HEIC', async () => {
  const { page, context } = await openApp(env);
  assert.match(await page.getAttribute('#file-input', 'accept'), /image\/heic/);
  await context.close();
});
