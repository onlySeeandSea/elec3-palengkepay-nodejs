import path from 'node:path';
import { Router } from './lib/router.js';
import { logger } from './middleware/logger.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { jsonBody } from './middleware/bodyParser.js';
import { staticFiles } from './middleware/staticFiles.js';
import { errorHandler } from './middleware/errorHandler.js';
import { registerRoutes } from './routes/index.js';
import { createHolidayService } from './services/holidayService.js';
import { createAuditLog } from './services/auditLog.js';
import { createXenditService } from './services/xenditService.js';
import { todayIso } from './services/dueDates.js';
import { config } from './config.js';

// Builds the request handler. Everything the app depends on can be passed in,
// so tests can use an in-memory database, a fake holiday API and a fake Xendit.
export const createApp = ({
  db,
  settings = config,
  holidays = createHolidayService({ baseUrl: settings.holidayApiUrl, countryCode: settings.countryCode }),
  audit = createAuditLog(settings.auditLog),
  payments = createXenditService({ secretKey: settings.xenditSecretKey, baseUrl: settings.xenditApiUrl }),
  today = () => todayIso(),
  quiet = false,
} = {}) => {
  const router = new Router();
  router.use(logger({ silent: quiet }));
  router.use(securityHeaders);
  router.use(staticFiles(path.join(settings.root, 'public')));
  router.use(jsonBody);
  registerRoutes(router, { db, holidays, audit, payments, settings, today });
  router.use(errorHandler({ silent: quiet }));
  return router.handler();
};
