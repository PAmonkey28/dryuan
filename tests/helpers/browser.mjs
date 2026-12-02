// E2E 測試共用：啟動本機伺服器與瀏覽器
import { startServer } from '../../scripts/serve.mjs';
import { chromium, webkit } from '../../scripts/playwright.mjs';

/**
 * 以環境變數選擇瀏覽器：
 *   APS_BROWSER=webkit  WebKit（Safari 的引擎）
 *   APS_BROWSER=chrome  電腦上安裝的 Google Chrome（例如 Windows CI、診所電腦）
 *   未設定              Playwright 內建的 Chromium
 */
export const BROWSER = ['webkit', 'chrome'].includes(process.env.APS_BROWSER) ? process.env.APS_BROWSER : 'chromium';

export async function setup() {
  const port = 9000 + Math.floor(Math.random() * 900);
  const server = await startServer(port);
  const browser = BROWSER === 'webkit' ? await webkit.launch()
    : await chromium.launch(BROWSER === 'chrome' ? { channel: 'chrome' } : {});
  const base = `http://127.0.0.1:${port}/`;
  return { server, browser, base };
}

export async function teardown({ server, browser }) {
  await browser.close();
  await new Promise((r) => server.close(r));
}

/**
 * 等待條件成立（以 page.evaluate 輪詢）。
 * 不使用 page.waitForFunction：某些 Playwright 版本會以字串執行程式碼，
 * 被 App 的安全設定（CSP，禁止 eval）擋下。
 */
export async function until(page, fn, arg, { timeout = 10000, interval = 50 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await page.evaluate(fn, arg).catch(() => false)) return;
    if (Date.now() > end) throw new Error(`等待逾時：${fn.toString().slice(0, 80)}`);
    await new Promise((r) => setTimeout(r, interval));
  }
}

/** 開新頁面；預設不顯示啟動提醒視窗，並收集錯誤訊息 */
export async function openApp(env, contextOptions = {}, { showInfo = false } = {}) {
  const context = await env.browser.newContext({ viewport: { width: 1280, height: 860 }, ...contextOptions });
  if (!showInfo) await context.addInitScript(() => localStorage.setItem('aps.hideInfo', '1'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // MediaPipe（WebAssembly）會把一般資訊訊息以 console.error 輸出，忽略這類訊息
  const benign = /^(INFO:|W\d{4}|I\d{4})|TensorFlow Lite|XNNPACK/;
  page.on('console', (m) => m.type() === 'error' && !benign.test(m.text()) && errors.push(m.text()));
  await page.goto(env.base);
  await until(page, () => !!(window.__APS__ && window.__APS__.getLayout()));
  return { page, context, errors };
}

/** 在瀏覽器中產生測試圖片並回傳 Buffer（供 setInputFiles 使用） */
export async function makeImageFile(page, { width, height, type = 'image/jpeg', orientation = 0, name }) {
  const b64 = await page.evaluate(async ({ width, height, type, orientation }) => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d');
    g.fillStyle = '#d00000';
    g.fillRect(0, 0, width / 2, height);
    g.fillStyle = '#0000d0';
    g.fillRect(width / 2, 0, width / 2, height);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(width / 2, height / 2, Math.min(width, height) / 4, 0, Math.PI * 2);
    g.fill();
    const blob = await new Promise((r) => c.toBlob(r, type, 0.95));
    let bytes = new Uint8Array(await blob.arrayBuffer());
    if (orientation) {
      const { insertExifOrientation } = await import('/js/core/exif.js');
      bytes = insertExifOrientation(bytes, orientation);
    }
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }, { width, height, type, orientation });
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type];
  return { name: name || `test-${width}x${height}.${ext}`, mimeType: type, buffer: Buffer.from(b64, 'base64') };
}

/** 透過介面上的「選擇照片」按鈕匯入 */
export async function importViaUI(page, key, file) {
  await page.click('.panel-tabs [data-tab="photos"]');
  const prev = await page.evaluate((k) => window.__APS__.store.state.photos[k].imageId, key);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(`[data-pick="${key}"]`)]);
  await chooser.setFiles(file);
  await until(page, ([k, p]) => {
    const id = window.__APS__.store.state.photos[k].imageId;
    return !!id && id !== p;
  }, [key, prev]);
}

/** 等待兩個畫面更新週期，確保預覽已依最新狀態繪製 */
export const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

export const state = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__APS__.store.state)));

/** 取得畫布上某格子中心的頁面座標（CSS 像素） */
export async function cellCenter(page, key, fx = 0.5, fy = 0.5) {
  return page.evaluate(({ key, fx, fy }) => {
    const { canvas, getLayout } = window.__APS__;
    const r = canvas.getBoundingClientRect();
    const c = getLayout().cells[key];
    const k = r.width / canvas.width;
    return { x: r.left + (c.x + c.w * fx) * k, y: r.top + (c.y + c.h * fy) * k };
  }, { key, fx, fy });
}

export async function mouseDrag(page, from, dx, dy, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps });
  await page.mouse.up();
}
