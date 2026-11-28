import fs from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Serves files from public/ (what express.static() does).
// Uses the callback form of fs.stat and fs.createReadStream.
export const staticFiles = (rootDir) => (req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();

  // Clean page URLs: /architecture serves public/architecture.html.
  let wanted = req.path === '/' ? '/index.html' : req.path;
  if (!path.extname(wanted)) wanted += '.html';
  const filePath = path.normalize(path.join(rootDir, decodeURIComponent(wanted)));
  if (!filePath.startsWith(rootDir)) return next(); // blocks ../ path traversal

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) return next();
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(filePath)] || 'application/octet-stream',
      'Content-Length': stats.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
    return undefined;
  });
  return undefined;
};
