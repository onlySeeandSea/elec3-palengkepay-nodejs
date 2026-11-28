import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Router, HttpError } from '../src/lib/router.js';
import { jsonBody } from '../src/middleware/bodyParser.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requireRole } from '../src/middleware/auth.js';
import { sendJson } from '../src/lib/http.js';

// A tiny app built only from the router and middleware, to test them on their own.
describe('Router and middleware', () => {
  let server;
  let base;
  const order = [];

  before(async () => {
    const router = new Router();
    router.use((req, res, next) => { order.push('first'); next(); });
    router.use(jsonBody);
    router.get('/api/items/:id', (req, res) => sendJson(res, 200, { id: req.params.id, q: req.query.q }));
    router.post('/api/echo', (req, res) => sendJson(res, 201, req.body));
    router.get('/api/boom', () => { throw new Error('secret detail'); });
    router.get('/api/async', async () => { throw new HttpError(418, 'I am a teapot'); });
    router.get('/api/admin', (req, res, next) => { req.user = { role: 'vendor' }; next(); }, requireRole('admin'), (req, res) => sendJson(res, 200, {}));
    router.use(errorHandler({ silent: true }));
    server = http.createServer(router.handler());
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  it('reads path params and the query string', async () => {
    const res = await fetch(`${base}/api/items/42?q=isda`);
    assert.deepEqual(await res.json(), { id: '42', q: 'isda' });
    assert.equal(order[0], 'first');
  });

  it('parses JSON bodies', async () => {
    const res = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"stall":"IS-01"}' });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { stall: 'IS-01' });
  });

  it('answers 400 for invalid JSON', async () => {
    const res = await fetch(`${base}/api/echo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal(res.status, 400);
  });

  it('hides internal error details behind a 500', async () => {
    const res = await fetch(`${base}/api/boom`);
    assert.equal(res.status, 500);
    assert.doesNotMatch(await res.text(), /secret detail/);
  });

  it('sends rejected async handlers to the error handler', async () => {
    const res = await fetch(`${base}/api/async`);
    assert.equal(res.status, 418);
  });

  it('returns 404 for unknown endpoints and 405 for the wrong method', async () => {
    assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
    assert.equal((await fetch(`${base}/api/echo`)).status, 405);
  });

  it('blocks the wrong role with 403', async () => {
    assert.equal((await fetch(`${base}/api/admin`)).status, 403);
  });
});
