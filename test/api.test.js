// Integration tests: start the real app on a random port with an in-memory
// database, the full sample data, and a fake holiday API (no network needed).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/database.js';
import { seed, DEMO_PASSWORD } from '../src/db/seed.js';
import { createHolidayService } from '../src/services/holidayService.js';
import { createAuditLog } from '../src/services/auditLog.js';
import { config } from '../src/config.js';

// A stand-in for Xendit: keeps invoices in memory and lets a test mark one as paid.
const createFakeXendit = () => {
  const invoices = new Map();
  let next = 1;
  return {
    enabled: true,
    mode: 'test',
    disabledReason: null,
    created: [],
    createInvoice: async (req) => {
      const id = `inv_test_${next++}`;
      invoices.set(id, { id, externalId: req.externalId, status: 'PENDING', amount: req.amount, paidAmount: 0, channel: null });
      const invoice = { id, invoiceUrl: `https://checkout-staging.xendit.co/web/${id}`, status: 'PENDING', expiresAt: '2099-01-01T00:00:00.000Z' };
      return (fake.created.push(req), invoice);
    },
    getInvoice: async (id) => {
      const inv = invoices.get(id);
      if (!inv) throw Object.assign(new Error('not found'), { status: 502 });
      return { ...inv };
    },
    pay: (id, paidAmount) => {
      const inv = invoices.get(id);
      Object.assign(inv, { status: 'PAID', paidAmount: paidAmount ?? inv.amount, channel: 'GCASH' });
    },
    expire: (id) => { invoices.get(id).status = 'EXPIRED'; },
  };
};
const fake = createFakeXendit();
const WEBHOOK_TOKEN = 'test-callback-token';

const TODAY = '2026-12-09';
let server;
let base;
let db;
const audited = [];

const api = async (method, path, { token, body } = {}) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
};

const login = async (email, password = DEMO_PASSWORD) => (await api('POST', '/api/auth/login', { body: { email, password } })).data.token;

