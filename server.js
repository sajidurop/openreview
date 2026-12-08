'use strict';
// OpenReview — real server (Node.js, zero dependencies).
// Serves the UI and runs the real work server-side via /api/* endpoints.
//   npm start  ->  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.md': 'text/plain', '.txt': 'text/plain' };

function send(res, code, obj, type) {
  const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 5 * 1024 * 1024) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { resolve({ _raw: s }); } });
    req.on('error', reject);
  });
}
async function fetchTimeout(url, opts, ms) {
  opts = opts || {}; ms = ms || 12000;
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: c.signal, redirect: 'follow', headers: { 'User-Agent': 'OpenReview/1.0.0 (https://alltoolfree.site)', ...(opts.headers || {}) } });
  } finally { clearTimeout(t); }
}
function store(name, rec) {
  const f = path.join(DATA, name + '.json');
  let arr = [];
  try { arr = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  arr.push({ ...rec, at: new Date().toISOString() });
  if (arr.length > 500) arr = arr.slice(-500);
  fs.writeFileSync(f, JSON.stringify(arr, null, 2));
  return arr;
}
function loadAll(name) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8')); } catch (e) { return []; }
}
function saveAll(name, arr) {
  fs.writeFileSync(path.join(DATA, name + '.json'), JSON.stringify(arr, null, 2));
}


function rkpis(items) {
  const avg = items.length ? (items.reduce((n, r) => n + r.rating, 0) / items.length).toFixed(1) : '0';
  return { total: items.length, avg, unanswered: items.filter(r => !r.answered).length };
}
const REPLIES = {
  5: 'Thank you so much for the 5-star review! We are glad you loved it and hope to serve you again soon.',
  4: 'Thank you for the 4-star review! We are glad you had a good experience — tell us what would make it 5 stars.',
  3: 'Thank you for your honest feedback. We are working on the points you raised and would love a second chance.',
  2: 'We are sorry your experience was not great. Please reach out so we can make it right.',
  1: 'We are very sorry to hear this. Please contact us directly so we can fix the problem for you.'
};
async function handleCheck(body) {
  if (body.list) { const items = loadAll('reviews'); return { ok: true, reviews: items, kpis: rkpis(items) }; }
  if (body.add) {
    const items = loadAll('reviews');
    const r = { id: Date.now().toString(36), rating: Number(body.add.rating) || 0, author: String(body.add.author || ''), source: String(body.add.source || ''), text: String(body.add.text || ''), answered: false, draftReply: REPLIES[Math.min(5, Math.max(1, Number(body.add.rating) || 3))] };
    items.push(r); saveAll('reviews', items);
    return { ok: true, review: r, kpis: rkpis(items) };
  }
  if (body.importCsv) {
    const items = loadAll('reviews');
    for (const line of String(body.importCsv).split('\n')) {
      const parts = line.split(',');
      if (parts.length >= 4) { const [rating, author, source, ...rest] = parts; const rt = Number(rating) || 0; items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), rating: rt, author: (author || '').trim(), source: (source || '').trim(), text: rest.join(',').trim(), answered: false, draftReply: REPLIES[Math.min(5, Math.max(1, rt || 3))] }); }
    }
    saveAll('reviews', items);
    return { ok: true, count: items.length, kpis: rkpis(items) };
  }
  if (body.answer) { saveAll('reviews', loadAll('reviews').map(r => r.id === body.answer.id ? { ...r, answered: true, reply: body.answer.reply || r.draftReply || '' } : r)); return { ok: true }; }
  return { error: 'Provide list, add, importCsv or answer' };
}


const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && u.pathname === '/api/health') return send(res, 200, { ok: true, product: 'openreview', version: '1.0.0', time: new Date().toISOString() });
    if (req.method === 'GET' && u.pathname === '/api/history') return send(res, 200, loadAll('history'));
    if (req.method === 'POST' && u.pathname === '/api/check') {
      const body = await readBody(req);
      const out = await handleCheck(body);
      return send(res, 200, out);
    }
    if (req.method === 'GET') {
      const p = u.pathname === '/' ? '/index.html' : u.pathname;
      const fp = path.join(__dirname, p);
      if (!fp.startsWith(__dirname)) return send(res, 403, { error: 'forbidden' });
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
        return fs.createReadStream(fp).pipe(res);
      }
      return send(res, 404, { error: 'not found' });
    }
    return send(res, 404, { error: 'unknown route' });
  } catch (e) {
    return send(res, 500, { error: String((e && e.message) || e) });
  }
});
server.listen(PORT, () => console.log('OpenReview listening on http://localhost:' + PORT));

