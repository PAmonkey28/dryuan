// 頭髮覆蓋比較：兩點對齊、共用顯示濾鏡、比較區域、頭皮標色與人工修正、紀錄與輸出
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { frames, mouseDrag, openApp, setup, state, teardown, until } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

async function demo() {
  const app = await openApp(env);
  await app.page.click('.panel-tabs [data-tab="photos"]');
  await app.page.click('#btn-demo-hair');
  await frames(app.page);
  return app;
}

/** 示範圖中兩個固定標記在畫面上的位置（CSS 像素），由繪製時的已知座標計算 */
const markScreen = (page) => page.evaluate(async () => {
  const { HAIR_DEMO_MARKS, HAIR_DEMO_POSE } = await import('/js/io/demoImages.js');
  const g = await import('/js/core/geometry.js');
  const { store, getImage, getLayout, canvas } = window.__APS__;
  const s = store.state;
  const L = getLayout();
  const r = canvas.getBoundingClientRect();
  const k = r.width / canvas.width;
  const out = {};
  for (const key of ['before', 'after']) {
    const q = HAIR_DEMO_POSE[key];
    const a = (q.rot * Math.PI) / 180;
    const img = getImage(s.photos[key].imageId);
    const m = g.photoMatrix(L.cells[key], img, s.photos[key], s.fit);
    out[key] = HAIR_DEMO_MARKS.map(([x, y]) => {
      const ix = q.cx + q.s * (Math.cos(a) * x - Math.sin(a) * y);
      const iy = q.cy + q.s * (Math.sin(a) * x + Math.cos(a) * y);
      const p = g.applyMatrix(m, ix - img.width / 2, iy - img.height / 2);
      const c = L.cells[key];
      return { x: r.left + p.x * k, y: r.top + p.y * k, rel: [(p.x - c.x) / c.w, (p.y - c.y) / c.h] };
    });
  }
  return out;
});

async function alignByClicks(page) {
  const m = await markScreen(page);
  await page.click('#hair-pick');
  for (const p of [...m.before, ...m.after]) await page.mouse.click(p.x, p.y);
}

const hairResult = (page) => page.evaluate(() => {
  const h = window.__APS__.hair();
  const r = h.result;
  return r && { before: r.before, after: r.after, change: r.change, quantifiable: r.quantifiable, blocking: r.blocking, threshold: h.session.threshold, suggested: h.session.suggested, w: h.session.w, h: h.session.h };
});

async function alignedAndLocked() {
  const app = await demo();
  await alignByClicks(app.page);
  await app.page.click('#hair-lock');
  await until(app.page, () => !!window.__APS__.hair().result);
  return app;
}

test('兩點對齊：在兩張照片各點兩個標記後，療程後照片自動旋轉、縮放到相同位置；可復原', async () => {
  const { page, context, errors } = await demo();
  const s0 = await state(page);
  await alignByClicks(page);
  const s = await state(page);
  assert.ok(Math.abs(s.photos.after.rotation - -11) < 0.6, `旋轉 ${s.photos.after.rotation}`);
  assert.deepEqual(s.photos.before, s0.photos.before, '療程前照片不動');
  const m = await markScreen(page);
  for (const i of [0, 1]) {
    assert.ok(Math.abs(m.after[i].rel[0] - m.before[i].rel[0]) < 0.012 && Math.abs(m.after[i].rel[1] - m.before[i].rel[1]) < 0.012, `標記 ${i + 1} 相對位置`);
  }
  assert.match(await page.textContent('#hair-pick-status'), /已標記/);
  await page.click('#btn-undo');
  assert.deepEqual((await state(page)).photos.after, s0.photos.after);
  assert.deepEqual(errors, []);
  await context.close();
});

