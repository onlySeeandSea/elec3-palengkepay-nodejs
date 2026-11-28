// Loads settings from environment variables (.env is read with Node's built-in loader).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // No .env file: fall back to the defaults below (normal on hosting platforms).
}

const number = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const config = Object.freeze({
  root: ROOT,
  port: number(process.env.PORT, 3000),
  dbFile: process.env.DB_FILE || path.join(ROOT, 'data', 'palengkepay.db'),
  sessionHours: number(process.env.SESSION_HOURS, 12),
  penaltyRatePerMonth: number(process.env.PENALTY_RATE_PER_MONTH, 0.02),
  dueDay: number(process.env.DUE_DAY, 5),
  holidayApiUrl: process.env.HOLIDAY_API_URL || 'https://date.nager.at/api/v3/PublicHolidays',
  countryCode: process.env.COUNTRY_CODE || 'PH',
  auditLog: process.env.AUDIT_LOG || path.join(ROOT, 'data', 'audit.log'),
  // Online payments through Xendit (test mode only). Leave the key blank to turn the feature off.
  // .trim(): a space or line break copied from the dashboard would otherwise break the key.
  xenditSecretKey: (process.env.XENDIT_SECRET_KEY || '').trim(),
  xenditWebhookToken: (process.env.XENDIT_WEBHOOK_TOKEN || '').trim(),
  xenditApiUrl: process.env.XENDIT_API_URL || 'https://api.xendit.co',
  // Where Xendit sends the vendor back after paying. Render sets RENDER_EXTERNAL_URL automatically.
  publicUrl: (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
});