before(async () => {
  db = openDatabase(':memory:');
  seed(db, { month: '2026-11' });
  const holidays = createHolidayService({
    baseUrl: 'https://holidays.test',
    fetchImpl: () => Promise.resolve({ ok: true, json: () => Promise.resolve([{ date: '2026-12-07', localName: 'Test Holiday' }]) }),
  });
  const audit = createAuditLog(null);
  audit.on('payment:recorded', (e) => audited.push(e));
  const settings = { ...config, xenditWebhookToken: WEBHOOK_TOKEN, publicUrl: 'https://palengkepay.test' };
  server = http.createServer(createApp({ db, settings, holidays, audit, payments: fake, today: () => TODAY, quiet: true }));
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

describe('sample data', () => {
  it('has at least 20 users in every role and 20+ rows in every main table', () => {
    const roles = Object.fromEntries(db.prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all().map((r) => [r.role, r.n]));
    assert.ok(roles.admin >= 20 && roles.collector >= 20 && roles.vendor >= 20, JSON.stringify(roles));
    for (const table of ['stalls', 'leases', 'bills', 'payments']) {
      assert.ok(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n >= 20, table);
    }
  });

  it('stores passwords as salted hashes, never plain text', () => {
    const rows = db.prepare('SELECT password_hash FROM users LIMIT 5').all();
    for (const r of rows) assert.match(r.password_hash, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
    assert.notEqual(rows[0].password_hash, rows[1].password_hash);
  });
});

describe('auth', () => {
  it('logs in existing sample users of each role', async () => {
    for (const email of ['admin01@palengkepay.test', 'collector05@palengkepay.test', 'vendor20@palengkepay.test']) {
      const res = await api('POST', '/api/auth/login', { body: { email, password: DEMO_PASSWORD } });
      assert.equal(res.status, 200, email);
      assert.ok(res.data.token);
      assert.equal(res.data.user.passwordHash, undefined);
    }
  });

  it('rejects a wrong password with 401', async () => {
    const res = await api('POST', '/api/auth/login', { body: { email: 'admin01@palengkepay.test', password: 'wrong123' } });
    assert.equal(res.status, 401);
  });

  it('registers a brand-new vendor who can log in right away (live demo flow)', async () => {
    const body = { fullName: 'Lourdes Bagsik', email: 'lourdes.bagsik@example.test', phone: '0918 555 0101', password: 'Tindera2026' };
    const res = await api('POST', '/api/auth/register', { body });
    assert.equal(res.status, 201);
    assert.equal(res.data.user.role, 'vendor');
    assert.equal(res.data.user.phone, '09185550101');
    const me = await api('GET', '/api/me', { token: await login('lourdes.bagsik@example.test', 'Tindera2026') });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.fullName, 'Lourdes Bagsik');
  });

  it('refuses a duplicate email with 409 and bad input with 400', async () => {
    const dup = await api('POST', '/api/auth/register', { body: { fullName: 'Copy Cat', email: 'VENDOR01@palengkepay.test', password: 'abc12345' } });
    assert.equal(dup.status, 409);
    const bad = await api('POST', '/api/auth/register', { body: { fullName: 'X', email: 'nope', password: '1' } });
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys(bad.data.details).sort(), ['email', 'fullName', 'password']);
  });

  it('requires a token, and logout ends the session', async () => {
    assert.equal((await api('GET', '/api/me')).status, 401);
    const token = await login('collector02@palengkepay.test');
    assert.equal((await api('POST', '/api/auth/logout', { token })).status, 204);
    assert.equal((await api('GET', '/api/me', { token })).status, 401);
  });
});

describe('roles', () => {
  it('lets only admins list users and create staff accounts', async () => {
    const vendor = await login('vendor03@palengkepay.test');
    assert.equal((await api('GET', '/api/users', { token: vendor })).status, 403);
    const admin = await login('admin01@palengkepay.test');
    const list = await api('GET', '/api/users?role=collector', { token: admin });
    assert.equal(list.data.users.length, 20);
    const created = await api('POST', '/api/users', {
      token: admin,
      body: { fullName: 'Pedro Malabanan', email: 'collector21@palengkepay.test', role: 'collector', password: 'Kolekta2026' },
    });
    assert.equal(created.status, 201);
  });
});

describe('stalls and leases', () => {
  let admin;
  before(async () => { admin = await login('admin02@palengkepay.test'); });

  it('lists and filters stalls', async () => {
    const res = await api('GET', '/api/stalls?section=Isda', { token: admin });
    assert.equal(res.data.stalls.length, 8);
    assert.ok(res.data.stalls.every((s) => s.section === 'Isda'));
  });

  it('creates, updates and deletes a stall', async () => {
    const created = await api('POST', '/api/stalls', { token: admin, body: { code: 'kk-09', section: 'Kakanin', sizeSqm: 4, monthlyRate: 1900 } });
    assert.equal(created.status, 201);
    assert.equal(created.data.stall.code, 'KK-09');
    const updated = await api('PUT', `/api/stalls/${created.data.stall.id}`, { token: admin, body: { monthlyRate: 2000, status: 'maintenance' } });
    assert.equal(updated.data.stall.monthly_rate, 2000);
    assert.equal((await api('DELETE', `/api/stalls/${created.data.stall.id}`, { token: admin })).status, 204);
    assert.equal((await api('GET', `/api/stalls/${created.data.stall.id}`, { token: admin })).status, 404);
  });

  it('blocks a lease on an occupied stall and allows one on an available stall', async () => {
    const stalls = (await api('GET', '/api/stalls', { token: admin })).data.stalls;
    const occupied = stalls.find((s) => s.status === 'occupied');
    const available = stalls.find((s) => s.status === 'available');
    const vendorId = (await api('GET', '/api/users?q=lourdes', { token: admin })).data.users[0].id;
    assert.equal((await api('POST', '/api/leases', { token: admin, body: { stallId: occupied.id, vendorId, startDate: TODAY } })).status, 409);
    const lease = await api('POST', '/api/leases', { token: admin, body: { stallId: available.id, vendorId, startDate: TODAY } });
    assert.equal(lease.status, 201);
    assert.equal((await api('GET', `/api/stalls/${available.id}`, { token: admin })).data.stall.status, 'occupied');
  });
});

describe('billing and payments', () => {
  let admin;
  let collector;
  before(async () => {
    admin = await login('admin03@palengkepay.test');
    collector = await login('collector07@palengkepay.test');
  });

  it('generates December bills with a due date that skips the weekend and the API holiday', async () => {
    const res = await api('POST', '/api/bills/generate', { token: admin, body: { month: '2026-12' } });
    assert.equal(res.status, 201);
    assert.equal(res.data.dueDate, '2026-12-08'); // Dec 5 is Saturday, Dec 7 is the mocked holiday
    assert.equal(res.data.holidaySource, 'api');
    assert.ok(res.data.created >= 40);
    const again = await api('POST', '/api/bills/generate', { token: admin, body: { month: '2026-12' } });
    assert.equal(again.data.created, 0);
  });

  it('shows open bills with penalties for overdue ones', async () => {
    const res = await api('GET', '/api/bills?status=open', { token: collector });
    assert.equal(res.status, 200);
    const overdue = res.data.bills.find((b) => b.status === 'overdue');
    assert.ok(overdue, 'expected at least one overdue bill in the sample data');
    assert.ok(overdue.penalty > 0);
  });

  it('records a payment, issues an OR number and emits an audit event', async () => {
    const bill = (await api('GET', '/api/bills?status=open', { token: collector })).data.bills.find((b) => b.status === 'overdue');
    const res = await api('POST', '/api/payments', { token: collector, body: { billId: bill.id, amount: bill.totalDue, method: 'gcash' } });
    assert.equal(res.status, 201);
    assert.match(res.data.receipt.receiptNo, /^OR-\d{8}-[0-9A-F]{6}$/);
    assert.equal(res.data.receipt.bill.status, 'paid');
    assert.equal(audited.at(-1).receiptNo, res.data.receipt.receiptNo);
  });

  it('refuses overpayment with 422 and vendors with 403', async () => {
    const bill = (await api('GET', '/api/bills?status=open', { token: collector })).data.bills[0];
    const over = await api('POST', '/api/payments', { token: collector, body: { billId: bill.id, amount: bill.totalDue + 1000, method: 'cash' } });
    assert.equal(over.status, 422);
    const vendor = await login('vendor10@palengkepay.test');
    assert.equal((await api('POST', '/api/payments', { token: vendor, body: { billId: bill.id, amount: 1, method: 'cash' } })).status, 403);
  });

  it('gives a vendor their own statement but not other vendors\' bills', async () => {
    const vendor = await login('vendor01@palengkepay.test');
    const statement = await api('GET', '/api/vendors/me/statement', { token: vendor });
    assert.equal(statement.status, 200);
    assert.ok(statement.data.lease.stall_code);
    assert.ok(statement.data.bills.length >= 3);
    const someoneElse = (await api('GET', '/api/bills', { token: collector })).data.bills.find((b) => b.vendorId !== statement.data.vendor.id);
    assert.equal((await api('GET', `/api/bills/${someoneElse.id}`, { token: vendor })).status, 403);
  });

  it('returns dashboard stats for admins', async () => {
    const res = await api('GET', '/api/stats?month=2026-12', { token: admin });
    assert.equal(res.status, 200);
    assert.ok(res.data.stalls.total >= 48);
    assert.ok(res.data.users.vendor >= 40);
    assert.equal(res.data.bySection.length, 6);
  });
});

describe('public endpoints', () => {
  it('serves the health check, holidays and the home page', async () => {
    assert.equal((await api('GET', '/api/health')).data.status, 'ok');
    const holidays = await api('GET', '/api/holidays/2026');
    assert.equal(holidays.data.source, 'api');
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  });

  it('serves the architecture page at /architecture and /architecture.html', async () => {
    for (const path of ['/architecture', '/architecture.html']) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /PalengkePay System Architecture/);
    }
  });

  it('does not serve files outside public/', async () => {
    const res = await fetch(`${base}/..%2Fpackage.json`);
    assert.equal(res.status, 404);
  });
});

