import { HttpError } from '../lib/router.js';
import { findSession } from '../services/authService.js';

// Reads "Authorization: Bearer <token>" and attaches the signed-in user to req.user.
export const requireAuth = (db) => (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Please log in first');
  const user = findSession(db, token);
  if (!user) throw new HttpError(401, 'Your session has expired. Please log in again');
  req.user = user;
  req.token = token;
  next();
};

// Role check: requireRole('admin', 'collector')
export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    throw new HttpError(403, `This action is for ${roles.join(' or ')} accounts only`);
  }
  next();
};
