import { HttpError } from '../lib/router.js';
import { sendJson, sendNoContent } from '../lib/http.js';
import { validate, rules, normalizePhone, ROLES } from '../services/validation.js';
import { createSession, deleteSession, verifyPassword, publicUser } from '../services/authService.js';
import { createUser, findUserByEmail, listUsers } from '../services/marketService.js';

export const authController = ({ db, audit }) => ({
  // Public sign-up creates vendor accounts only.
  register: async (req, res) => {
    const body = validate(req.body, {
      fullName: [rules.required('Full name'), rules.text('Full name', 3, 80)],
      email: [rules.required('Email'), rules.email],
      phone: [rules.phone],
      password: [rules.required('Password'), rules.password],
    });
    const user = await createUser(db, { ...body, phone: normalizePhone(body.phone), role: 'vendor' });
    audit.emit('user:created', { id: user.id, role: user.role, by: 'self' });
    const session = createSession(db, user.id);
    sendJson(res, 201, { user: publicUser(user), ...session });
  },

  login: async (req, res) => {
    validate(req.body, { email: [rules.required('Email')], password: [rules.required('Password')] });
    const user = findUserByEmail(db, req.body.email);
    const ok = user && await verifyPassword(req.body.password, user.password_hash);
    if (!ok) throw new HttpError(401, 'Incorrect email or password');
    const session = createSession(db, user.id);
    sendJson(res, 200, { user: publicUser(user), ...session });
  },

  logout: (req, res) => {
    deleteSession(db, req.token);
    sendNoContent(res);
  },

  me: (req, res) => sendJson(res, 200, { user: publicUser(req.user) }),

  // Admins create collector and admin accounts (and vendors on behalf of applicants).
  createUser: async (req, res) => {
    const body = validate(req.body, {
      fullName: [rules.required('Full name'), rules.text('Full name', 3, 80)],
      email: [rules.required('Email'), rules.email],
      phone: [rules.phone],
      role: [rules.required('Role'), rules.oneOf('Role', ROLES)],
      password: [rules.required('Password'), rules.password],
    });
    const user = await createUser(db, { ...body, phone: normalizePhone(body.phone) });
    audit.emit('user:created', { id: user.id, role: user.role, by: req.user.id });
    sendJson(res, 201, { user: publicUser(user) });
  },

  listUsers: (req, res) => {
    if (req.query.role) validate(req.query, { role: [rules.oneOf('Role', ROLES)] });
    sendJson(res, 200, { users: listUsers(db, req.query).map(publicUser) });
  },
});