describe('online payment with Xendit (fake provider, no network)', () => {
  let admin;
  let vendor;
  let bill;
  let checkout;

  const webhook = (body, token = WEBHOOK_TOKEN) => fetch(`${base}/api/webhooks/xendit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-callback-token': token } : {}) },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, data: await r.json() }));

  before(async () => {
    admin = await login('admin01@palengkepay.test');
    // Find a vendor with an unpaid bill.
    const open = (await api('GET', '/api/bills?status=open', { token: admin })).data.bills;
    const { users } = (await api('GET', '/api/users?role=vendor', { token: admin })).data;
    const target = open.find((b) => b.status !== 'paid');
    const email = users.find((u) => u.id === target.vendorId).email;
    vendor = await login(email);
    bill = target;
  });

  it('reports that online payment is on, in test mode', async () => {
    const res = await api('GET', '/api/payments/online/status', { token: vendor });
    assert.equal(res.status, 200);
    assert.equal(res.data.enabled, true);
    assert.equal(res.data.mode, 'test');
  });

  it('creates a checkout for the amount in the database, not one sent by the browser', async () => {
    const res = await api('POST', `/api/bills/${bill.id}/pay-online`, { token: vendor, body: { amount: 1 } });
    assert.equal(res.status, 201);
    assert.match(res.data.checkoutUrl, /^https:\/\/checkout-staging\.xendit\.co\//);
    assert.equal(res.data.amount, bill.totalDue);
    const sent = fake.created.at(-1);
    assert.equal(sent.amount, bill.totalDue);
    assert.match(sent.successUrl, /^https:\/\/palengkepay\.test\/app\.html\?payment=success/);
    checkout = res.data;
  });

  it('reuses the open checkout when the vendor presses Pay online again', async () => {
    const res = await api('POST', `/api/bills/${bill.id}/pay-online`, { token: vendor });
    assert.equal(res.status, 200);
    assert.equal(res.data.reused, true);
    assert.equal(res.data.externalId, checkout.externalId);
  });

  it('only lets vendors pay their own bills', async () => {
    const collector = await login('collector01@palengkepay.test');
    assert.equal((await api('POST', `/api/bills/${bill.id}/pay-online`, { token: collector })).status, 403);
    const { users } = (await api('GET', '/api/users?role=vendor', { token: admin })).data;
    const other = await login(users.find((u) => u.id !== bill.vendorId).email);
    assert.equal((await api('POST', `/api/bills/${bill.id}/pay-online`, { token: other })).status, 403);
    assert.equal((await api('POST', '/api/bills/999999/pay-online', { token: vendor })).status, 404);
  });

  it('rejects a webhook with a missing or wrong callback token', async () => {
    const online = fake.created.length;
    const body = { id: 'inv_test_1', external_id: checkout.externalId, status: 'PAID' };
    assert.equal((await webhook(body, null)).status, 401);
    assert.equal((await webhook(body, 'wrong-token-of-same-size')).status, 401);
    assert.equal(fake.created.length, online);
  });

  it('does not record a payment when Xendit says the invoice is not paid yet', async () => {
    const res = await webhook({ id: 'inv_test_1', external_id: checkout.externalId, status: 'PAID' });
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'pending');
    const after = (await api('GET', `/api/bills/${bill.id}`, { token: vendor })).data.bill;
    assert.equal(after.paid, bill.paid);
  });

  it('records the payment once after Xendit confirms it, and ignores repeats', async () => {
    fake.pay('inv_test_1');
    const first = await webhook({ id: 'inv_test_1', external_id: checkout.externalId, status: 'PAID' });
    assert.equal(first.status, 200);
    assert.equal(first.data.status, 'paid');
    assert.match(first.data.receiptNo, /^OR-\d{8}-[0-9A-F]{6}$/);
    const again = await webhook({ id: 'inv_test_1', external_id: checkout.externalId, status: 'PAID' });
    assert.equal(again.data.duplicate, true);

    const statement = (await api('GET', '/api/vendors/me/statement', { token: vendor })).data;
    assert.equal(statement.bills.find((b) => b.id === bill.id).status, 'paid');
    assert.equal(statement.payments.filter((p) => p.reference === 'inv_test_1').length, 1);
    assert.equal(statement.payments.find((p) => p.reference === 'inv_test_1').method, 'xendit');
    assert.equal(statement.onlinePayments[0].status, 'paid');
    assert.equal((await api('POST', `/api/bills/${bill.id}/pay-online`, { token: vendor })).status, 409);
  });

  it('acknowledges Xendit dashboard test callbacks for invoices it never created', async () => {
    const res = await webhook({ id: 'inv_sample', external_id: 'invoice_123124123', status: 'PAID' });
    assert.equal(res.status, 200);
    assert.equal(res.data.ignored, 'unknown external_id');
  });

  it('flags a payment for review when Xendit reports a different amount', async () => {
    const open = (await api('GET', '/api/bills?status=open', { token: admin })).data.bills;
    const target = open.find((b) => b.totalDue > 10);
    const { users } = (await api('GET', '/api/users?role=vendor', { token: admin })).data;
    const token = await login(users.find((u) => u.id === target.vendorId).email);
    const started = (await api('POST', `/api/bills/${target.id}/pay-online`, { token })).data;
    const invoiceId = `inv_test_${fake.created.length}`;
    fake.pay(invoiceId, target.totalDue - 10);
    const res = await webhook({ id: invoiceId, external_id: started.externalId, status: 'PAID' });
    assert.equal(res.data.status, 'review');
    const list = (await api('GET', '/api/payments/online?status=review', { token: admin })).data.onlinePayments;
    assert.ok(list.some((o) => o.external_id === started.externalId));
    assert.equal((await api('GET', `/api/bills/${target.id}`, { token: admin })).data.bill.paid, target.paid);
  });

  it('marks an expired checkout as expired', async () => {
    const open = (await api('GET', '/api/bills?status=open', { token: admin })).data.bills;
    const target = open.find((b) => b.status !== 'paid');
    const { users } = (await api('GET', '/api/users?role=vendor', { token: admin })).data;
    const token = await login(users.find((u) => u.id === target.vendorId).email);
    const started = (await api('POST', `/api/bills/${target.id}/pay-online`, { token })).data;
    const invoiceId = `inv_test_${fake.created.length}`;
    fake.expire(invoiceId);
    const res = await webhook({ id: invoiceId, external_id: started.externalId, status: 'EXPIRED' });
    assert.equal(res.data.status, 'expired');
  });
});
