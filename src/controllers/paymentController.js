import crypto from 'node:crypto';
import { HttpError } from '../lib/router.js';
import { sendJson } from '../lib/http.js';
import { validate, rules } from '../services/validation.js';
import * as market from '../services/marketService.js';
import { PaymentProviderError, verifyCallbackToken, mapInvoiceStatus } from '../services/xenditService.js';

// Online rent payment with Xendit (TEST MODE ONLY).
//
// 1. Vendor presses "Pay online"   -> POST /api/bills/:id/pay-online
//    The server takes the amount from the database (never from the browser),
//    creates a Xendit invoice and returns its checkout link.
// 2. Vendor pays on Xendit's hosted page (test GCash, QR Ph or test card).
// 3. Xendit calls                   -> POST /api/webhooks/xendit
//    We check the x-callback-token, ask Xendit to confirm the invoice, then record
//    the payment and issue the official receipt once.
export const paymentController = ({ db, payments, audit, settings, today }) => {
  const asOf = () => today();
  const rate = settings.penaltyRatePerMonth;

  const providerError = (err) => {
    if (err instanceof PaymentProviderError) return new HttpError(err.status, err.message);
    return err;
  };

  const publicUrl = (req) => {
    if (settings.publicUrl) return settings.publicUrl;
    const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    return `${proto}://${req.headers.host}`;
  };

  return {
    // GET /api/payments/online/status  (anyone signed in): lets the page show or hide the button.
    status: (req, res) => sendJson(res, 200, {
      enabled: payments.enabled,
      mode: payments.mode,
      provider: 'Xendit',
      message: payments.enabled ? 'Test mode: no real money moves.' : payments.disabledReason,
    }),

    // POST /api/bills/:id/pay-online  (vendor, own bill only)
    startCheckout: async (req, res) => {
      validate(req.params, { id: [rules.integer('Bill')] });
      if (!payments.enabled) throw new HttpError(503, payments.disabledReason);
      const bill = market.getBill(db, Number(req.params.id), asOf(), rate);
      if (bill.vendorId !== req.user.id) throw new HttpError(403, 'You can only pay your own bills');
      if (bill.status === 'paid' || bill.totalDue <= 0) throw new HttpError(409, 'This bill is already fully paid');

      const now = new Date().toISOString();
      const open = market.reusableCheckout(db, bill.id, bill.totalDue, now);
      if (open) {
        return sendJson(res, 200, { checkoutUrl: open.checkout_url, externalId: open.external_id, amount: open.amount, reused: true, testMode: true });
      }

      const externalId = `PP-${bill.id}-${crypto.randomBytes(4).toString('hex')}`;
      market.createOnlinePayment(db, { billId: bill.id, vendorId: req.user.id, externalId, amount: bill.totalDue });
      const back = `${publicUrl(req)}/app.html`;
      let invoice;
      try {
        invoice = await payments.createInvoice({
          externalId,
          amount: bill.totalDue,
          description: `PalengkePay stall ${bill.stallCode} rent for ${bill.billingMonth} (TEST MODE)`,
          payerEmail: req.user.email,
          successUrl: `${back}?payment=success&ref=${externalId}#statement`,
          failureUrl: `${back}?payment=failed&ref=${externalId}#statement`,
        });
      } catch (err) {
        market.setOnlineStatus(db, externalId, 'expired', 'Checkout could not be created');
        throw providerError(err);
      }
      market.attachInvoice(db, externalId, { invoiceId: invoice.id, checkoutUrl: invoice.invoiceUrl, expiresAt: invoice.expiresAt });
      audit.emit('payment:checkout', { externalId, billId: bill.id, amount: bill.totalDue, by: req.user.id });
      return sendJson(res, 201, { checkoutUrl: invoice.invoiceUrl, externalId, amount: bill.totalDue, reused: false, testMode: true });
    },

    // POST /api/webhooks/xendit  (called by Xendit, no login; protected by the verification token)
    webhook: async (req, res) => {
      if (!settings.xenditWebhookToken) throw new HttpError(503, 'Webhook is not set up (XENDIT_WEBHOOK_TOKEN is empty)');
      if (!verifyCallbackToken(req.headers['x-callback-token'], settings.xenditWebhookToken)) {
        throw new HttpError(401, 'Invalid callback token');
      }
      const { external_id: externalId, id: invoiceId, status } = req.body || {};
      if (!externalId || !invoiceId) throw new HttpError(400, 'Callback is missing external_id or id');

      const online = market.findOnlinePayment(db, externalId);
      // Xendit's dashboard "Test" button sends a sample invoice we never created: acknowledge it and move on.
      if (!online) return sendJson(res, 200, { received: true, ignored: 'unknown external_id' });
      if (online.invoice_id && online.invoice_id !== invoiceId) throw new HttpError(400, 'Invoice ID does not match this payment');

      // Never trust the callback body alone: read the invoice back from Xendit.
      let confirmed;
      try {
        confirmed = await payments.getInvoice(invoiceId);
      } catch (err) {
        throw providerError(err); // non-2xx makes Xendit retry later
      }
      if (confirmed.externalId !== externalId) throw new HttpError(400, 'Invoice belongs to a different payment');

      const result = mapInvoiceStatus(confirmed.status);
      if (result === 'expired') {
        if (online.status === 'pending') market.setOnlineStatus(db, externalId, 'expired');
        return sendJson(res, 200, { received: true, status: 'expired' });
      }
      if (result !== 'paid') return sendJson(res, 200, { received: true, status: 'pending', callbackStatus: status });

      const done = market.completeOnlinePayment(db, externalId, { paidAmount: confirmed.paidAmount, channel: confirmed.channel, invoiceId }, asOf(), rate);
      if (done.receipt) {
        audit.emit('payment:recorded', { receiptNo: done.receipt.receiptNo, billId: online.bill_id, amount: done.receipt.amount, by: 'xendit', reference: invoiceId });
      }
      return sendJson(res, 200, { received: true, status: done.online.status, duplicate: done.duplicate, receiptNo: done.online.receipt_no ?? null });
    },

    // GET /api/payments/online  (admin): every online checkout, including ones flagged for review.
    list: (req, res) => sendJson(res, 200, { onlinePayments: market.listOnlinePayments(db, { status: req.query.status, limit: req.query.limit }) }),
  };
};
