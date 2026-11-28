// Sample data for PalengkePay. Every name here is made up.
//
//   npm run seed          wipe the database and load fresh sample data
//   (server start)        loads sample data automatically when the database is empty
//
// What gets created (see README "Sample data"):
//   20 admins, 20 collectors, 40 vendors   (all use the password in DEMO_PASSWORD)
//   48 stalls in 6 sections, 40 active leases + 4 ended leases
//   3 months of bills (120) and about 90 payments
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { openDatabase, transaction } from './database.js';
import { hashPasswordSync } from '../services/authService.js';
import { computeDueDate, currentMonth, monthsBack } from '../services/dueDates.js';
import { roundPeso } from '../services/billing.js';

export const DEMO_PASSWORD = 'Palengke@2026';

const FIRST = ['Maria', 'Jose', 'Andres', 'Liza', 'Ramon', 'Teresita', 'Rodel', 'Analyn', 'Ernesto', 'Marites',
  'Jun', 'Rowena', 'Dante', 'Cherry', 'Nestor', 'Lorna', 'Arnel', 'Gemma', 'Rogelio', 'Divina',
  'Bong', 'Josefa', 'Edgardo', 'Rosalie', 'Wilfredo', 'Nenita', 'Ricardo', 'Imelda', 'Danilo', 'Corazon'];
const LAST = ['Dela Cruz', 'Santos', 'Reyes', 'Bautista', 'Garcia', 'Mendoza', 'Villanueva', 'Ramos', 'Aquino', 'Castillo',
  'Navarro', 'Soriano', 'Pascual', 'Manalo', 'Salazar', 'Domingo', 'Gatchalian', 'Tolentino', 'Macaraeg', 'Dizon',
  'Lacson', 'Agustin', 'Panganiban', 'Mercado', 'Bernardo', 'Ocampo', 'Valdez', 'Galang', 'Cabrera', 'Lim'];

const SECTION_PLAN = [
  { section: 'Isda', prefix: 'IS', rate: 3200, size: 6 },
  { section: 'Karne', prefix: 'KR', rate: 3500, size: 6 },
  { section: 'Gulay', prefix: 'GL', rate: 2400, size: 5 },
  { section: 'Prutas', prefix: 'PR', rate: 2600, size: 5 },
  { section: 'Dry Goods', prefix: 'DG', rate: 2800, size: 8 },
  { section: 'Kakanin', prefix: 'KK', rate: 1800, size: 4 },
];

// Small deterministic random generator, so every seed run gives the same data.
const prng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const pad = (n, w = 2) => String(n).padStart(w, '0');

const fixedHolidaySet = (year) => {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../services/ph-holidays-fallback.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return new Set(data.fixed.map((h) => `${year}-${h.monthDay}`));
};

const addDays = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const sampleUsers = () => {
  const users = [];
  const plan = [['admin', 20], ['collector', 20], ['vendor', 40]];
  let n = 0;
  for (const [role, count] of plan) {
    for (let i = 1; i <= count; i += 1) {
      const first = FIRST[(n * 7) % FIRST.length];
      const last = LAST[(n * 11 + 3 + 13 * Math.floor(n / 30)) % LAST.length];
      users.push({
        fullName: `${first} ${last}`,
        email: `${role}${pad(i)}@palengkepay.test`,
        phone: `0917${pad(1000000 + n * 7919 % 9000000, 7).slice(-7)}`,
        role,
      });
      n += 1;
    }
  }
  return users;
};

