// 依部位的 AI 自動對齊、特徵點組別、殘差報告；手動多點對齊
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { frames, openApp, setup, state, teardown, until } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

async function faceDemo() {
  const app = await openApp(env);
  await app.page.evaluate(() => window.__APS__.loadDemo());
  await app.page.click('.panel-tabs [data-tab="adjust"]');
  return app;
}
async function runAlign(page) {
  await page.click('#btn-auto-align');
  await until(page, () => !document.getElementById('ai-report').hidden && document.getElementById('btn-auto-align').textContent === '自動對齊', undefined, { timeout: 60000 });
}
const checkedGroups = (page) => page.evaluate(() => [...document.querySelectorAll('#ai-groups input:checked')].map((c) => c.dataset.group));

/** 示範臉的瞳孔在畫面上的相對位置誤差（占瞳孔距離的比例），以繪製時的已知座標計算 */
const pupilError = (page) => page.evaluate(async () => {
  const { screenPoints } = await import('/js/core/autoAlign.js');
  const { store, getImage, getLayout } = window.__APS__;
  const s = store.state;
  const L = getLayout();
  const face = (cx, cy, k, deg) => {
    const r = (deg * Math.PI) / 180;
    const f = (x, y) => ({ x: cx + k * (Math.cos(r) * x - Math.sin(r) * y), y: cy + k * (Math.sin(r) * x + Math.cos(r) * y) });
    return { pupilL: f(-135, -4), pupilR: f(135, -4), nose: f(0, 200) };
  };
  const B = screenPoints(face(600, 640, 1, 0), getImage(s.photos.before.imageId), L.cells.before, s.photos.before, s.fit);
  const A = screenPoints(face(880, 520, 0.82, 4), getImage(s.photos.after.imageId), L.cells.after, s.photos.after, s.fit);
  const rel = (p, c) => [(p.x - c.x) / c.w, (p.y - c.y) / c.h];
  const ipd = Math.hypot(B.pupilR.x - B.pupilL.x, B.pupilR.y - B.pupilL.y) / L.cells.before.w;
  return Math.max(...['pupilL', 'pupilR'].map((k) => {
    const [bx, by] = rel(B[k], L.cells.before);
    const [ax, ay] = rel(A[k], L.cells.after);
    return Math.hypot(ax - bx, (ay - by) * L.cells.before.h / L.cells.before.w) / ipd;
  }));
});

test('部位預設：切換部位會帶入對應的特徵點組別與說明；眉毛、嘴角下巴預設不使用', async () => {
  const { page, context } = await faceDemo();
  assert.deepEqual(await checkedGroups(page), ['iris', 'outerCanthus', 'innerCanthus', 'nasion', 'nose']);
  await page.click('#ai-presets [data-preset="eyebag"]');
  assert.deepEqual(await checkedGroups(page), ['iris', 'outerCanthus', 'innerCanthus', 'nasion']);
  assert.match(await page.textContent('#ai-preset-note'), /內外眼角、鼻根/);
  await page.click('#ai-presets [data-preset="hairlineM"]');
  assert.ok((await checkedGroups(page)).includes('sides'));
  assert.match(await page.textContent('#ai-preset-note'), /沒有耳朵特徵點/);
  await page.click('#ai-presets [data-preset="eyelid"]');
  assert.match(await page.textContent('#ai-preset-note'), /開眼頭或開眼尾/);
  for (const k of ['general', 'eyelid', 'eyebag', 'hairlineF', 'hairlineM']) {
    await page.click(`#ai-presets [data-preset="${k}"]`);
    const g = await checkedGroups(page);
    assert.ok(!g.includes('brows') && !g.includes('lower'), k);
  }
  await context.close();
});

