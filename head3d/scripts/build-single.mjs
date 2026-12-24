// 打包成可以直接雙擊開啟的單一 HTML 檔：npm run build:single → dist/head3d.html
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await build({
  entryPoints: [`${root}js/main.js`], bundle: true, minify: true, format: 'iife', charset: 'utf8', write: false,
});
const js = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = await readFile(`${root}css/app.css`, 'utf8');
let html = await readFile(`${root}index.html`, 'utf8');
const swap = (from, to) => {
  if (!html.includes(from)) throw new Error(`index.html 找不到：${from}`);
  html = html.replace(from, () => to);
};
swap("script-src 'self'", "script-src 'unsafe-inline'");
swap('<link rel="stylesheet" href="css/app.css">', `<style>\n${css}</style>`);
swap('<script type="module" src="js/main.js"></script>', '');
swap('</body>', `<script>${js}</script>\n</body>`);
await mkdir(`${root}dist`, { recursive: true });
await writeFile(`${root}dist/head3d.html`, html);
console.log(`dist/head3d.html（${Math.round(html.length / 1024)} KB）`);
