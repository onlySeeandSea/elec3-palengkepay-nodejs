import { sendJson } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { authController } from '../controllers/authController.js';
import { marketController } from '../controllers/marketController.js';
import { paymentController } from '../controllers/paymentController.js';

// Registers every REST endpoint. Each route lists its middleware in order:
// requireAuth -> requireRole -> controller.
export const registerRoutes = (router, ctx) => {
  const auth = authController(ctx);
  const market = marketController(ctx);
  const online = paymentController(ctx);
  const signedIn = requireAuth(ctx.db);
  const admin = requireRole('admin');
  const staff = requireRole('admin', 'collector');
  const vendor = requireRole('vendor');

  router.get('/api/health', (req, res) => sendJson(res, 200, { status: 'ok', service: 'palengkepay' }));

  router.post('/api/auth/register', auth.register);
  router.post('/api/auth/login', auth.login);
  router.post('/api/auth/logout', signedIn, auth.logout);
  router.get('/api/me', signedIn, auth.me);

  router.get('/api/users', signedIn, admin, auth.listUsers);
  router.post('/api/users', signedIn, admin, auth.createUser);

  router.get('/api/stalls', signedIn, market.listStalls);
  router.get('/api/stalls/:id', signedIn, market.getStall);
  router.post('/api/stalls', signedIn, admin, market.createStall);
  router.put('/api/stalls/:id', signedIn, admin, market.updateStall);
  router.delete('/api/stalls/:id', signedIn, admin, market.deleteStall);

  router.get('/api/leases', signedIn, admin, market.listLeases);
  router.post('/api/leases', signedIn, admin, market.createLease);
  router.put('/api/leases/:id/end', signedIn, admin, market.endLease);

  router.post('/api/bills/generate', signedIn, admin, market.generateBills);
  router.get('/api/bills', signedIn, staff, market.listBills);
  router.get('/api/bills/:id', signedIn, market.getBill);

  router.post('/api/payments', signedIn, staff, market.recordPayment);
  router.get('/api/payments', signedIn, staff, market.listPayments);

  // Online payment with Xendit (test mode). The webhook has no login: it is checked with the callback token.
  router.get('/api/payments/online/status', signedIn, online.status);
  router.get('/api/payments/online', signedIn, admin, online.list);
  router.post('/api/bills/:id/pay-online', signedIn, vendor, online.startCheckout);
  router.post('/api/webhooks/xendit', online.webhook);

  router.get('/api/vendors/me/statement', signedIn, vendor, market.myStatement);
  router.get('/api/vendors/:id/statement', signedIn, staff, market.vendorStatement);

  router.get('/api/stats', signedIn, admin, market.stats);
  router.get('/api/holidays/:year', market.holidays);
};