export const seed = (db, { month = currentMonth(), password = DEMO_PASSWORD } = {}) => transaction(db, () => {
  const rand = prng(2026);

  // Users: one salt per account, as in real sign-ups.
  const insertUser = db.prepare('INSERT INTO users (full_name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?)');
  const ids = { admin: [], collector: [], vendor: [] };
  for (const u of sampleUsers()) {
    const info = insertUser.run(u.fullName, u.email, u.phone, u.role, hashPasswordSync(password));
    ids[u.role].push(Number(info.lastInsertRowid));
  }

  // Stalls: 8 per section.
  const insertStall = db.prepare('INSERT INTO stalls (code, section, size_sqm, monthly_rate, status) VALUES (?, ?, ?, ?, ?)');
  const stalls = [];
  for (const s of SECTION_PLAN) {
    for (let i = 1; i <= 8; i += 1) {
      const corner = i === 1 || i === 8;
      const rate = s.rate + (corner ? 400 : 0);
      const info = insertStall.run(`${s.prefix}-${pad(i)}`, s.section, s.size + (corner ? 1 : 0), rate, 'available');
      stalls.push({ id: Number(info.lastInsertRowid), rate, index: i });
    }
  }

  // Leases: stalls 1-6 of each section go to vendors (36), plus 4 more stalls marked "7" in four sections.
  const insertLease = db.prepare('INSERT INTO leases (stall_id, vendor_id, start_date, end_date, status) VALUES (?, ?, ?, ?, ?)');
  const occupy = db.prepare("UPDATE stalls SET status = 'occupied' WHERE id = ?");
  const rented = stalls.filter((s) => s.index <= 6).concat(stalls.filter((s) => s.index === 7).slice(0, 4));
  const leases = rented.map((stall, i) => {
    const startYear = 2023 + (i % 3);
    const start = `${startYear}-${pad((i % 12) + 1)}-01`;
    const info = insertLease.run(stall.id, ids.vendor[i], start, null, 'active');
    occupy.run(stall.id);
    return { id: Number(info.lastInsertRowid), rate: stall.rate };
  });

  // Ended leases (history): four vendors rented a different stall before 2023.
  for (let i = 0; i < 4; i += 1) {
    insertLease.run(rented[i * 5].id, ids.vendor[36 + i], '2021-06-01', '2022-12-31', 'ended');
  }
  // Two stalls under repair, the rest available.
  const maintenance = stalls.filter((s) => s.index === 8).slice(0, 2);
  for (const s of maintenance) db.prepare("UPDATE stalls SET status = 'maintenance' WHERE id = ?").run(s.id);

  // Bills for the last 3 months, then payments.
  const insertBill = db.prepare('INSERT INTO bills (lease_id, billing_month, amount, due_date) VALUES (?, ?, ?, ?)');
  const insertPayment = db.prepare('INSERT INTO payments (bill_id, collector_id, amount, method, receipt_no, paid_at) VALUES (?, ?, ?, ?, ?, ?)');
  let bills = 0;
  let payments = 0;
  const months = monthsBack(month, 3);
  months.forEach((m, monthIndex) => {
    const due = computeDueDate(m, fixedHolidaySet(Number(m.slice(0, 4))), config.dueDay);
    // Older months are mostly paid; the current month is about half paid.
    const paidShare = [0.9, 0.75, 0.5][monthIndex];
    leases.forEach((lease) => {
      const bill = insertBill.run(lease.id, m, lease.rate, due);
      bills += 1;
      const roll = rand();
      if (roll < paidShare) {
        const partial = roll > paidShare - 0.08 && monthIndex > 0;
        const amount = partial ? roundPeso(lease.rate / 2) : lease.rate;
        const paidOn = addDays(due, -Math.floor(rand() * 5));
        payments += 1;
        insertPayment.run(
          Number(bill.lastInsertRowid),
          ids.collector[Math.floor(rand() * ids.collector.length)],
          amount,
          rand() < 0.55 ? 'cash' : 'gcash',
          `OR-${paidOn.replaceAll('-', '')}-S${pad(payments, 5)}`,
          `${paidOn}T0${7 + Math.floor(rand() * 3)}:${pad(Math.floor(rand() * 60))}:00.000Z`,
        );
      }
    });
  });

  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return {
    admins: ids.admin.length,
    collectors: ids.collector.length,
    vendors: ids.vendor.length,
    stalls: count('stalls'),
    leases: count('leases'),
    bills,
    payments,
  };
});

export const seedIfEmpty = (db) => {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  return n === 0 ? seed(db) : null;
};

export const wipe = (db) => {
  for (const table of ['payments', 'bills', 'leases', 'sessions', 'stalls', 'users']) db.exec(`DELETE FROM ${table}`);
  db.exec("DELETE FROM sqlite_sequence");
};

// Run directly: npm run seed
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDatabase(config.dbFile);
  wipe(db);
  const result = seed(db);
  db.close();
  console.log('Sample data loaded:');
  console.table(result);
  console.log(`Log in with any sample account, for example admin01@palengkepay.test, collector01@palengkepay.test or vendor01@palengkepay.test. Password: ${DEMO_PASSWORD}`);
}
