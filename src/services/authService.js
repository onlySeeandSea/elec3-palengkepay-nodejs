import crypto from 'node:crypto';
import { config } from '../config.js';

const KEY_LENGTH = 32;

// crypto.scrypt uses a callback. We wrap it in a Promise so callers can use async/await.
const scrypt = (password, salt) => new Promise((resolve, reject) => {
  crypto.scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
    if (err) reject(err);
    else resolve(derivedKey);
  });
});

export const hashPassword = async (password) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(password, salt);
  return `${salt}:${key.toString('hex')}`;
};

// Faster synchronous version used only by the seed script (80+ accounts).
export const hashPasswordSync = (password, salt = crypto.randomBytes(16).toString('hex')) => {
  const key = crypto.scryptSync(password, salt, KEY_LENGTH);
  return `${salt}:${key.toString('hex')}`;
};

export const verifyPassword = async (password, stored) => {
  const [salt, hex] = String(stored).split(':');
  if (!salt || !hex) return false;
  const key = await scrypt(password, salt);
  const expected = Buffer.from(hex, 'hex');
  return expected.length === key.length && crypto.timingSafeEqual(expected, key);
};

export const createSession = (db, userId) => {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + config.sessionHours * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  return { token, expiresAt: expires };
};

export const findSession = (db, token) => db.prepare(`
  SELECT u.id, u.full_name, u.email, u.phone, u.role
  FROM sessions s JOIN users u ON u.id = s.user_id
  WHERE s.token = ? AND s.expires_at > ?
`).get(token, new Date().toISOString()) ?? null;

export const deleteSession = (db, token) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
};

export const publicUser = (row) => ({
  id: row.id,
  fullName: row.full_name,
  email: row.email,
  phone: row.phone,
  role: row.role,
  createdAt: row.created_at,
});
