import { HttpError } from '../lib/router.js';

export const SECTIONS = ['Isda', 'Karne', 'Gulay', 'Prutas', 'Dry Goods', 'Kakanin'];
export const ROLES = ['admin', 'collector', 'vendor'];
export const METHODS = ['cash', 'gcash'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PH_MOBILE = /^(09|\+639)\d{9}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Each rule returns an error message, or null when the value is valid.
export const rules = {
  required: (label) => (v) => (v === undefined || v === null || String(v).trim() === '' ? `${label} is required` : null),
  text: (label, min, max) => (v) => {
    const s = String(v ?? '').trim();
    if (s.length < min) return `${label} must be at least ${min} characters`;
    if (s.length > max) return `${label} must be at most ${max} characters`;
    return null;
  },
  email: (v) => (EMAIL.test(String(v ?? '').trim()) ? null : 'Enter a valid email address'),
  phone: (v) => (v === undefined || v === '' || PH_MOBILE.test(String(v).replace(/[\s-]/g, '')) ? null : 'Use a PH mobile number such as 09171234567'),
  password: (v) => {
    const s = String(v ?? '');
    if (s.length < 8) return 'Password must be at least 8 characters';
    if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return 'Password must contain letters and numbers';
    return null;
  },
  positive: (label, max = 1_000_000) => (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return `${label} must be a number greater than 0`;
    if (n > max) return `${label} must not exceed ${max.toLocaleString('en-PH')}`;
    return null;
  },
  oneOf: (label, options) => (v) => (options.includes(v) ? null : `${label} must be one of: ${options.join(', ')}`),
  month: (v) => (MONTH.test(String(v ?? '')) ? null : 'Billing month must look like 2026-12'),
  date: (label) => (v) => (DATE.test(String(v ?? '')) && !Number.isNaN(Date.parse(v)) ? null : `${label} must be a date like 2026-12-01`),
  integer: (label) => (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? null : `${label} must be a valid ID`),
};

// schema = { fieldName: [rule, rule] }. Throws a 400 HttpError listing every problem.
export const validate = (body, schema) => {
  const details = {};
  for (const [field, fieldRules] of Object.entries(schema)) {
    for (const rule of fieldRules) {
      const message = rule(body?.[field]);
      if (message) {
        details[field] = message;
        break;
      }
    }
  }
  if (Object.keys(details).length > 0) {
    throw new HttpError(400, 'Please fix the highlighted fields', details);
  }
  return body;
};

export const normalizePhone = (phone) => {
  if (!phone) return null;
  const digits = String(phone).replace(/[\s-]/g, '');
  return digits.startsWith('+63') ? `0${digits.slice(3)}` : digits;
};