test('鎖定並分析：示範圖的可見頭皮比例下降；確認拍攝條件前不給「可計算」；用語不提密度', async () => {
  const { page, context } = await alignedAndLocked();
  const r = await hairResult(page);
  assert.ok(r.before.ratio - r.after.ratio > 0.03, `療程前 ${r.before.ratio} 療程後 ${r.after.ratio}`);
  assert.equal(r.quantifiable, true, r.blocking.join());
  assert.equal(r.before.valid, r.after.valid, '兩張使用相同的有效區域');
  let text = await page.textContent('#hair-result');
  assert.match(text, /適合視覺比較，不宜計算變化比例/);
  assert.match(text, /尚未確認拍攝條件一致/);
  for (const cb of await page.$$('#hair-conditions input')) await cb.check();
  text = await page.textContent('#hair-result');
  assert.match(text, /可計算（待驗證的輔助指標）/);
  assert.match(text, /可見頭皮比例：療程前 \d+\.\d% → 療程後 \d+\.\d%（下降 \d+\.\d 個百分點）/);
  assert.match(text, /不等於毛髮密度或髮量/);
  assert.ok(!/密度增加|髮量增加/.test(text));
  await context.close();
});

test('門檻為兩張共用：提高門檻兩張的頭皮比例都下降；可回到建議值', async () => {
  const { page, context } = await alignedAndLocked();
  const r0 = await hairResult(page);
  await page.locator('#hair-threshold').fill(String(r0.threshold + 40));
  const r1 = await hairResult(page);
  assert.ok(r1.before.ratio < r0.before.ratio && r1.after.ratio < r0.after.ratio);
  await page.click('#hair-suggest');
  assert.deepEqual((await hairResult(page)).before, r0.before);
  await context.close();
});

test('人工修正：頭髮筆刷只改塗抹的那張；排除同時套用兩張；筆畫可復原（按鈕與 Ctrl+Z）', async () => {
  const { page, context } = await alignedAndLocked();
  const r0 = await hairResult(page);
  const center = (key) => page.evaluate((key) => {
    const { getLayout, canvas, store } = window.__APS__;
    const c = getLayout().cells[key];
    const roi = store.state.hair.roi;
    const r = canvas.getBoundingClientRect();
    const k = r.width / canvas.width;
    return { x: r.left + (c.x + (roi.x + roi.w / 2) * c.w) * k, y: r.top + (c.y + (roi.y + roi.h / 2) * c.h) * k, w: roi.w * c.w * k };
  }, key);
  const cb = await center('before');
  await page.locator('#hair-brush').fill('30');
  await page.click('#hair-tools [data-tool="hair"]');
  await mouseDrag(page, { x: cb.x - cb.w * 0.3, y: cb.y }, cb.w * 0.6, 0);
  const r1 = await hairResult(page);
  assert.ok(r1.before.ratio < r0.before.ratio - 0.01, `療程前 ${r0.before.ratio} → ${r1.before.ratio}`);
  assert.equal(r1.after.ratio, r0.after.ratio, '療程後不受影響');
  assert.ok(r1.before.correctedRatio > 0.01);
  assert.equal((await state(page)).photos.before.panX, 0, '塗抹時不會移動照片');

  await page.click('#hair-tools [data-tool="exclude"]');
  const ca = await center('after');
  await mouseDrag(page, { x: ca.x, y: ca.y - 10 }, 0, 20);
  const r2 = await hairResult(page);
  assert.ok(r2.before.valid < r1.before.valid && r2.before.valid === r2.after.valid, '排除區域同時從兩張的分母扣除');

  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+z'); // 復原「排除」
  assert.equal((await hairResult(page)).before.valid, r1.before.valid);
  await page.click('#hair-undo'); // 復原「頭髮」筆畫
  const r3 = await hairResult(page);
  assert.equal(r3.before.ratio, r0.before.ratio);
  assert.equal(r3.before.correctedRatio, 0);
  await page.click('#hair-redo');
  assert.equal((await hairResult(page)).before.ratio, r1.before.ratio);
  await context.close();
});

