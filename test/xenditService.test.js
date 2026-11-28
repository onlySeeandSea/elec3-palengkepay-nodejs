// Unit tests for the Xendit client. fetch is replaced with mock.fn(), so no request leaves the machine.
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createXenditService, verifyCallbackToken, mapInvoiceStatus, PaymentProviderError } from '../src/services/xenditService.js';

const TEST_KEY = 'xnd_development_abc123';
const reply = (status, body) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

describe('createXenditService', () => {
  it('sends a PHP invoice with Basic auth and returns the checkout link', async () => {
    const fetchImpl = mock.fn(() => reply(200, { id: 'inv_1', invoice_url: 'https://checkout-staging.xendit.co/web/inv_1', status: 'PENDING', expiry_date: '2026-12-10T00:00:00Z' }));
    const xendit = createXenditService({ secretKey: TEST_KEY, baseUrl: 'https://api.xendit.test', fetchImpl });
    const invoice = await xendit.createInvoice({ externalId: 'PP-1-abc', amount: 1500, description: 'Rent', payerEmail: 'v@x.test', successUrl: 'https://a/ok', failureUrl: 'https://a/fail' });

    assert.equal(invoice.invoiceUrl, 'https://checkout-staging.xendit.co/web/inv_1');
    const [url, options] = fetchImpl.mock.calls[0].arguments;
    assert.equal(url, 'https://api.xendit.test/v2/invoices');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, `Basic ${Buffer.from(`${TEST_KEY}:`).toString('base64')}`);
    const body = JSON.parse(options.body);
    assert.deepEqual(
      { external_id: body.external_id, amount: body.amount, currency: body.currency, success_redirect_url: body.success_redirect_url },
      { external_id: 'PP-1-abc', amount: 1500, currency: 'PHP', success_redirect_url: 'https://a/ok' },
    );
  });

  it('turns a Xendit error response into a PaymentProviderError without leaking the key', async () => {
    const xendit = createXenditService({ secretKey: TEST_KEY, fetchImpl: () => reply(400, { error_code: 'API_VALIDATION_ERROR', message: 'amount is invalid' }) });
    await assert.rejects(xendit.createInvoice({ externalId: 'x', amount: -1 }), (err) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.match(err.message, /amount is invalid/);
      assert.doesNotMatch(err.message, /xnd_/);
      return true;
    });
  });

  it('reports a network failure as 502 so the vendor can try again', async () => {
    const xendit = createXenditService({ secretKey: TEST_KEY, fetchImpl: () => Promise.reject(new Error('ECONNRESET')) });
    await assert.rejects(xendit.getInvoice('inv_1'), (err) => err.status === 502);
  });

  it('reads an invoice back with its paid amount and channel', async () => {
    const xendit = createXenditService({ secretKey: TEST_KEY, fetchImpl: () => reply(200, { id: 'inv_1', external_id: 'PP-1', status: 'PAID', amount: 1500, paid_amount: 1500, payment_channel: 'GCASH' }) });
    assert.deepEqual(await xendit.getInvoice('inv_1'), { id: 'inv_1', externalId: 'PP-1', status: 'PAID', amount: 1500, paidAmount: 1500, channel: 'GCASH', paidAt: null });
  });

  it('stays off without a key, and refuses live keys', async () => {
    const fetchImpl = mock.fn();
    const warn = mock.method(console, 'warn', () => {});
    for (const secretKey of ['', 'xnd_production_real', 'sk_test_not_xendit', 'xnd_public_development_abc']) {
      const xendit = createXenditService({ secretKey, fetchImpl });
      assert.equal(xendit.enabled, false);
      await assert.rejects(xendit.createInvoice({ externalId: 'x', amount: 1 }), (err) => err.status === 503);
    }
    warn.mock.restore();
    assert.equal(fetchImpl.mock.callCount(), 0);
    assert.match(createXenditService({ secretKey: 'xnd_public_development_abc' }).disabledReason, /PUBLIC key/);
    assert.match(createXenditService({ secretKey: 'abc123token' }).disabledReason, /swapped/);
  });
});

describe('verifyCallbackToken', () => {
  it('accepts only the exact token', () => {
    assert.equal(verifyCallbackToken('secret-token', 'secret-token'), true);
    assert.equal(verifyCallbackToken('secret-tokeN', 'secret-token'), false);
    assert.equal(verifyCallbackToken('short', 'secret-token'), false);
    assert.equal(verifyCallbackToken(undefined, 'secret-token'), false);
  });

  it('never accepts anything when no token is configured', () => {
    assert.equal(verifyCallbackToken('', ''), false);
    assert.equal(verifyCallbackToken('anything', ''), false);
  });
});

describe('mapInvoiceStatus', () => {
  it('maps Xendit statuses to ours', () => {
    assert.equal(mapInvoiceStatus('PAID'), 'paid');
    assert.equal(mapInvoiceStatus('SETTLED'), 'paid');
    assert.equal(mapInvoiceStatus('EXPIRED'), 'expired');
    assert.equal(mapInvoiceStatus('PENDING'), 'pending');
  });
});
