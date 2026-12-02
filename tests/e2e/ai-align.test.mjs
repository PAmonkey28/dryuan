// AI 自動對齊（本機 MediaPipe Face Landmarker）
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { importViaUI, makeImageFile, openApp, setup, state, teardown, until } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

async function clickAutoAlign(page) {
  await page.click('.panel-tabs [data-tab="adjust"]');
  await page.click('#btn-auto-align');
  await until(page, () => !document.getElementById('ai-report').hidden && !document.getElementById('btn-auto-align').disabled, undefined, { timeout: 60000 });
}

/**
 * 示範圖片的「正確答案」：程式繪製時已知的瞳孔位置（見 js/io/demoImages.js）
 *  術前：臉中心 (600, 640)、比例 1、角度 0；術後：臉中心 (880, 520)、比例 0.82、角度 4°
 *  瞳孔在臉部座標 (±135, −4)
 */
async function groundTruthScreen(page) {
  return page.evaluate(async () => {
    const { screenPoints } = await import('/js/core/autoAlign.js');
    const { store, getImage, getLayout } = window.__APS__;
    const s = store.state;
    const L = getLayout();
    const face = (cx, cy, k, deg) => {
      const r = (deg * Math.PI) / 180;
      const f = (x, y) => ({ x: cx + k * (Math.cos(r) * x - Math.sin(r) * y), y: cy + k * (Math.sin(r) * x + Math.cos(r) * y) });
      return { pupilL: f(-135, -4), pupilR: f(135, -4), nose: f(0, 200) };
    };
    const out = {};
    for (const [key, f] of [['before', face(600, 640, 1, 0)], ['after', face(880, 520, 0.82, 4)]]) {
      out[key] = screenPoints(f, getImage(s.photos[key].imageId), L.cells[key], s.photos[key], s.fit);
    }
    return out;
  });
}

test('示範圖片：自動對齊後，兩張照片的瞳孔在畫面上重合（誤差 < 瞳孔距離的 3%），完全不連網', async () => {
  const { page, context, errors } = await openApp(env);
  const external = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(env.base) && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });
  await page.evaluate(() => window.__APS__.loadDemo());
  await page.click('#mode-switch [data-mode="overlay"]');
  await clickAutoAlign(page);
  const s = await state(page);
  assert.ok(Math.abs(s.photos.after.rotation - -4) < 1, `術後旋轉 ${s.photos.after.rotation}`);
  assert.ok(Math.abs(s.photos.before.rotation) < 1, `術前旋轉 ${s.photos.before.rotation}`);
  const gt = await groundTruthScreen(page);
  const ipd = Math.hypot(gt.before.pupilR.x - gt.before.pupilL.x, gt.before.pupilR.y - gt.before.pupilL.y);
  for (const k of ['pupilL', 'pupilR']) {
    const d = Math.hypot(gt.after[k].x - gt.before[k].x, gt.after[k].y - gt.before[k].y);
    assert.ok(d / ipd < 0.03, `${k} 誤差 ${(d / ipd * 100).toFixed(2)}%`);
  }
  assert.match(await page.textContent('#ai-report'), /已完成自動對齊/);
  assert.deepEqual(external, [], '不應有任何對外連線');
  assert.deepEqual(errors, []);
  await context.close();
});

test('左右並排模式也能對齊；一次「復原」回到對齊前', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  const s0 = await state(page);
  await clickAutoAlign(page);
  const s1 = await state(page);
  assert.notDeepEqual(s1.photos.after, s0.photos.after);
  const gt = await groundTruthScreen(page);
  const L = await page.evaluate(() => window.__APS__.getLayout().cells);
  const rel = (p, c) => [(p.x - c.x) / c.w, (p.y - c.y) / c.h];
  for (const k of ['pupilL', 'pupilR']) {
    const [bx, by] = rel(gt.before[k], L.before);
    const [ax, ay] = rel(gt.after[k], L.after);
    assert.ok(Math.abs(ax - bx) < 0.02 && Math.abs(ay - by) < 0.02, `${k} 相對位置 ${ax},${ay} vs ${bx},${by}`);
  }
  await page.click('#btn-undo');
  assert.deepEqual((await state(page)).photos, s0.photos);
  await context.close();
});

test('偵測不到臉時顯示說明，不改變照片設定', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  await importViaUI(page, 'after', await makeImageFile(page, { width: 800, height: 600 }));
  const s0 = await state(page);
  await clickAutoAlign(page);
  assert.match(await page.textContent('#ai-report'), /術後照片中偵測不到臉部/);
  assert.deepEqual((await state(page)).photos, s0.photos);
  await context.close();
});

test('缺少照片時提示先匯入', async () => {
  const { page, context } = await openApp(env);
  await clickAutoAlign(page);
  assert.match(await page.textContent('#ai-report'), /請先匯入術前與術後照片/);
  await context.close();
});

test('偵測點只在預覽顯示（可關閉），不出現在輸出圖片', async () => {
  const { page, context } = await openApp(env);
  await page.evaluate(() => window.__APS__.loadDemo());
  await clickAutoAlign(page);
  const diff = await page.evaluate(async () => {
    const { canvas, renderNow, renderToCanvas, store, getImage } = window.__APS__;
    const grab = () => { renderNow(); return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; };
    const on = grab();
    document.getElementById('ai-show').click();
    const off = grab();
    let changed = 0;
    for (let i = 0; i < on.length; i += 4) if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) > 60) changed++;
    // 輸出圖片中不應有偵測點顏色（#ff9f0a 橘、#30d158 綠）
    const out = renderToCanvas(store.state, getImage, null, 1080, 1350).getContext('2d').getImageData(0, 0, 1080, 1350).data;
    let markerPx = 0;
    for (let i = 0; i < out.length; i += 4) {
      const [r, g, b] = [out[i], out[i + 1], out[i + 2]];
      if ((r > 240 && g > 140 && g < 175 && b < 30) || (r < 70 && g > 195 && b > 70 && b < 110)) markerPx++;
    }
    return { changed, markerPx };
  });
  assert.ok(diff.changed > 50, `關閉偵測點後畫面應改變（${diff.changed} px）`);
  assert.equal(diff.markerPx, 0);
  await context.close();
});