test('顯示濾鏡：兩張共用、只改變畫面，不改變分析結果；可切回原圖', async () => {
  const { page, context } = await alignedAndLocked();
  const r0 = await hairResult(page);
  const grab = () => page.evaluate(() => {
    window.__APS__.renderNow();
    const c = window.__APS__.canvas;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let colour = 0;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4 * 53) {
      sum += d[i] + d[i + 1] + d[i + 2];
      if (Math.abs(d[i] - d[i + 1]) > 12 || Math.abs(d[i + 1] - d[i + 2]) > 12) colour++;
    }
    return { colour, sum };
  });
  await page.click('label.switch-row:has([data-path="hair.showMask"])'); // 先關閉標色，只看照片
  const p0 = await grab();
  await page.click('label.switch-row:has([data-path="view.gray"])');
  await page.locator('#view-contrast').fill('40');
  const p1 = await grab();
  assert.ok(p1.colour < p0.colour * 0.2, `灰階後彩色像素 ${p0.colour} → ${p1.colour}`);
  assert.notEqual(p1.sum, p0.sum);
  const r1 = await hairResult(page);
  assert.deepEqual([r1.before.ratio, r1.after.ratio, r1.threshold], [r0.before.ratio, r0.after.ratio, r0.threshold], '分析不受顯示濾鏡影響');
  await page.click('#view-reset');
  assert.deepEqual(await grab(), p0);
  await context.close();
});

test('輸出：預設不含標色與濾鏡；開啟後才包含，並在圖上註明', async () => {
  const { page, context } = await alignedAndLocked();
  const count = () => page.evaluate(async () => {
    const r = await window.__APS__.doExport();
    document.getElementById('export-dialog').close();
    const bmp = await createImageBitmap(r.blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
    let magenta = 0;
    let colour = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 150 && d[i + 2] > 110 && d[i + 1] < 110 && d[i] - d[i + 1] > 80) magenta++;
      if (Math.abs(d[i] - d[i + 1]) > 14) colour++;
    }
    return { magenta, colour };
  });
  await page.click('.panel-tabs [data-tab="export"]');
  await page.click('[data-local-choice="format"] button[data-value="png"]');
  await page.click('[data-local-choice="longEdge"] button[data-value="1080"]');
  const plain = await count();
  assert.equal(plain.magenta, 0, '預設輸出沒有標色');
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    window.__APS__.store.set(st.setPath(window.__APS__.store.state, 'hair.exportMask', true));
  });
  const masked = await count();
  assert.ok(masked.magenta > 500, `標色像素 ${masked.magenta}`);
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    let s = st.setPath(window.__APS__.store.state, 'hair.exportMask', false);
    s = st.setPath(s, 'view.gray', true);
    window.__APS__.store.set(s);
  });
  const viewOnly = await count();
  assert.ok(Math.abs(viewOnly.colour - plain.colour) < plain.colour * 0.02, '灰階只影響畫面，未勾選時輸出仍為原圖');
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    window.__APS__.store.set(st.setPath(window.__APS__.store.state, 'view.export', true));
  });
  const viewExport = await count();
  assert.ok(viewExport.colour < plain.colour * 0.2, `勾選後輸出為灰階（彩色像素 ${plain.colour} → ${viewExport.colour}）`);
  await context.close();
});

test('分析紀錄：下載的 JSON 含方法、門檻、區域、對齊、條件確認與人工修正，可追溯', async () => {
  const { page, context } = await alignedAndLocked();
  await page.locator('#hair-brush').fill('20');
  await page.click('#hair-tools [data-tool="scalp"]');
  const box = await page.locator('#preview').boundingBox();
  const c = await page.evaluate(() => {
    const { getLayout, canvas, store } = window.__APS__;
    const cell = getLayout().cells.after;
    const roi = store.state.hair.roi;
    const k = canvas.getBoundingClientRect().width / canvas.width;
    return { x: (cell.x + (roi.x + roi.w / 2) * cell.w) * k, y: (cell.y + (roi.y + roi.h / 2) * cell.h) * k };
  });
  await mouseDrag(page, { x: box.x + c.x - 10, y: box.y + c.y }, 20, 0);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#hair-record')]);
  assert.match(dl.suggestedFilename(), /^APS_scalp-analysis_\d{8}-\d{6}\.json$/);
  const { readFile } = await import('node:fs/promises');
  const rec = JSON.parse(await readFile(await dl.path(), 'utf8'));
  assert.equal(rec.kind, 'scalp-visibility-analysis');
  assert.equal(typeof rec.method.threshold, 'number');
  assert.equal(rec.method.raster.shape, 'ellipse');
  assert.equal(rec.source.photos.before.name, 'demo-scalp-before.png');
  assert.ok(Math.abs(rec.source.photos.after.transform.rotation - -11) < 0.6);
  assert.equal(rec.source.points.before.length, 2);
  assert.equal(rec.conditionsConfirmed.fiber, false);
  assert.equal(rec.result.quantifiable, false, '條件未確認');
  const total = (rle) => rle.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0);
  const n = rec.method.raster.width * rec.method.raster.height;
  assert.equal(total(rec.corrections.before), n);
  assert.equal(total(rec.corrections.after), n);
  assert.ok(rec.corrections.after.length > 2, '療程後有人工修正紀錄');
  assert.equal(rec.corrections.before.length, 2, '療程前沒有修正');
  assert.ok(!JSON.stringify(rec).includes('data:image'), '紀錄不含照片');
  await context.close();
});

