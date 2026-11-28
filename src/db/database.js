import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'collector', 'vendor')),
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stalls (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT NOT NULL UNIQUE,
  section      TEXT NOT NULL CHECK (section IN ('Isda', 'Karne', 'Gulay', 'Prutas', 'Dry Goods', 'Kakanin')),
  size_sqm     REAL NOT NULL CHECK (size_sqm > 0),
  monthly_rate REAL NOT NULL CHECK (monthly_rate > 0),
  status       TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'maintenance'))
);

CREATE TABLE IF NOT EXISTS leases (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  stall_id   INTEGER NOT NULL REFERENCES stalls(id),
  vendor_id  INTEGER NOT NULL REFERENCES users(id),
  start_date TEXT NOT NULL,
  end_date   TEXT,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_lease_per_stall ON leases(stall_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS one_active_lease_per_vendor ON leases(vendor_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS bills (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id      INTEGER NOT NULL REFERENCES leases(id),
  billing_month TEXT NOT NULL,
  amount        REAL NOT NULL CHECK (amount > 0),
  due_date      TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (lease_id, billing_month)
);

CREATE TABLE IF NOT EXISTS payments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id      INTEGER NOT NULL REFERENCES bills(id),
  collector_id INTEGER REFERENCES users(id),           -- NULL for online payments
  amount       REAL NOT NULL CHECK (amount > 0),
  method       TEXT NOT NULL CHECK (method IN ('cash', 'gcash', 'xendit')),
  receipt_no   TEXT NOT NULL UNIQUE,
  reference    TEXT,                                   -- Xendit invoice ID for online payments
  paid_at      TEXT NOT NULL
);

-- One row per Xendit checkout a vendor starts (test mode only).
CREATE TABLE IF NOT EXISTS online_payments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id      INTEGER NOT NULL REFERENCES bills(id),
  vendor_id    INTEGER NOT NULL REFERENCES users(id),
  external_id  TEXT NOT NULL UNIQUE,
  invoice_id   TEXT UNIQUE,
  amount       REAL NOT NULL CHECK (amount > 0),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'review')),
  checkout_url TEXT,
  channel      TEXT,
  payment_id   INTEGER REFERENCES payments(id),
  note         TEXT,
  expires_at   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// Databases created before online payments existed have the old payments table
// (collector required, no 'xendit' method). Rebuild it once, keeping every row.
const upgradePaymentsTable = (db) => {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments'").get();
  if (!row || row.sql.includes("'xendit'")) return;
  db.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN;
    ALTER TABLE payments RENAME TO payments_old;
    CREATE TABLE payments (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id      INTEGER NOT NULL REFERENCES bills(id),
      collector_id INTEGER REFERENCES users(id),
      amount       REAL NOT NULL CHECK (amount > 0),
      method       TEXT NOT NULL CHECK (method IN ('cash', 'gcash', 'xendit')),
      receipt_no   TEXT NOT NULL UNIQUE,
      reference    TEXT,
      paid_at      TEXT NOT NULL
    );
    INSERT INTO payments (id, bill_id, collector_id, amount, method, receipt_no, paid_at)
      SELECT id, bill_id, collector_id, amount, method, receipt_no, paid_at FROM payments_old;
    DROP TABLE payments_old;
    COMMIT;
    PRAGMA foreign_keys = ON;`);
};

export const openDatabase = (file) => {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  upgradePaymentsTable(db);
  db.exec(SCHEMA);
  return db;
};

// Runs fn inside a transaction; rolls back if it throws.
export const transaction = (db, fn) => {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
};
