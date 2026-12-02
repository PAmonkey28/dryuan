/**
 * 把整個 App 打包成「單一 HTML 檔」：node scripts/build-single.mjs
 * 輸出：dist/aesthetic-photo-studio.html
 *
 * 做法（簡易打包器，學習用）：
 *  1. 從 js/main.js 開始，依 import 關係找出所有模組，排出相依順序；
 *  2. 移除 import / export 關鍵字，依序串成一個 <script type="module">；
 *  3. 把 CSS、圖示直接內嵌進 HTML。
 * 正式開發仍以多檔案模組為主（較易維護），單檔版本用於預覽或離線傳送。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const IMPORT_RE = /^import\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm;

const ordered = [];
const seen = new Set();
async function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = await readFile(file, 'utf8');
  for (const m of src.matchAll(IMPORT_RE)) await visit(resolve(dirname(file), m[1]));
  ordered.push({ file, src });
}
await visit(join(ROOT, 'js/main.js'));

// 檢查頂層名稱是否重複（串接後會在同一個作用域）
const names = new Map();
for (const { file, src } of ordered) {
  for (const m of src.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    if (names.has(m[1])) throw new Error(`名稱重複：${m[1]}（${names.get(m[1])} 與 ${file}）`);
    names.set(m[1], file);
  }
}

const js = ordered
  .map(({ file, src }) => `// ---- ${file.slice(ROOT.length + 1)} ----\n${src.replace(IMPORT_RE, '').replace(/^export\s+(?=(async\s+)?(function|const|let|class))/gm, '')}`)
  .join('\n');

const css = await readFile(join(ROOT, 'css/app.css'), 'utf8');
const icon = Buffer.from(await readFile(join(ROOT, 'assets/icon.svg'))).toString('base64');
// HEIC 解碼器（第三方，LGPL-3.0）以一般 script 內嵌，定義全域 libheif
const heif = (await readFile(join(ROOT, 'js/vendor/libheif/libheif-bundle.js'), 'utf8')).replace(/<\/script/gi, '<\\/script');
let html = await readFile(join(ROOT, 'index.html'), 'utf8');
html = html
  .replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="data:image/svg+xml;base64,${icon}">`)
  .replace(/<link rel="stylesheet" href="css\/app.css">/, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="js\/main.js"><\/script>/, () => `<script>\n${heif}\n</script>\n<script type="module">\n${js}\n</script>`);

await mkdir(join(ROOT, 'dist'), { recursive: true });
const out = join(ROOT, 'dist/aesthetic-photo-studio.html');
await writeFile(out, html);
console.log(`已產生 ${out}（${(html.length / 1024).toFixed(0)} KB，${ordered.length} 個模組）`);