test('曝光不同的照片：提示曝光或光線可能不同，判定為不宜計算變化比例', async () => {
  const { page, context } = await demo();
  await page.evaluate(async () => {
    const { createHairDemoImage } = await import('/js/io/demoImages.js');
    const st = await import('/js/core/state.js');
    const { store, registerImage } = window.__APS__;
    const img = createHairDemoImage('before');
    const g = img.canvas.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.28)'; // 同一張照片整體變暗（模擬曝光不足）
    g.fillRect(0, 0, img.width, img.height);
    img.name = 'darker.png';
    store.set(st.setImage(store.state, 'after', registerImage(img)));
  });
  await page.click('.panel-tabs [data-tab="hair"]');
  await page.click('#hair-lock');
  await until(page, () => !!window.__APS__.hair().result);
  const r = await hairResult(page);
  assert.equal(r.quantifiable, false);
  assert.ok(r.blocking.some((m) => /曝光或光線可能不同/.test(m)), r.blocking.join(' | '));
  assert.match(await page.textContent('#hair-result'), /適合視覺比較，不宜計算變化比例/);
  await context.close();
});

test('比較區域：拖曳移動與調整大小；鎖定後更換照片會自動解除；對齊變更時提醒', async () => {
  const { page, context } = await demo();
  const roi0 = (await state(page)).hair.roi;
  const pt = (fx, fy) => page.evaluate(({ fx, fy }) => {
    const { getLayout, canvas, store } = window.__APS__;
    const c = getLayout().cells.before;
    const roi = store.state.hair.roi;
    const r = canvas.getBoundingClientRect();
    const k = r.width / canvas.width;
    return { x: r.left + (c.x + (roi.x + roi.w * fx) * c.w) * k, y: r.top + (c.y + (roi.y + roi.h * fy) * c.h) * k };
  }, { fx, fy });
  await mouseDrag(page, await pt(0.5, 0.5), 20, 15);
  const roi1 = (await state(page)).hair.roi;
  assert.ok(roi1.x > roi0.x && roi1.y > roi0.y && Math.abs(roi1.w - roi0.w) < 1e-9);
  assert.equal((await state(page)).photos.before.panX, 0, '拖曳區域不會移動照片');
  await mouseDrag(page, await pt(1, 1), 15, 10);
  const roi2 = (await state(page)).hair.roi;
  assert.ok(roi2.w > roi1.w && roi2.h > roi1.h && roi2.x === roi1.x);

  await page.click('#hair-lock');
  await until(page, () => !!window.__APS__.hair().result);
  assert.equal(await page.isVisible('#hair-stale'), false);
  await page.evaluate(async () => {
    const st = await import('/js/core/state.js');
    window.__APS__.store.set(st.nudge(window.__APS__.store.state, 'after', 30, 0));
  });
  assert.equal(await page.isVisible('#hair-stale'), true);
  await page.click('.panel-tabs [data-tab="photos"]');
  await page.click('[data-clear="after"]');
  assert.equal(await page.evaluate(() => window.__APS__.hair().session), null);
  await context.close();
});
