// 由 assets/icon.svg 產生 PNG 圖示（需要 Playwright）：node scripts/make-icons.mjs
import { chromium } from './playwright.mjs';
import { readFile, writeFile } from 'node:fs/promises';
const svg = await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
for (const size of [180, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`);
  await writeFile(new URL(`../assets/icon-${size}.png`, import.meta.url), await page.screenshot());
}
await browser.close();
