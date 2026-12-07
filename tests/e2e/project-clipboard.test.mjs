// 專案檔（儲存／開啟／重新連結）與複製圖片到剪貼簿
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER, frames, importViaUI, makeImageFile, openApp, setup, state, teardown, until } from '../helpers/browser.mjs';

// Playwright 的 WebKit 無法授予剪貼簿權限、也不支援以此方式觸發離開提醒：這兩項在 WebKit 上略過（Safari 上尚未驗證）
const chromiumOnly = { skip: BROWSER === 'webkit' && 'Playwright WebKit 不支援此測試方式' };

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

/** 以假的「另存新檔」視窗取代 Chrome 的 showSaveFilePicker，記錄寫入的內容 */
const fakePicker = () => {
  window.showSaveFilePicker = async (opts) => {
    window.__pickerOpts = opts;
    return {
      name: opts.suggestedName,
      createWritable: async () => ({ write: async (b) => { window.__savedBlob = b; }, close: async () => {} }),
    };
  };
};

async function openWithPicker(opts = {}) {
  const app = await openApp(env, opts);
  await app.page.evaluate(fakePicker);
  return app;
}

async function savedText(page) {
  await until(page, () => !!window.__savedBlob);
  return page.evaluate(() => window.__savedBlob.text());
}

async function openProjectUI(page, name, text) {
  await page.click('.panel-tabs [data-tab="photos"]');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-project-open')]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}

const previewPixels = (page) => page.evaluate(() => {
  window.__APS__.renderNow();
  const c = window.__APS__.canvas;
  return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 97 === 0));
});

test('包含照片：儲存（另存新檔視窗）→ 在新頁面開啟，設定、照片與畫面完全相同；Logo 一併保存', async () => {
  const a = await openWithPicker();
  await a.page.evaluate(async () => {
    window.__APS__.loadDemo();
    const st = await import('/js/core/state.js');
    const { store } = window.__APS__;
    let s = st.setZoom(store.state, 'after', 1.37);
    s = st.setRotation(s, 'after', -3.8);
    s = st.nudge(s, 'after', -140, 60);
    s = st.setCrop(s, 'before', { t: 0.04 });
    s = st.setPath(s, 'mode', 'overlay');
    s = st.setPath(s, 'text.beforeDate', '2026-01-15');
    s = st.setPath(s, 'guides.lines', [{ id: 'g', type: 'v', pos: 0.33 }]);
    store.set(s);
  });
  const logo = await makeImageFile(a.page, { width: 300, height: 120, type: 'image/png', name: 'clinic-logo.png' });
  await a.page.click('.panel-tabs [data-tab="text"]');
  const [lc] = await Promise.all([a.page.waitForEvent('filechooser'), a.page.click('#btn-logo')]);
  await lc.setFiles(logo);
  await until(a.page, () => !!window.__APS__.store.state.logo.imageId);
  assert.equal(await a.page.evaluate(() => window.__APS__.isDirty()), true);
  await a.page.click('.panel-tabs [data-tab="photos"]');
  assert.equal(await a.page.isVisible('#dirty-badge'), true, '顯示「尚未儲存」');

  await a.page.click('#btn-project-save');
  const text = await savedText(a.page);
  assert.match(await a.page.evaluate(() => window.__pickerOpts.suggestedName), /^APS_project_\d{8}-\d{6}\.apsproj$/);
  await until(a.page, () => !window.__APS__.isDirty());
  assert.equal(await a.page.isVisible('#dirty-badge'), false);
  const s0 = await state(a.page);
  await frames(a.page);
  const px0 = await previewPixels(a.page);
  await a.context.close();

  const b = await openApp(env);
  await openProjectUI(b.page, 'case.apsproj', text);
  await until(b.page, () => !!window.__APS__.store.state.photos.after.imageId && !!window.__APS__.store.state.logo.imageId);
  const s1 = await state(b.page);
  const strip = (s) => JSON.parse(JSON.stringify(s, (k, v) => (k === 'imageId' || k === 'active' || k === 'id' ? undefined : v)));
  assert.deepEqual(strip(s1), strip(s0));
  const dims = await b.page.evaluate(() => {
    const { store, getImage } = window.__APS__;
    return ['before', 'after'].map((k) => [getImage(store.state.photos[k].imageId).width, getImage(store.state.photos[k].imageId).height]);
  });
  assert.deepEqual(dims, [[1200, 1500], [1600, 1200]]);
  await frames(b.page);
  const px1 = await previewPixels(b.page);
  const diff = px0.reduce((sum, v, i) => sum + Math.abs(v - px1[i]), 0) / px0.length;
  assert.ok(diff < 0.5, `畫面差異 ${diff}`);
  assert.equal(await b.page.evaluate(() => window.__APS__.isDirty()), false, '剛開啟的專案視為已儲存');
  await b.context.close();
});