test('每種臉部部位預設都能對齊示範圖（瞳孔誤差 < 瞳孔距離的 4%），報告列出各部位偏差', async () => {
  const { page, context, errors } = await faceDemo();
  const s0 = await state(page);
  for (const k of ['general', 'eyelid', 'eyebag', 'hairlineF', 'hairlineM']) {
    await page.evaluate(async (photos) => {
      const { store } = window.__APS__;
      store.set({ ...store.state, photos: { before: { ...store.state.photos.before, ...photos.before }, after: { ...store.state.photos.after, ...photos.after } } });
    }, s0.photos);
    await page.click(`#ai-presets [data-preset="${k}"]`);
    await runAlign(page);
    const err = await pupilError(page);
    assert.ok(err < 0.04, `${k}: 瞳孔誤差 ${(err * 100).toFixed(2)}%`);
    const text = await page.textContent('#ai-report');
    assert.match(text, /已完成自動對齊（.+，\d+ 個特徵點/);
    assert.match(text, /各部位對齊偏差/);
    const used = await page.$$eval('#ai-report .res-row:not(.unused)', (rows) => rows.map((r) => r.dataset.group));
    assert.deepEqual(used, await checkedGroups(page), `${k}: 報告中標示為使用的組別與勾選相同`);
    assert.ok((await page.$$('#ai-report .res-row.unused')).length >= 2, '未使用的部位也列出偏差供參考');
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('取消特徵點組別（例如開眼頭 → 不用內眼角）後仍可對齊；全部取消時無法執行', async () => {
  const { page, context } = await faceDemo();
  await page.click('#ai-presets [data-preset="eyelid"]');
  await page.uncheck('#ai-groups [data-group="innerCanthus"]');
  await page.uncheck('#ai-groups [data-group="outerCanthus"]');
  await runAlign(page);
  assert.ok((await pupilError(page)) < 0.04);
  const rows = await page.$$eval('#ai-report .res-row', (r) => Object.fromEntries(r.map((x) => [x.dataset.group, x.classList.contains('unused')])));
  assert.equal(rows.innerCanthus, true);
  assert.equal(rows.iris, false);
  for (const g of await checkedGroups(page)) await page.uncheck(`#ai-groups [data-group="${g}"]`);
  assert.equal(await page.isDisabled('#btn-auto-align'), true);
  await context.close();
});

test('選擇「頭頂」或「身體」：說明為何不能自動對齊，並引導到手動標記點', async () => {
  const { page, context } = await faceDemo();
  await page.click('#ai-presets [data-preset="vertex"]');
  assert.match(await page.textContent('#ai-preset-note'), /頭頂沒有臉部特徵/);
  assert.equal(await page.isVisible('#btn-auto-align'), false);
  await page.click('#ai-presets [data-preset="body"]');
  assert.match(await page.textContent('#ai-preset-note'), /解剖標記/);
  await page.click('#btn-go-manual');
  assert.equal(await page.getAttribute('.panel-tabs [data-tab="hair"]', 'aria-selected'), 'true');
  assert.equal(await page.isVisible('#hair-pick'), true);
  await context.close();
});

test('手動 3 點對齊：依提示點 6 次後對齊；故意點歪的標記會在偏差中被指出', async () => {
  const { page, context } = await openApp(env);
  await page.click('.panel-tabs [data-tab="photos"]');
  await page.click('#btn-demo-hair');
  await frames(page);
  // 三個標記：兩個藍色定位點＋頭部中心（髮旋）
  const pts = await page.evaluate(async () => {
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
      out[key] = [...HAIR_DEMO_MARKS, [0, 0]].map(([x, y]) => {
        const p = g.applyMatrix(m, q.cx + q.s * (Math.cos(a) * x - Math.sin(a) * y) - img.width / 2, q.cy + q.s * (Math.sin(a) * x + Math.cos(a) * y) - img.height / 2);
        return { x: r.left + p.x * k, y: r.top + p.y * k };
      });
    }
    return out;
  });
  await page.click('#hair-pick-count [data-count="3"]');
  await page.click('#hair-pick');
  assert.match(await page.textContent('#hair-pick-status'), /（1／6）/);
  for (const p of [...pts.before, ...pts.after]) await page.mouse.click(p.x, p.y);
  let s = await state(page);
  assert.ok(Math.abs(s.photos.after.rotation - -11) < 0.8, `旋轉 ${s.photos.after.rotation}`);
  let status = await page.textContent('#hair-pick-status');
  assert.match(status, /各 3 個標記點/);
  assert.match(status, /各點偏差：1 號 \d+\.\d%、2 號 \d+\.\d%、3 號 \d+\.\d%/);
  assert.ok(!/偏差較大/.test(status), status);

  // 重新標記，第三點故意點歪
  await page.click('#btn-undo');
  await page.click('#hair-pick');
  const bad = [...pts.before, pts.after[0], pts.after[1], { x: pts.after[2].x + 26, y: pts.after[2].y - 18 }];
  for (const p of bad) await page.mouse.click(p.x, p.y);
  status = await page.textContent('#hair-pick-status');
  assert.match(status, /號標記偏差較大/);
  s = await state(page);
  assert.equal(s.photos.before.rotation, 0, '療程前照片不動');
  await context.close();
});
