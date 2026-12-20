// Local dev server: serves public/ and routes /api/v1/* to the Vercel handlers.
// Usage: npm run dev  (reads WEATHERAPI_KEY from .env)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pub = join(root, 'public');
const port = Number(process.env.PORT) || 3000;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const api = /^\/api\/v1\/(weather|cities|health|events)$/.exec(pathname);
  if (api) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    req.body = Buffer.concat(chunks).toString();
    const { default: handler } = await import(join(root, 'api/v1', `${api[1]}.js`));
    return handler(req, res);
  }
  const file = normalize(join(pub, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(pub)) { res.statusCode = 403; return res.end(); }
  try {
    const data = await readFile(file);
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
}).listen(port, () => console.log(`Sky Cred on http://localhost:${port}`));