test('不含照片：檔案中沒有影像資料；開啟後重新匯入同一張照片會保留對齊，尺寸不同則重設', async () => {
  const a = await openWithPicker();
  const fileB = await makeImageFile(a.page, { width: 900, height: 1200, name: 'IMG_0101.jpg' });
  const fileA = await makeImageFile(a.page, { width: 1200, height: 900, name: 'IMG_0202.jpg' });
  await importViaUI(a.page, 'before', fileB);
  await importViaUI(a.page, 'after', fileA);
  await a.page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    const { store } = window.__APS__;
    store.set(st.nudge(st.setRotation(st.setZoom(store.state, 'after', 1.8), 'after', 2.5), 'after', 30, -20));
  });
  const s0 = await state(a.page);
  await a.page.click('#project-photos'); // 取消「包含照片」
  await a.page.click('#btn-project-save');
  const text = await savedText(a.page);
  assert.ok(text.length < 5000, `不含照片的專案檔應很小（${text.length} bytes）`);
  assert.ok(!/"data"/.test(text));
  await a.context.close();

  const b = await openApp(env);
  await openProjectUI(b.page, 'case.apsproj', text);
  await until(b.page, () => !!window.__APS__.pendingRelink.after);
  assert.match(await b.page.textContent('[data-meta="after"]'), /需重新匯入：IMG_0202\.jpg（1200×900）/);
  await importViaUI(b.page, 'after', fileA);
  let s = await state(b.page);
  for (const k of ['zoom', 'rotation', 'panX', 'panY']) assert.equal(s.photos.after[k], s0.photos.after[k], k);
  assert.match(await b.page.textContent('#toast'), /重新連結術後照片/);
  // 術前改匯入不同尺寸的照片 → 重設對齊並提示
  await importViaUI(b.page, 'before', await makeImageFile(b.page, { width: 640, height: 480 }));
  s = await state(b.page);
  assert.equal(s.photos.before.zoom, 1);
  assert.match(await b.page.textContent('#toast'), /尺寸與專案記錄不同/);
  await b.context.close();
});

test('不支援「另存新檔」的瀏覽器改為下載；Ctrl+S 也可儲存', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => { delete window.showSaveFilePicker; window.__APS__.loadDemo(); document.activeElement.blur(); });
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  assert.match(download.suggestedFilename(), /\.apsproj$/);
  const p = await download.path();
  const { readFile } = await import('node:fs/promises');
  const json = JSON.parse(await readFile(p, 'utf8'));
  assert.equal(json.app, 'aesthetic-photo-studio');
  assert.equal(json.includesPhotos, true);
  assert.equal(json.images.before.mime, 'image/png', '示範圖片沒有原始檔，以 PNG 保存');
  await context.close();
});

test('開啟無效檔案：顯示錯誤、不改變目前編輯；開啟專案後可「復原」回到原本的編輯', async () => {
  const { page, context } = await openWithPicker();
  await page.evaluate(() => window.__APS__.loadDemo());
  const s0 = await state(page);
  await openProjectUI(page, 'bad.apsproj', '{"hello": 1}');
  await page.waitForSelector('#toast.show.error');
  assert.match(await page.textContent('#toast'), /不是 Aesthetic Photo Studio 的專案檔/);
  assert.deepEqual((await state(page)).photos, s0.photos);
  // 存一份、改變、再開啟，然後復原
  await page.click('#btn-project-save');
  const text = await savedText(page);
  await page.click('#mode-switch [data-mode="stack"]');
  const sEdited = await state(page);
  await openProjectUI(page, 'ok.apsproj', text);
  await until(page, () => window.__APS__.store.state.mode === 'side');
  await page.click('#btn-undo');
  const sUndo = await state(page);
  assert.equal(sUndo.mode, sEdited.mode);
  assert.equal(sUndo.photos.before.imageId, sEdited.photos.before.imageId);
  await context.close();
});

test('把專案檔拖進畫面即可開啟', async () => {
  const a = await openWithPicker();
  await a.page.evaluate(() => window.__APS__.loadDemo());
  await a.page.click('#btn-project-save');
  const text = await savedText(a.page);
  await a.context.close();
  const { page, context } = await openApp(env);
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.items.add(new File([t], 'case.apsproj', { type: '' }));
    document.getElementById('workspace').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, text);
  await until(page, () => !!window.__APS__.store.state.photos.after.imageId);
  await context.close();
});

test('有尚未儲存的編輯時，關閉分頁會跳出提醒', chromiumOnly, async () => {
  const { page, context } = await openApp(env);
  await page.click('#btn-demo'); // 使用者點擊（瀏覽器要求有互動才會顯示離開提醒）
  let asked = false;
  page.on('dialog', async (d) => {
    if (d.type() === 'beforeunload') asked = true;
    await d.accept();
  });
  await page.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 300)); // 等待對話框事件處理完成
  assert.equal(asked, true);
  await context.close();
});

test('複製圖片：剪貼簿中為 PNG，尺寸與輸出設定相同；Ctrl+C（未選取文字）也可複製', chromiumOnly, async () => {
  const { page, context } = await openApp(env, { permissions: ['clipboard-read', 'clipboard-write'] });
  await page.evaluate(() => window.__APS__.loadDemo());
  await page.click('.panel-tabs [data-tab="export"]');
  await page.click('#btn-copy');
  await until(page, async () => (await navigator.clipboard.read()).some((i) => i.types.includes('image/png')));
  assert.match(await page.textContent('#toast'), /已複製圖片/);
  const read = () => page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    const blob = await items[0].getType('image/png');
    const bmp = await createImageBitmap(blob);
    return [blob.type, bmp.width, bmp.height];
  });
  assert.deepEqual(await read(), ['image/png', 1920, 1280]);
  // 改成 1080、16:9 後用 Ctrl+C
  await page.click('[data-local-choice="longEdge"] button[data-value="1080"]');
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    window.__APS__.store.set(st.setPath(window.__APS__.store.state, 'aspect', '16:9'));
    document.activeElement.blur();
  });
  await page.keyboard.press('Control+c');
  await until(page, async () => {
    const items = await navigator.clipboard.read();
    const bmp = await createImageBitmap(await items[0].getType('image/png'));
    return bmp.width === 1080;
  });
  assert.deepEqual(await read(), ['image/png', 1080, 608]);
  await context.close();
});
