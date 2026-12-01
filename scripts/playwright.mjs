// 載入 Playwright：優先使用專案安裝的版本（npm i -D playwright），否則使用全域安裝版本
import { createRequire } from 'node:module';
let pw;
try {
  pw = await import('playwright');
} catch {
  pw = createRequire(import.meta.url)('playwright');
}
export const { chromium, webkit, devices } = pw.default || pw;
