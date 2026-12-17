import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const contentRoot = path.resolve(process.argv[2] || root);
const port = Number(process.env.PORT || 4173);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif' };
const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const media = pathname.startsWith('/_media/');
    const base = media ? contentRoot : path.join(root, 'dist');
    const relative = media ? pathname.slice('/_media/'.length) : pathname === '/' ? 'index.html' : pathname.slice(1);
    if (relative.split(/[\\/]/).some((part) => part.startsWith('.')) || (media && !/\.(?:jpe?g|png|webp|avif|gif)$/i.test(relative))) {
      res.writeHead(404).end(); return;
    }
    const file = path.resolve(base, relative);
    if (!file.startsWith(`${base}${path.sep}`) || !(await stat(file)).isFile()) { res.writeHead(404).end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404).end('Không tìm thấy tệp.'); }
});
server.listen(port, '127.0.0.1', () => console.log(`Xem thử: http://127.0.0.1:${port} (Ctrl+C để dừng)`));
