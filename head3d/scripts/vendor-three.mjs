// 把 three.js 與 OrbitControls 壓縮成單一模組：npm run vendor:three（只有升級 three 時才需要執行）
import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
await build({
  stdin: {
    contents: "export * from 'three'; export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';",
    resolveDir: root,
  },
  bundle: true, minify: true, format: 'esm', charset: 'utf8',
  outfile: `${root}js/vendor/three/three.bundle.js`,
});
await copyFile(`${root}node_modules/three/LICENSE`, `${root}js/vendor/three/LICENSE`);
