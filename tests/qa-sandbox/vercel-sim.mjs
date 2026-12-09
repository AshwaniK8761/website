// Local stand-in for Vercel's static hosting + /api function, driven by the project's vercel.json:
//   1. /api/* -> proxied to the Express app (server.js on API_PORT)
//   2. a file that exists in dist/ is served as-is (Vercel checks the filesystem first), incl. <dir>/index.html
//   3. otherwise the vercel.json "rewrites" are tried in order
//   4. nothing matched -> dist/404.html with status 404 (Vercel's behaviour for static output)
// Headers from vercel.json "headers" are applied to every matching response.
// argv: distDir port apiPort [logFile] [vercelJsonPath]
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const [, , DIST, PORT, API_PORT, LOGF, VJ_ARG] = process.argv;
const here = path.dirname(fileURLToPath(import.meta.url));
const VJ_PATH = VJ_ARG || path.resolve(here, '..', '..', 'vercel.json');
const vj = JSON.parse(fs.readFileSync(VJ_PATH, 'utf8'));

// Minimal path-to-regexp for the patterns this project uses: (.*), :name(a|b), :name*, :name
function toRegex(src) {
  let re = '';
  for (let i = 0; i < src.length; ) {
    const rest = src.slice(i);
    let m;
    if ((m = rest.match(/^:([A-Za-z_]\w*)\(([^)]*)\)/))) { re += `(${m[2]})`; i += m[0].length; continue; }
    if ((m = rest.match(/^:([A-Za-z_]\w*)\*/))) { re += '(.*)'; i += m[0].length; continue; }
    if ((m = rest.match(/^:([A-Za-z_]\w*)/))) { re += '([^/]+)'; i += m[0].length; continue; }
    if (rest.startsWith('(.*)')) { re += '(.*)'; i += 4; continue; }
    re += rest[0].replace(/[.+?^${}|[\]\\]/g, '\\$&');
    i += 1;
  }
  return new RegExp(`^${re}$`);
}
const rewrites = (vj.rewrites || []).map((r) => ({ re: toRegex(r.source), dest: r.destination }));
const headerRules = (vj.headers || []).map((h) => ({ re: toRegex(h.source), headers: h.headers }));
const headersFor = (p) => Object.fromEntries(headerRules.filter(h => h.re.test(p)).flatMap(h => h.headers.map(x => {
  // The stand-in substitutes for the hosted Supabase origin in browser integration tests.
  const value = x.key === 'Content-Security-Policy' && process.env.QA_LOCAL_STORAGE === '1'
    ? x.value.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:54401 ws://127.0.0.1:54401")
    : x.value;
  return [x.key, value];
})));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.mp4': 'video/mp4', '.webp': 'image/webp', '.woff2': 'font/woff2', '.pdf': 'application/pdf' };
const root = path.resolve(DIST);
const fileIn = (p) => {
  let rel;
  try { rel = decodeURIComponent(p); } catch { return null; }
  const f = path.resolve(root, '.' + rel);
  if (!f.startsWith(root)) return null;
  return fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
};
const serve = (res, f, status, p) => {
  res.writeHead(status, { ...headersFor(p), 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
};

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (p.startsWith('/api/') || p === '/api') {
    const t0 = Date.now();
    res.on('finish', () => { if (LOGF) fs.appendFileSync(LOGF, JSON.stringify({ t: t0, m: req.method, p, s: res.statusCode, ms: Date.now() - t0 }) + '\n'); });
    const px = http.request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, { ...headersFor(p), ...r.headers });
      r.pipe(res);
    });
    px.on('error', (e) => { res.writeHead(502); res.end(String(e)); });
    return req.pipe(px);
  }
  // Vercel serves <dir>/index.html for /dir and /dir/ (pre-rendered pages, QA BLOG-001)
  const direct = p === '/' ? fileIn('/index.html') : (fileIn(p) || fileIn(p.replace(/\/+$/, '') + '/index.html'));
  if (direct) return serve(res, direct, 200, p);
  for (const r of rewrites) {
    if (!r.re.test(p)) continue;
    const f = fileIn(r.dest);
    if (f) return serve(res, f, 200, p);
  }
  const nf = fileIn('/404.html');
  if (nf) return serve(res, nf, 404, p);
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('404');
}).listen(Number(PORT), '127.0.0.1', () => console.log('vercel-sim on', PORT));
