// 輸出：各比例 × 解析度、格式、無 EXIF、預覽一致性、輸出對話框
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, setup, state, teardown } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

test('所有輸出比例 × 1080 / 1920 / 2560：尺寸正確，JPEG 與 PNG 格式正確', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  const results = await page.evaluate(async () => {
    const { exportComposition, getImage, store } = window.__APS__;
    const { setPath } = await import('/js/core/state.js');
    const out = [];
    for (const aspect of ['1:1', '4:5', '9:16', '16:9', '3:2']) {
      for (const longEdge of [1080, 1920, 2560]) {
        const s = setPath(store.state, 'aspect', aspect);
        const format = longEdge === 1920 ? 'png' : 'jpeg';
        const r = await exportComposition({ state: s, getImage, logo: null, format, longEdge });
        const bmp = await createImageBitmap(r.blob);
        out.push({ aspect, longEdge, format, type: r.blob.type, w: bmp.width, h: bmp.height, rw: r.width, rh: r.height });
      }
    }
    return out;
  });
  for (const r of results) {
    assert.equal(Math.max(r.w, r.h), r.longEdge, `${r.aspect}@${r.longEdge}`);
    assert.deepEqual([r.w, r.h], [r.rw, r.rh]);
    assert.equal(r.type, r.format === 'png' ? 'image/png' : 'image/jpeg');
  }
  assert.equal(results.length, 15);
  await context.close();
});

test('輸出的 JPEG 不含 EXIF（即使來源照片有 EXIF）', async () => {
  const { page, context } = await openApp(env);
  const hasExif = await page.evaluate(async () => {
    const { insertExifOrientation } = await import('/js/core/exif.js');
    const c = document.createElement('canvas');
    c.width = 300; c.height = 200;
    c.getContext('2d').fillRect(0, 0, 150, 200);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    const withExif = insertExifOrientation(new Uint8Array(await b.arrayBuffer()), 3);
    const file = new File([withExif], 'with-exif.jpg', { type: 'image/jpeg' });
    await window.__APS__.importFile('before', file);
    const { exportComposition, getImage, store } = window.__APS__;
    const r = await exportComposition({ state: store.state, getImage, format: 'jpeg', longEdge: 1080 });
    const bytes = new Uint8Array(await r.blob.arrayBuffer());
    const txt = String.fromCharCode(...bytes.subarray(0, 4096));
    return { src: String.fromCharCode(...withExif.subarray(0, 64)).includes('Exif'), out: txt.includes('Exif') };
  });
  assert.equal(hasExif.src, true, '測試來源確實含 EXIF');
  assert.equal(hasExif.out, false, '輸出不含 EXIF');
  await context.close();
});

/** 比較預覽畫布與（較高解析度、再縮小的）輸出畫面像素差異 */
async function previewVsExportDiff(page) {
  return page.evaluate(async () => {
    const { canvas, renderToCanvas, getImage, store, renderNow } = window.__APS__;
    renderNow();
    const W = canvas.width;
    const H = canvas.height;
    const big = renderToCanvas(store.state, getImage, getImage(store.state.logo.imageId), W * 2, H * 2);
    const small = document.createElement('canvas');
    small.width = W; small.height = H;
    const g = small.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(big, 0, 0, W, H);
    const a = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const b = g.getImageData(0, 0, W, H).data;
    let sum = 0;
    let bad = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
      sum += d;
      if (d > 60) bad++;
    }
    return { mean: sum / (a.length / 4), badRatio: bad / (a.length / 4), W, H };
  });
}

test('輸出結果與預覽一致（裁切、縮放、旋轉、各模式）', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    const { store } = window.__APS__;
    let s = st.setZoom(store.state, 'after', 1.4);
    s = st.setRotation(s, 'after', -4);
    s = st.nudge(s, 'after', -150, 80);
    s = st.setCrop(s, 'before', { t: 0.05, l: 0.1 });
    s = st.setPath(s, 'text.beforeDate', '2026-01-15');
    store.set(s);
  });
  for (const mode of ['side', 'stack', 'slider', 'overlay']) {
    await page.click(`#mode-switch [data-mode="${mode}"]`);
    const d = await previewVsExportDiff(page);
    // 預覽在並排/上下模式有 1–2px 的選取框，其餘應幾乎相同
    assert.ok(d.mean < 4, `${mode}: 平均差異 ${d.mean.toFixed(2)}`);
    assert.ok(d.badRatio < 0.02, `${mode}: 明顯不同像素比例 ${(d.badRatio * 100).toFixed(2)}%`);
  }
  await context.close();
});

test('輸出對話框：顯示預覽圖、尺寸資訊與下載', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  await page.click('.panel-tabs [data-tab="export"]');
  await page.click('[data-local-choice="longEdge"] button[data-value="1080"]');
  await page.click('[data-local-choice="format"] button[data-value="png"]');
  await page.click('#btn-export');
  await page.waitForSelector('#export-dialog[open]');
  const info = await page.textContent('#export-info');
  assert.match(info, /1080 × 720 px · PNG/);
  const natural = await page.$eval('#export-img', (img) => new Promise((r) => (img.complete ? r([img.naturalWidth, img.naturalHeight]) : img.onload = () => r([img.naturalWidth, img.naturalHeight]))));
  assert.deepEqual(natural, [1080, 720]);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-download')]);
  assert.match(download.suggestedFilename(), /^APS_side_3x2_\d{8}-\d{6}\.png$/);
  await context.close();
});

test('沒有照片時無法輸出', async () => {
  const { page, context } = await openApp(env);
  assert.equal(await page.isDisabled('#btn-export-quick'), true);
  assert.equal((await state(page)).photos.before.imageId, null);
  await context.close();
});
