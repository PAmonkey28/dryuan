/**
 * 產生 MediaPipe 本機資源：node scripts/vendor-mediapipe.mjs <tasks-vision 套件資料夾> <face_landmarker.task>
 *
 * 取得原始檔：
 *   npm pack @mediapipe/tasks-vision@0.10.21 && tar xzf mediapipe-tasks-vision-0.10.21.tgz
 *   curl -O https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
 *
 * 為什麼要轉成 .js？
 *   App 的安全設定（CSP）禁止任何 fetch 網路連線（connect-src 只允許本機記憶體的 blob:）。
 *   因此把 wasm 與模型「gzip 壓縮 → base64」包成 JS 檔，用 <script> 載入（script-src 'self' 允許），
 *   在瀏覽器記憶體中解壓後建立 blob: 網址交給 MediaPipe。整個過程不需要、也無法連上任何伺服器。
 */
import { gzipSync } from 'node:zlib';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const [pkgDir, modelPath] = process.argv.slice(2);
if (!pkgDir || !modelPath) {
  console.error('用法：node scripts/vendor-mediapipe.mjs <tasks-vision 套件資料夾> <face_landmarker.task>');
  process.exit(1);
}
const OUT = join(ROOT, 'js/vendor/mediapipe');
await mkdir(OUT, { recursive: true });

const pkg = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));
await copyFile(join(pkgDir, 'vision_bundle.mjs'), join(OUT, 'vision_bundle.mjs'));
await copyFile(join(pkgDir, 'wasm/vision_wasm_internal.js'), join(OUT, 'vision_wasm_internal.js'));

async function asset(name, file) {
  const raw = await readFile(file);
  const b64 = gzipSync(raw, { level: 9 }).toString('base64');
  const js = `// 自動產生（scripts/vendor-mediapipe.mjs），請勿手動編輯。內容：${name}（gzip + base64，原始 ${raw.length} bytes）\n`
    + `(window.__APS_ASSETS__ = window.__APS_ASSETS__ || {})[${JSON.stringify(name)}] = ${JSON.stringify(b64)};\n`;
  await writeFile(join(OUT, `${name}.asset.js`), js);
  console.log(`${name}.asset.js  ${(js.length / 1048576).toFixed(2)} MB（原始 ${(raw.length / 1048576).toFixed(2)} MB）`);
}
await asset('mp-wasm', join(pkgDir, 'wasm/vision_wasm_internal.wasm'));
await asset('mp-face-model', modelPath);

await writeFile(join(OUT, 'README.md'), `# MediaPipe（第三方函式庫與模型）

- 函式庫：npm \`@mediapipe/tasks-vision\` ${pkg.version}（Google，Apache-2.0）
  - \`vision_bundle.mjs\`、\`vision_wasm_internal.js\`：未修改的原始檔
  - \`mp-wasm.asset.js\`：\`wasm/vision_wasm_internal.wasm\` 經 gzip + base64 包裝（內容未修改）
- 模型：Face Landmarker \`face_landmarker.task\`（float16 / 版本 1，Google，Apache-2.0）
  - \`mp-face-model.asset.js\`：模型檔經 gzip + base64 包裝（內容未修改）
  - 模型說明：https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker
- 授權全文：同資料夾 \`LICENSE\`（Apache License 2.0）

所有檔案都在本機載入與執行，不連線至 Google 或任何伺服器。
更新方式見 \`scripts/vendor-mediapipe.mjs\` 開頭說明。
`);
console.log('完成：', OUT);
