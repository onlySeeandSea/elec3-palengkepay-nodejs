// Data access and market operations. Controllers call these functions;
// they never write SQL themselves.
import { HttpError } from '../lib/router.js';
import { transaction } from '../db/database.js';
import { hashPassword } from './authService.js';
import { summarizeBill, totals, validatePaymentAmount, generateReceiptNo, roundPeso } from './billing.js';
import { computeDueDate } from './dueDates.js';

const notFound = (what) => new HttpError(404, `${what} not found`);

/* ---------- Users ---------- */

export const listUsers = (db, { role, q } = {}) => {
  const where = [];
  const args = [];
  if (role) { where.push('role = ?'); args.push(role); }
  if (q) { where.push('(full_name LIKE ? OR email LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  const sql = `SELECT id, full_name, email, phone, role, created_at FROM users
               ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY role, full_name`;
  return db.prepare(sql).all(...args);
};

export const createUser = async (db, { fullName, email, phone, role, password }) => {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim());
  if (existing) throw new HttpError(409, 'An account with this email already exists');
  const hash = await hashPassword(password);
  const info = db.prepare('INSERT INTO users (full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(fullName.trim(), email.trim().toLowerCase(), phone || null, role, hash);
  return db.prepare('SELECT id, full_name, email, phone, role, created_at FROM users WHERE id = ?').get(info.lastInsertRowid);
};

export const findUserByEmail = (db, email) => db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim());

/* ---------- Stalls ---------- */

export const listStalls = (db, { section, status, q } = {}) => {
  const where = [];
  const args = [];
  if (section) { where.push('s.section = ?'); args.push(section); }
  if (status) { where.push('s.status = ?'); args.push(status); }
  if (q) { where.push('(s.code LIKE ? OR u.full_name LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  return db.prepare(`
    SELECT s.*, l.id AS lease_id, u.id AS vendor_id, u.full_name AS vendor_name
    FROM stalls s
    LEFT JOIN leases l ON l.stall_id = s.id AND l.status = 'active'
    LEFT JOIN users u ON u.id = l.vendor_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY s.section, s.code`).all(...args);
};

export const getStall = (db, id) => {
  const stall = db.prepare('SELECT * FROM stalls WHERE id = ?').get(id);
  if (!stall) throw notFound('Stall');
  return stall;
};

export const createStall = (db, { code, section, sizeSqm, monthlyRate }) => {
  const info = db.prepare('INSERT INTO stalls (code, section, size_sqm, monthly_rate) VALUES (?, ?, ?, ?)')
    .run(code.trim().toUpperCase(), section, Number(sizeSqm), roundPeso(Number(monthlyRate)));
  return getStall(db, info.lastInsertRowid);
};

export const updateStall = (db, id, { code, section, sizeSqm, monthlyRate, status }) => {
  const stall = getStall(db, id);
  const nextStatus = status ?? stall.status;
  const hasActiveLease = db.prepare("SELECT 1 FROM leases WHERE stall_id = ? AND status = 'active'").get(id);
  if (hasActiveLease && nextStatus !== 'occupied') {
    throw new HttpError(409, 'End the active lease before changing this stall to available or maintenance');
  }
  if (!hasActiveLease && nextStatus === 'occupied') {
    throw new HttpError(409, 'A stall becomes occupied only through a lease');
  }
  db.prepare('UPDATE stalls SET code = ?, section = ?, size_sqm = ?, monthly_rate = ?, status = ? WHERE id = ?').run(
    (code ?? stall.code).trim().toUpperCase(),
    section ?? stall.section,
    Number(sizeSqm ?? stall.size_sqm),
    roundPeso(Number(monthlyRate ?? stall.monthly_rate)),
    nextStatus,
    id,
  );
  return getStall(db, id);
};

export const deleteStall = (db, id) => {
  getStall(db, id);
  const used = db.prepare('SELECT 1 FROM leases WHERE stall_id = ?').get(id);
  if (used) throw new HttpError(409, 'This stall has lease history and cannot be deleted. Set it to maintenance instead');
  db.prepare('DELETE FROM stalls WHERE id = ?').run(id);
};

/* ---------- Leases ---------- */

export const listLeases = (db, { status } = {}) => db.prepare(`
  SELECT l.*, s.code AS stall_code, s.section, s.monthly_rate, u.full_name AS vendor_name, u.email AS vendor_email
  FROM leases l JOIN stalls s ON s.id = l.stall_id JOIN users u ON u.id = l.vendor_id
  ${status ? 'WHERE l.status = ?' : ''}
  ORDER BY l.status, s.code`).all(...(status ? [status] : []));

export const createLease = (db, { stallId, vendorId, startDate }) => transaction(db, () => {
  const stall = getStall(db, stallId);
  if (stall.status !== 'available') throw new HttpError(409, `Stall ${stall.code} is not available (${stall.status})`);
  const vendor = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'vendor'").get(vendorId);
  if (!vendor) throw new HttpError(400, 'Choose an existing vendor account');
  const busy = db.prepare("SELECT 1 FROM leases WHERE vendor_id = ? AND status = 'active'").get(vendorId);
  if (busy) throw new HttpError(409, `${vendor.full_name} already rents a stall. End that lease first`);
  const info = db.prepare('INSERT INTO leases (stall_id, vendor_id, start_date) VALUES (?, ?, ?)').run(stallId, vendorId, startDate);
  db.prepare("UPDATE stalls SET status = 'occupied' WHERE id = ?").run(stallId);
  return db.prepare('SELECT * FROM leases WHERE id = ?').get(info.lastInsertRowid);
});

export const endLease = (db, id, endDate) => transaction(db, () => {
  const lease = db.prepare('SELECT * FROM leases WHERE id = ?').get(id);
  if (!lease) throw notFound('Lease');
  if (lease.status === 'ended') throw new HttpError(409, 'This lease has already ended');
  db.prepare("UPDATE leases SET status = 'ended', end_date = ? WHERE id = ?").run(endDate, id);
  db.prepare("UPDATE stalls SET status = 'available' WHERE id = ?").run(lease.stall_id);
  return db.prepare('SELECT * FROM leases WHERE id = ?').get(id);
});

/* ---------- Bills and payments ---------- */

export const generateBills = (db, month, holidays, dueDay) => transaction(db, () => {
  const dueDate = computeDueDate(month, holidays, dueDay);
  const active = db.prepare(`
    SELECT l.id, s.monthly_rate FROM leases l JOIN stalls s ON s.id = l.stall_id
    WHERE l.status = 'active' AND l.start_date <= ?`).all(`${month}-31`);
  const insert = db.prepare('INSERT OR IGNORE INTO bills (lease_id, billing_month, amount, due_date) VALUES (?, ?, ?, ?)');
  let created = 0;
  for (const lease of active) {
    created += Number(insert.run(lease.id, month, lease.monthly_rate, dueDate).changes);
  }
  return { month, dueDate, created, skipped: active.length - created };
});

const paymentsByBill = (db, billIds) => {
  const map = new Map(billIds.map((id) => [id, []]));
  if (billIds.length === 0) return map;
  const rows = db.prepare(`SELECT * FROM payments WHERE bill_id IN (${billIds.map(() => '?').join(',')}) ORDER BY paid_at`).all(...billIds);
  for (const row of rows) map.get(row.bill_id).push(row);
  return map;
};

const BILL_SELECT = `
  SELECT b.*, s.code AS stall_code, s.section, u.id AS vendor_id, u.full_name AS vendor_name
  FROM bills b JOIN leases l ON l.id = b.lease_id JOIN stalls s ON s.id = l.stall_id JOIN users u ON u.id = l.vendor_id`;

const withSummary = (rows, payMap, asOf, rate) => rows.map((row) => ({
  ...summarizeBill(row, payMap.get(row.id) ?? [], asOf, rate),
  stallCode: row.stall_code,
  section: row.section,
  vendorId: row.vendor_id,
  vendorName: row.vendor_name,
}));

export const listBills = (db, { month, status, q, vendorId } = {}, asOf, rate) => {
  const where = [];
  const args = [];
  if (month) { where.push('b.billing_month = ?'); args.push(month); }
  if (vendorId) { where.push('u.id = ?'); args.push(vendorId); }
  if (q) { where.push('(s.code LIKE ? OR u.full_name LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  const rows = db.prepare(`${BILL_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY b.billing_month DESC, s.code`).all(...args);
  const summaries = withSummary(rows, paymentsByBill(db, rows.map((r) => r.id)), asOf, rate);
  if (!status) return summaries;
  if (status === 'open') return summaries.filter((s) => s.status !== 'paid');
  return summaries.filter((s) => s.status === status);
};

export const getBill = (db, id, asOf, rate) => {
  const row = db.prepare(`${BILL_SELECT} WHERE b.id = ?`).get(id);
  if (!row) throw notFound('Bill');
  return withSummary([row], paymentsByBill(db, [row.id]), asOf, rate)[0];
};

export const recordPayment = (db, { billId, amount, method, collectorId }, asOf, rate) => transaction(db, () => {
  const summary = getBill(db, billId, asOf, rate);
  const value = roundPeso(Number(amount));
  try {
    validatePaymentAmount(value, summary);
  } catch (err) {
    throw new HttpError(422, err.message);
  }
  const receiptNo = generateReceiptNo(new Date());
  const paidAt = new Date().toISOString();
  db.prepare('INSERT INTO payments (bill_id, collector_id, amount, method, receipt_no, paid_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(billId, collectorId, value, method, receiptNo, paidAt);
  return { receiptNo, paidAt, amount: value, method, bill: getBill(db, billId, asOf, rate) };
});

export const listPayments = (db, { collectorId, vendorId, limit = 50 } = {}) => {
  const where = [];
  const args = [];
  if (collectorId) { where.push('p.collector_id = ?'); args.push(collectorId); }
  if (vendorId) { where.push('l.vendor_id = ?'); args.push(vendorId); }
  args.push(Math.min(Number(limit) || 50, 500));
  return db.prepare(`
    SELECT p.*, b.billing_month, s.code AS stall_code, v.full_name AS vendor_name, c.full_name AS collector_name
    FROM payments p JOIN bills b ON b.id = p.bill_id JOIN leases l ON l.id = b.lease_id
    JOIN stalls s ON s.id = l.stall_id JOIN users v ON v.id = l.vendor_id JOIN users c ON c.id = p.collector_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY p.paid_at DESC LIMIT ?`).all(...args);
};

export const vendorStatement = (db, vendorId, asOf, rate) => {
  const vendor = db.prepare("SELECT id, full_name, email, phone FROM users WHERE id = ? AND role = 'vendor'").get(vendorId);
  if (!vendor) throw notFound('Vendor');
  const lease = db.prepare(`
    SELECT l.*, s.code AS stall_code, s.section, s.size_sqm, s.monthly_rate
    FROM leases l JOIN stalls s ON s.id = l.stall_id WHERE l.vendor_id = ? AND l.status = 'active'`).get(vendorId) ?? null;
  const bills = listBills(db, { vendorId }, asOf, rate);
  return { vendor, lease, bills, totals: totals(bills), payments: listPayments(db, { vendorId, limit: 100 }) };
};

/* ---------- Dashboard numbers ---------- */

export const marketStats = (db, month, asOf, rate) => {
  const stallCounts = db.prepare('SELECT status, COUNT(*) AS n FROM stalls GROUP BY status').all();
  const count = (status) => stallCounts.find((r) => r.status === status)?.n ?? 0;
  const totalStalls = stallCounts.reduce((sum, r) => sum + r.n, 0);
  const monthBills = listBills(db, { month }, asOf, rate);
  const allOpen = listBills(db, { status: 'open' }, asOf, rate);
  const bySection = db.prepare(`
    SELECT s.section, COUNT(*) AS stalls, SUM(CASE WHEN s.status = 'occupied' THEN 1 ELSE 0 END) AS occupied
    FROM stalls s GROUP BY s.section ORDER BY s.section`).all();
  const users = db.prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all();
  return {
    month,
    stalls: { total: totalStalls, occupied: count('occupied'), available: count('available'), maintenance: count('maintenance') },
    occupancyRate: totalStalls ? roundPeso((count('occupied') / totalStalls) * 100) : 0,
    thisMonth: totals(monthBills),
    outstanding: totals(allOpen),
    overdueBills: allOpen.filter((b) => b.status.includes('overdue')).length,
    bySection,
    users: Object.fromEntries(users.map((r) => [r.role, r.n])),
  };
};
