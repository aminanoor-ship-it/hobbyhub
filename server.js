'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handleApi } = require('./lib/routes');
const { HttpError } = require('./lib/util');

const PUBLIC_DIR = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
};

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'; frame-ancestors 'none'",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY, ...headers });
  res.end(body);
}
const sendJson = (res, status, data) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (_e) { return send(res, 400, 'Bad request'); }
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || path.basename(file).startsWith('.')) return send(res, 404, 'Not found');
  return fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Page not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { ...SECURITY, 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
    return req.method === 'HEAD' ? res.end() : fs.createReadStream(file).pipe(res);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        const { status, data } = await handleApi(req, res, url.pathname.replace(/\/+$/, ''), Object.fromEntries(url.searchParams));
        return sendJson(res, status, data);
      }
      return serveStatic(req, res, url.pathname);
    } catch (error) {
      if (error instanceof HttpError) return sendJson(res, error.status, { message: error.message });
      console.error(error);
      return sendJson(res, 500, { message: 'Something went wrong. Please try again.' });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3002);
  const host = process.env.HOST || '127.0.0.1'; // 127.0.0.1 behind nginx (Linux); 0.0.0.0 to serve directly (Windows)
  createServer().listen(port, host, () => console.log(`HobbyHub running on http://${host}:${port}`));
}

module.exports = { createServer };
