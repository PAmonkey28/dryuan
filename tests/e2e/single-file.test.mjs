// 單檔打包版本（dist/aesthetic-photo-studio.html）可正常運作
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setup, teardown } from '../helpers/browser.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await teardown(env); });

test('打包成單一 HTML 後可載入示範圖片並輸出', async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/build-single.mjs', import.meta.url))]);
  const context = await env.browser.newContext();
  await context.addInitScript(() => localStorage.setItem('aps.hideInfo', '1'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${env.base}dist/aesthetic-photo-studio.html`);
  await page.click('#btn-demo');
  const size = await page.evaluate(async () => {
    const r = await window.__APS__.doExport();
    return [r.width, r.height];
  });
  assert.deepEqual(size, [1536, 1920]);
  // AI 自動對齊在單檔版本中也可使用（MediaPipe 全部內嵌）
  const report = await page.evaluate(async () => {
    const r = await window.__APS__.autoAlign().run();
    return r && r.report;
  });
  assert.ok(report && Math.abs(report.rotationAfter - -4) < 1, JSON.stringify(report));
  assert.deepEqual(errors, []);
  await context.close();
});
