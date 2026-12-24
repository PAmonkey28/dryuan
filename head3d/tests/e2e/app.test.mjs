// 端對端測試：桌機與觸控操作。照片全部由程式產生，沒有真人影像。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { startServer } from '../../scripts/serve.mjs';

let server, browser, base;
before(async () => {
  server = await startServer(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  // 測試主機沒有顯示卡，使用軟體繪圖
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function open(t, options = {}, url = base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url);
  await page.waitForSelector('#busy', { state: 'hidden' });
  return { page, context, errors, requests };
}

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
/** 鏡頭的三個軸向（放大 20 倍）；正上方往下看時，位置幾乎不變但仍可看出轉動 */
const camera = (page) => page.evaluate(() => window.__HEAD3D__.scene.camera.matrixWorld.elements.slice(0, 12).map((v) => v * 20));
/** App 的安全設定禁止 eval，不能用 page.waitForFunction，改為輪詢 */
async function until(page, fn) {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(fn)) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`等待逾時：${fn}`);
}
const moved = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const center = async (page, sel) => {
  const r = await page.locator(sel).boundingBox();
  return [r.x + r.width / 2, r.y + r.height / 2];
};

/** 直接轉到某個方向，不等動畫 */
const look = (page, dir) => page.evaluate((d) => {
  const { scene } = window.__HEAD3D__;
  scene.flyTo(d, true);
  scene.render();
}, dir);

async function touch(context, page, steps) {
  const cdp = await context.newCDPSession(page);
  for (const [type, points] of steps) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  }
}

