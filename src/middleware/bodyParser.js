import { HttpError } from '../lib/router.js';

const MAX_BYTES = 100_000;

// Reads the request stream with event callbacks and wraps them in a Promise.
export const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BYTES) {
      reject(new HttpError(413, 'Request body is too large'));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

// JSON body parser middleware (what express.json() does).
export const jsonBody = async (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method) || !req.path.startsWith('/api/')) {
    req.body = {};
    return next();
  }
  const raw = await readBody(req);
  if (!raw) {
    req.body = {};
    return next();
  }
  try {
    req.body = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
  return next();
};
