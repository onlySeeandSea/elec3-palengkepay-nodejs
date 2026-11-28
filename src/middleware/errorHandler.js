import { sendJson } from '../lib/http.js';

// Error-handling middleware: four parameters (err, req, res, next).
// Every error becomes the same JSON shape: { "error": "...", "details": {...} }
export const errorHandler = ({ silent = false } = {}) => (err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.code === 'ERR_SQLITE_ERROR' && /UNIQUE/.test(err.message) ? 409 : 500);
  if (status >= 500 && !silent) console.error(err);
  const message = status >= 500 ? 'Something went wrong on the server' : err.message;
  if (res.headersSent) {
    res.end();
    return;
  }
  if (!req.path.startsWith('/api/') && status === 404) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Not found</title><p>Page not found. <a href="/">Back to PalengkePay</a></p>');
    return;
  }
  sendJson(res, status, err.details ? { error: message, details: err.details } : { error: message });
};