/** 合成一張照片檔（取自示範照片） */
async function photoFile(page, view) {
  const url = await page.evaluate(async (v) => {
    const { makeDemoPhotos } = await import('./js/io/demo.js');
    const { model, scene } = window.__HEAD3D__;
    return makeDemoPhotos(model, scene)[v].canvas.toDataURL('image/jpeg', 0.9);
  }, view);
  return { name: `${view}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(url.split(',')[1], 'base64') };
}

async function choose(page, view, file) {
  const chooser = page.waitForEvent('filechooser');
  await page.click(`.card[data-view=${view}]`);
  await (await chooser).setFiles(file);
}

test('載入照片、拖曳標記、投影到模型上', async (t) => {
  const { page, errors, requests } = await open(t);
  await choose(page, 'front', await photoFile(page, 'front'));
  await page.waitForSelector('#align-pane:not([hidden])');
  assert.equal(await page.getAttribute('[data-mode=photo]', 'aria-pressed'), 'true');

  const nose = () => page.evaluate(() => {
    const { editor } = window.__HEAD3D__;
    const r = editor.canvas.getBoundingClientRect();
    const [x, y] = editor.toScreen(editor.points[3]);
    return { screen: [r.x + x, r.y + y], point: editor.points[3], others: editor.points.filter((_, i) => i !== 3) };
  });
  const a = await nose();
  await page.mouse.move(...a.screen);
  await page.mouse.down();
  await page.mouse.move(a.screen[0] + 20, a.screen[1] + 12, { steps: 4 });
  await page.mouse.up();
  const b = await nose();
  assert.ok(Math.abs(b.screen[0] - a.screen[0] - 20) < 1.5 && Math.abs(b.screen[1] - a.screen[1] - 12) < 1.5);
  assert.deepEqual(b.others, a.others);

  // 鼻尖頂點使用的照片位置等於標記位置
  const uv = await page.evaluate(() => {
    const { model, scene, photos } = window.__HEAD3D__;
    const v = model.markerVertex.front[3];
    const arr = scene.geometry.attributes.uv_front.array;
    return [arr[v * 2] * photos.front.canvas.width, arr[v * 2 + 1] * photos.front.canvas.height];
  });
  assert.ok(Math.hypot(uv[0] - b.point[0], uv[1] - b.point[1]) < 0.5);

  await page.click('#align-done');
  assert.ok(await page.isHidden('#align-pane'));
  assert.deepEqual(errors, []);
  assert.ok(requests.every((u) => u.startsWith(base) || /^(blob|data):/.test(u)), requests.join('\n'));
});

test('自動貼齊輪廓、手動拖曳輪廓點、調整拍攝角度', async (t) => {
  const { page, errors } = await open(t);
  await page.click('#demo');
  await page.click('.card[data-view=left]');
  const placed = () => page.evaluate(() => window.__HEAD3D__.model.views.left.contour.filter(Boolean).length);
  await page.click('#clear-contour');
  assert.equal(await placed(), 0);

  const dot = () => page.evaluate(() => {
    const { editor } = window.__HEAD3D__;
    const r = editor.canvas.getBoundingClientRect();
    const [x, y] = editor.toScreen(editor.dots()[6]);
    return [r.x + x, r.y + y];
  });
  const a = await dot();
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(a[0] + 8, a[1] - 8, { steps: 3 });
  await page.mouse.up();
  const b = await dot();
  assert.equal(await placed(), 1);
  assert.ok(Math.abs(b[0] - a[0] - 8) < 1.5 && Math.abs(b[1] - a[1] + 8) < 1.5, `${a} ${b}`);

  await page.click('#snap');
  assert.ok((await placed()) >= 8);
  await page.locator('#pose-pitch').fill('20');
  assert.equal(await page.evaluate(() => window.__HEAD3D__.model.views.left.camera.pitch), 20);
  await page.click('#pose-auto');
  assert.ok(Math.abs(await page.evaluate(() => window.__HEAD3D__.model.views.left.camera.pitch)) < 10);
  assert.deepEqual(errors, []);
});

test('無法讀取的檔案顯示原因，不影響模型', async (t) => {
  const { page, errors } = await open(t);
  await choose(page, 'front', { name: 'x.heic', mimeType: 'image/heic', buffer: Buffer.from('bad') });
  await page.waitForSelector('#toast:not([hidden])');
  assert.match(await page.textContent('#toast'), /HEIC/);
  assert.ok(await page.isHidden('#align-pane'));
  assert.deepEqual(errors, []);
});

test('示範照片：頭型與貼圖接近真實值；放入自己的照片後示範會清除', async (t) => {
  const { page, errors } = await open(t);
  const file = await photoFile(page, 'top');
  await page.click('#demo');
  const error = await page.evaluate(async () => {
    const { demoHead, makeDemoPhotos } = await import('./js/io/demo.js');
    const { model, scene } = window.__HEAD3D__;
    const truth = demoHead(model.base);
    const demo = makeDemoPhotos(model, scene);
    const out = {};
    for (const k of Object.keys(demo)) {
      let [sum, n] = [0, 0];
      for (let i = 0; i < model.count; i += 5) {
        const facing = [0, 1, 2].reduce((s, c) => s + model.blend[i * 3 + c] * demo[k].basis.dir[c], 0);
        if (facing < 0.6 || model.base[i * 3 + 1] < -11) continue;
        const q = demo[k].toPixel(truth.subarray(i * 3, i * 3 + 3));
        sum += Math.hypot(model.views[k].uv[i * 2] - q[0], model.views[k].uv[i * 2 + 1] - q[1]) / model.views[k].camera.scale;
        n++;
      }
      out[k] = sum / n;
    }
    return out;
  });
  for (const v of Object.values(error)) assert.ok(v < 0.9, JSON.stringify(error));
  assert.ok(Object.values(error).reduce((a, b) => a + b) / 5 < 0.45, JSON.stringify(error));
  assert.equal(await page.locator('.card.loaded').count(), 5);

  await page.click('.card[data-view=top]');
  const chooser = page.waitForEvent('filechooser');
  await page.click('[data-photo=replace]');
  await (await chooser).setFiles(file);
  await until(page, () => Object.keys(window.__HEAD3D__.photos).length === 1);
  assert.equal(await page.textContent('#share'), '0%');
  await page.click('[data-photo=remove]');
  assert.equal(await page.locator('.card.loaded').count(), 0);
  assert.deepEqual(errors, []);
});

test('滑鼠：拖曳轉動、塗抹、擦除、復原，塗抹時右鍵仍可轉動', async (t) => {
  const { page, errors } = await open(t);
  const [x, y] = await center(page, '#head-canvas');
  const drag = async (dx, button = 'left') => {
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + dx, y + 5, { steps: 5 });
    await page.mouse.up({ button });
  };
  let c = await camera(page);
  await drag(150);
  assert.ok(moved(c, await camera(page)) > 5);

  await look(page, [0, 1, 0]);
  await page.click('[data-tool=paint]');
  const lost = () => page.evaluate(() => window.__HEAD3D__.model.loss.reduce((a, b) => a + b, 0));
  c = await camera(page);
  await drag(60);
  const painted = await lost();
  assert.ok(painted > 50);
  assert.ok(moved(c, await camera(page)) < 0.5);
  await until(page, () => document.querySelector('#share').textContent !== '0%');

  await page.click('[data-tool=erase]');
  await drag(60);
  assert.ok((await lost()) < painted * 0.3);
  await page.click('#undo');
  assert.ok(Math.abs((await lost()) - painted) < 0.01);
  await drag(120, 'right');
  assert.ok(moved(c, await camera(page)) > 5);
  assert.deepEqual(errors, []);
});

test('掉髮樣板在兩種顯示方式都看得出來，並可儲存畫面', async (t) => {
  const { page } = await open(t);
  const red = () => page.evaluate(() => {
    const { scene } = window.__HEAD3D__;
    scene.render();
    const c = document.createElement('canvas');
    [c.width, c.height] = [200, 200];
    const g = c.getContext('2d');
    g.drawImage(scene.canvas, 0, 0, 200, 200);
    const d = g.getImageData(0, 0, 200, 200).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > d[i + 1] * 1.6 && d[i] > 130) n++;
    return n;
  });
  await look(page, [0, 1, 0]);
  for (const mode of ['sketch', 'photo']) {
    await page.click(`[data-mode=${mode}]`);
    await page.click('[data-template=none]');
    const none = await red();
    await page.click('[data-template=VI]');
    assert.ok((await red()) > none + 300, mode);
  }
  const download = page.waitForEvent('download');
  await page.click('#save-image');
  assert.match((await download).suggestedFilename(), /\.png$/);
});

test('觸控：單指轉動、單指塗抹、雙指轉動不會留下塗抹', async (t) => {
  const { page, context, errors } = await open(t, PHONE);
  const [x, y] = await center(page, '#head-canvas');
  let c = await camera(page);
  await touch(context, page, [['touchStart', [[x, y]]], ['touchMove', [[x + 40, y]]], ['touchMove', [[x + 90, y]]], ['touchEnd', []]]);
  assert.ok(moved(c, await camera(page)) > 5);

  await look(page, [0, 1, 0]);
  await page.tap('[data-tool=paint]');
  await until(page, () => window.__HEAD3D__.ui.tool === 'paint'); // 點擊事件比 tap() 稍晚送達
  const lost = () => page.evaluate(() => window.__HEAD3D__.model.loss.reduce((a, b) => a + b, 0));
  await touch(context, page, [['touchStart', [[x, y]]], ['touchMove', [[x + 20, y]]], ['touchEnd', []]]);
  const painted = await lost();
  assert.ok(painted > 50);

  c = await camera(page);
  await touch(context, page, [
    ['touchStart', [[x - 40, y]]], ['touchStart', [[x - 40, y], [x + 40, y]]],
    ['touchMove', [[x, y + 30], [x + 80, y + 30]]], ['touchMove', [[x + 30, y + 60], [x + 110, y + 60]]], ['touchEnd', []],
  ]);
  assert.ok(moved(c, await camera(page)) > 3);
  assert.equal(await lost(), painted);
  assert.deepEqual(errors, []);
});

test('手機：對位可用手指操作，頁面不會左右捲動', async (t) => {
  const { page, context, errors } = await open(t, PHONE);
  await page.tap('#demo');
  await page.tap('.card[data-view=top]');
  const get = () => page.evaluate(() => {
    const { editor } = window.__HEAD3D__;
    const r = editor.canvas.getBoundingClientRect();
    return editor.points.map((p) => { const s = editor.toScreen(p); return [r.x + s[0], r.y + s[1]]; });
  });
  const a = await get();
  await touch(context, page, [['touchStart', [a[0]]], ['touchMove', [[a[0][0] + 15, a[0][1] - 10]]], ['touchEnd', []]]);
  const b = await get();
  assert.ok(Math.abs(b[0][0] - a[0][0] - 15) < 1.5);

  // 雙指張開：整組標記放大
  const [x, y] = await center(page, '#align-canvas');
  await touch(context, page, [
    ['touchStart', [[x - 30, y + 20]]], ['touchStart', [[x - 30, y + 20], [x + 30, y + 20]]],
    ['touchMove', [[x - 45, y + 20], [x + 45, y + 20]]], ['touchEnd', []],
  ]);
  const d = await get();
  const span = (p) => Math.hypot(p[2][0] - p[3][0], p[2][1] - p[3][1]);
  assert.ok(Math.abs(span(d) / span(b) - 1.5) < 0.05, String(span(d) / span(b)));
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `寬度 ${width}`);
  }
  assert.deepEqual(errors, []);
});

const single = fileURLToPath(new URL('../../dist/head3d.html', import.meta.url));
test('單檔版本可直接開啟', { skip: !existsSync(single) && '尚未執行 npm run build:single' }, async (t) => {
  const { page, errors } = await open(t, {}, pathToFileURL(single).href);
  await page.click('#demo');
  assert.equal(await page.locator('.card.loaded').count(), 5);
  assert.deepEqual(errors, []);
});
