import crypto from 'node:crypto';

// Payment provider integration: Xendit Invoices API (hosted checkout page), TEST MODE ONLY.
// Docs: https://docs.xendit.co/apidocs  ·  POST /v2/invoices  ·  GET /v2/invoices/{id}
//
// - The secret key stays on the server; the browser only ever sees the checkout URL.
// - fetchImpl is injectable so unit tests never call the real API.
// - Live keys (xnd_production_...) are refused: this is a class sample and must never move real money.

export class PaymentProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'PaymentProviderError';
    this.status = status;
  }
}

export const isTestKey = (key) => typeof key === 'string' && key.startsWith('xnd_development_');
export const isLiveKey = (key) => typeof key === 'string' && key.startsWith('xnd_production_');

// Xendit does not sign webhooks; it sends your verification token in the x-callback-token header.
// Compare it in constant time so the check does not leak how many characters matched.
export const verifyCallbackToken = (received, expected) => {
  if (!expected || typeof received !== 'string' || received.length === 0) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Maps Xendit invoice statuses to ours.
export const mapInvoiceStatus = (status) => ({ PAID: 'paid', SETTLED: 'paid', EXPIRED: 'expired' }[status] ?? 'pending');

export const createXenditService = ({ secretKey = '', baseUrl = 'https://api.xendit.co', fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) => {
  let disabledReason = null;
  if (!secretKey) disabledReason = 'Online payment is not set up yet (XENDIT_SECRET_KEY is empty).';
  else if (isLiveKey(secretKey)) disabledReason = 'A live Xendit key was given. This sample only accepts test keys (xnd_development_...).';
  else if (secretKey.startsWith('xnd_public_')) disabledReason = 'XENDIT_SECRET_KEY holds the PUBLIC key (xnd_public_...). Use the secret key from Settings > Developers > API Keys > Generate secret key; it starts with xnd_development_.';
  else if (!secretKey.startsWith('xnd_')) disabledReason = 'XENDIT_SECRET_KEY does not start with xnd_ at all. It may hold the webhook verification token: check that the key and the token are not swapped.';
  else if (!isTestKey(secretKey)) disabledReason = 'XENDIT_SECRET_KEY does not look like a Xendit test key: it must start with xnd_development_.';
  if (disabledReason && secretKey) console.warn(`[xendit] ${disabledReason} Online payment is turned off.`);

  const auth = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;

  const call = async (method, path, body) => {
    if (disabledReason) throw new PaymentProviderError(disabledReason, 503);
    let res;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new PaymentProviderError(`Cannot reach Xendit (${err.name === 'TimeoutError' ? 'timed out' : err.message}). Please try again.`, 502);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Xendit errors look like { error_code, message }. Never echo the key or headers.
      throw new PaymentProviderError(`Xendit refused the request: ${data.message || data.error_code || `HTTP ${res.status}`}`, 502);
    }
    return data;
  };

  return {
    enabled: !disabledReason,
    mode: disabledReason ? 'off' : 'test',
    disabledReason,

    // Creates a hosted checkout page. Returns { id, invoiceUrl, status, expiresAt }.
    createInvoice: async ({ externalId, amount, description, payerEmail, successUrl, failureUrl, durationSeconds = 86400 }) => {
      const data = await call('POST', '/v2/invoices', {
        external_id: externalId,
        amount,
        currency: 'PHP',
        description,
        payer_email: payerEmail,
        invoice_duration: durationSeconds,
        success_redirect_url: successUrl,
        failure_redirect_url: failureUrl,
      });
      if (!data.id || !data.invoice_url) throw new PaymentProviderError('Xendit returned an invoice without an ID or checkout link', 502);
      return { id: data.id, invoiceUrl: data.invoice_url, status: data.status, expiresAt: data.expiry_date ?? null };
    },

    // Reads the invoice back from Xendit, so a webhook is only trusted after Xendit confirms it.
    getInvoice: async (invoiceId) => {
      const data = await call('GET', `/v2/invoices/${encodeURIComponent(invoiceId)}`);
      return {
        id: data.id,
        externalId: data.external_id,
        status: data.status,
        amount: Number(data.amount),
        paidAmount: Number(data.paid_amount ?? data.amount),
        channel: data.payment_channel || data.payment_method || null,
        paidAt: data.paid_at ?? null,
      };
    },
  };
};
