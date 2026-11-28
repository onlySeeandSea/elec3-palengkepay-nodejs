// Browser-side API helper (an ES module: other scripts import from it).
const TOKEN_KEY = 'palengkepay.token';
const USER_KEY = 'palengkepay.user';

const store = {
  get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, value); } catch { /* storage blocked */ } },
  remove(key) { try { sessionStorage.removeItem(key); } catch { /* storage blocked */ } },
};

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const session = {
  token: () => store.get(TOKEN_KEY),
  user: () => {
    try { return JSON.parse(store.get(USER_KEY)); } catch { return null; }
  },
  save({ token, user }) {
    if (token) store.set(TOKEN_KEY, token);
    store.set(USER_KEY, JSON.stringify(user));
  },
  clear() {
    store.remove(TOKEN_KEY);
    store.remove(USER_KEY);
  },
};

// fetch() returns a Promise; we await it and turn error responses into ApiError.
export const api = async (method, path, body) => {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = session.token();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that npm start is running.');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) {
      session.clear();
      window.location.replace('/?expired=1');
    }
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.details);
  }
  return data;
};

export const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

// Shows server validation messages under the matching inputs.
export const showFieldErrors = (form, err) => {
  form.querySelectorAll('.field-error').forEach((el) => el.remove());
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  for (const [name, message] of Object.entries(err.details || {})) {
    const input = form.elements[name];
    if (!input) continue;
    input.setAttribute('aria-invalid', 'true');
    const note = document.createElement('span');
    note.className = 'field-error';
    note.textContent = message;
    input.insertAdjacentElement('afterend', note);
  }
};

export const formData = (form) => Object.fromEntries(new FormData(form).entries());
