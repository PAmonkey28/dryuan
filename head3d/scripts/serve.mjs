/**
 * 簡易本機伺服器：npm start [-- port]
 * 加上 --host 可讓同一個 Wi-Fi 的手機或平板連線測試。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

export function startServer(port = 8090, host = '127.0.0.1') {
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path.endsWith('/')) path += 'index.html';
      const file = resolve(ROOT, `.${path}`);
      if (!file.startsWith(ROOT + sep)) throw new Error('forbidden');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise((done, fail) => server.once('error', fail).listen(port, host, () => done(server)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lan = process.argv.includes('--host');
  const port = Number(process.argv.find((a) => /^\d+$/.test(a))) || 8090;
  await startServer(port, lan ? '0.0.0.0' : '127.0.0.1');
  console.log(`雄性禿 3D 頭部模型：http://localhost:${port}/`);
  if (lan) {
    for (const n of Object.values(networkInterfaces()).flat()) {
      if (n.family === 'IPv4' && !n.internal) console.log(`同一 Wi-Fi 的裝置：http://${n.address}:${port}/`);
    }
  }
}
