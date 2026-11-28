import { api, session, peso, escapeHtml as h, showFieldErrors, formData } from './api.js';

const view = document.getElementById('view');
const nav = document.getElementById('nav');
const user = session.user();

if (!session.token() || !user) window.location.replace('/');

const SECTIONS = ['Isda', 'Karne', 'Gulay', 'Prutas', 'Dry Goods', 'Kakanin'];
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const thisMonth = () => today().slice(0, 7);
const statusLabel = { 'partial-overdue': 'partial, overdue' };
const status = (s) => `<span class="status ${h(s)}">${h(statusLabel[s] || s)}</span>`;
const stallTag = (code) => `<span class="board small">${h(code)}</span>`;
const METHOD_LABELS = { cash: 'Cash', gcash: 'GCash', xendit: 'Online (Xendit)' };
const method = (m) => METHOD_LABELS[m] ?? m;
const date = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

/* ---------- Pages per role ---------- */
const PAGES = {
  admin: [['overview', 'Overview'], ['stalls', 'Stalls'], ['leases', 'Leases'], ['billing', 'Billing'], ['collect', 'Collect rent'], ['users', 'Accounts'], ['holidays', 'Holidays']],
  collector: [['collect', 'Collect rent'], ['payments', 'My receipts'], ['holidays', 'Holidays']],
  vendor: [['statement', 'My stall'], ['holidays', 'Holidays']],
};
const pages = PAGES[user?.role] || [];

document.getElementById('who-name').textContent = user?.fullName ?? '';
document.getElementById('who-role').textContent = { admin: 'Market admin', collector: 'Collector', vendor: 'Vendor' }[user?.role] ?? '';
document.getElementById('logout').addEventListener('click', async () => {
  try { await api('POST', '/api/auth/logout'); } catch { /* already logged out */ }
  session.clear();
  window.location.replace('/');
});

nav.innerHTML = pages.map(([id, label]) => `<a href="#${id}" data-page="${id}">${label}</a>`).join('');

const render = (html) => { view.innerHTML = html; };
const errorBox = (err) => `<div class="alert error">${h(err.message)}</div>`;
const table = (head, rows, empty = 'Nothing to show yet.') => `
  <div class="table-wrap"><table><thead><tr>${head.map((c) => `<th${c.startsWith('#') ? ' class="num"' : ''}>${h(c.replace(/^#/, ''))}</th>`).join('')}</tr></thead>
  <tbody>${rows.length ? rows.join('') : `<tr><td colspan="${head.length}" class="empty">${empty}</td></tr>`}</tbody></table></div>`;

const flash = (text, kind = 'ok') => {
  const box = view.querySelector('[data-flash]');
  if (!box) return;
  box.className = `alert ${kind}`;
  box.textContent = text;
};

/* Overview (admin) */
const overview = async () => {
  const s = await api('GET', `/api/stats?month=${thisMonth()}`);
  const collectedShare = s.thisMonth.amount ? Math.round((s.thisMonth.paid / s.thisMonth.amount) * 100) : 0;
  render(`
    <div class="page-head"><div><h2>Overview</h2><p>${date(s.asOf)} · billing month ${h(s.month)}</p></div></div>
    <dl class="figures">
      <div><dt>Stalls occupied</dt><dd>${s.stalls.occupied} / ${s.stalls.total}</dd></div>
      <div><dt>Collected this month</dt><dd>${peso(s.thisMonth.paid)}</dd></div>
      <div><dt>Still to collect (all months)</dt><dd>${peso(s.outstanding.totalDue)}</dd></div>
      <div><dt>Overdue bills</dt><dd class="${s.overdueBills ? 'bad' : ''}">${s.overdueBills}</dd></div>
    </dl>
    <div class="split">
      <section class="panel"><h3>Occupancy by section</h3><div class="bars">
        ${s.bySection.map((r) => `<div class="bar"><span>${h(r.section)}</span>
          <div class="bar-track" role="img" aria-label="${r.occupied} of ${r.stalls} occupied"><div class="bar-fill" style="width:${(r.occupied / r.stalls) * 100}%"></div></div>
          <span class="num">${r.occupied}/${r.stalls}</span></div>`).join('')}
      </div></section>
      <section class="panel"><h3>This month</h3>
        <p>${collectedShare}% of ${peso(s.thisMonth.amount)} billed has been collected. Penalties owed across all months: ${peso(s.outstanding.penalty)}.</p>
        <p class="muted">Accounts: ${s.users.admin ?? 0} admins, ${s.users.collector ?? 0} collectors, ${s.users.vendor ?? 0} vendors.</p>
        <a class="button" href="#billing">Go to billing</a>
      </section>
    </div>`);
};

/* Stalls (admin) */
const stalls = async () => {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const { stalls: list } = await api('GET', `/api/stalls?${params}`);
  render(`
    <div class="page-head"><div><h2>Stalls</h2><p>${list.length} stalls shown</p></div></div>
    <div data-flash class="alert"></div>
    <div class="split">
      <section class="panel">
        <form class="toolbar" id="stall-filter">
          <label>Section <select name="section"><option value="">All</option>${SECTIONS.map((s) => `<option ${params.get('section') === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label>Status <select name="status"><option value="">All</option>${['available', 'occupied', 'maintenance'].map((s) => `<option ${params.get('status') === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label>Search <input name="q" value="${h(params.get('q') || '')}" placeholder="Code or vendor"></label>
          <button type="submit" class="ghost">Filter</button>
        </form>
        ${table(['Stall', 'Section', '#Size (m²)', '#Monthly rent', 'Status', 'Vendor', ''], list.map((s) => `<tr>
          <td>${stallTag(s.code)}</td><td>${h(s.section)}</td><td class="num">${s.size_sqm}</td><td class="num">${peso(s.monthly_rate)}</td>
          <td>${status(s.status)}</td><td>${h(s.vendor_name || '—')}</td>
          <td class="actions">${s.status === 'occupied' ? '' : `<button class="ghost" data-toggle="${s.id}" data-to="${s.status === 'maintenance' ? 'available' : 'maintenance'}">${s.status === 'maintenance' ? 'Reopen' : 'Repair'}</button>
            <button class="danger" data-delete="${s.id}" data-code="${h(s.code)}">Delete</button>`}</td></tr>`))}
      </section>
      <section class="panel"><h3>Add a stall</h3>
        <form id="stall-form" novalidate>
          <label>Stall code <input name="code" placeholder="KK-09" required></label>
          <label>Section <select name="section">${SECTIONS.map((s) => `<option>${s}</option>`).join('')}</select></label>
          <div class="form-row">
            <label>Size (m²) <input name="sizeSqm" type="number" step="0.5" min="1" required></label>
            <label>Monthly rent (₱) <input name="monthlyRate" type="number" step="50" min="1" required></label>
          </div>
          <button type="submit">Add stall</button>
        </form>
      </section>
    </div>`);

  view.querySelector('#stall-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = new URLSearchParams(Object.entries(formData(e.target)).filter(([, v]) => v));
    location.hash = `stalls?${q}`;
  });
  view.querySelector('#stall-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { stall } = await api('POST', '/api/stalls', formData(e.target));
      await stalls();
      flash(`Added stall ${stall.code}.`);
    } catch (err) { showFieldErrors(e.target, err); flash(err.message, 'error'); }
  });
  view.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('PUT', `/api/stalls/${b.dataset.toggle}`, { status: b.dataset.to }); await stalls(); flash('Stall status updated.'); } catch (err) { flash(err.message, 'error'); }
  }));
  view.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
    if (!window.confirm(`Delete stall ${b.dataset.code}? This cannot be undone.`)) return;
    try { await api('DELETE', `/api/stalls/${b.dataset.delete}`); await stalls(); flash(`Deleted stall ${b.dataset.code}.`); } catch (err) { flash(err.message, 'error'); }
  }));
};

/* Leases (admin) */
const leases = async () => {
  const [{ leases: list }, { stalls: free }, { users: vendors }] = await Promise.all([
    api('GET', '/api/leases'), api('GET', '/api/stalls?status=available'), api('GET', '/api/users?role=vendor'),
  ]);
  const leased = new Set(list.filter((l) => l.status === 'active').map((l) => l.vendor_id));
  const waiting = vendors.filter((v) => !leased.has(v.id));
  render(`
    <div class="page-head"><div><h2>Leases</h2><p>${list.filter((l) => l.status === 'active').length} active · ${free.length} stalls available</p></div></div>
    <div data-flash class="alert"></div>
    <div class="split">
      <section class="panel">${table(['Stall', 'Vendor', 'Started', 'Ended', 'Status', ''], list.map((l) => `<tr>
        <td>${stallTag(l.stall_code)}</td><td>${h(l.vendor_name)}</td><td>${date(l.start_date)}</td><td>${date(l.end_date)}</td><td>${status(l.status)}</td>
        <td class="actions">${l.status === 'active' ? `<button class="danger" data-end="${l.id}" data-label="${h(l.stall_code)} · ${h(l.vendor_name)}">End lease</button>` : ''}</td></tr>`))}</section>
      <section class="panel"><h3>New lease</h3>
        ${free.length && waiting.length ? `<form id="lease-form" novalidate>
          <label>Stall <select name="stallId">${free.map((s) => `<option value="${s.id}">${h(s.code)} · ${h(s.section)} · ${peso(s.monthly_rate)}</option>`).join('')}</select></label>
          <label>Vendor <select name="vendorId">${waiting.map((v) => `<option value="${v.id}">${h(v.full_name)}</option>`).join('')}</select></label>
          <label>Start date <input name="startDate" type="date" value="${today()}" required></label>
          <button type="submit">Start lease</button></form>`
    : `<p class="muted">${free.length ? 'Every vendor already has a stall. New vendors can sign up on the login page.' : 'No stall is available. Reopen a stall under repair or add one on the Stalls page.'}</p>`}
      </section>
    </div>`);
  view.querySelector('#lease-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/leases', formData(e.target)); await leases(); flash('Lease started. The stall is now occupied.'); } catch (err) { showFieldErrors(e.target, err); flash(err.message, 'error'); }
  });
  view.querySelectorAll('[data-end]').forEach((b) => b.addEventListener('click', async () => {
    if (!window.confirm(`End the lease for ${b.dataset.label}? The stall becomes available.`)) return;
    try { await api('PUT', `/api/leases/${b.dataset.end}/end`, { endDate: today() }); await leases(); flash('Lease ended.'); } catch (err) { flash(err.message, 'error'); }
  }));
};

/* Bill list shared by Billing (admin) and Collect rent (admin, collector) */
const billTable = (bills, canCollect) => table(
  ['Stall', 'Vendor', 'Month', 'Due', '#Rent', '#Paid', '#Penalty', '#To collect', 'Status', ''],
  bills.map((b) => `<tr><td>${stallTag(b.stallCode)}</td><td>${h(b.vendorName)}</td><td>${h(b.billingMonth)}</td><td>${date(b.dueDate)}</td>
    <td class="num">${peso(b.amount)}</td><td class="num">${peso(b.paid)}</td><td class="num">${peso(b.penalty)}</td><td class="num"><strong>${peso(b.totalDue)}</strong></td>
    <td>${status(b.status)}</td><td class="actions">${canCollect && b.status !== 'paid' ? `<button data-pay="${b.id}">Collect</button>` : ''}</td></tr>`),
  'No bills match. Try another month or status.',
);

const billFilters = (params, extra = '') => `
  <form class="toolbar" id="bill-filter">
    <label>Month <input name="month" type="month" value="${h(params.get('month') || '')}"></label>
    <label>Status <select name="status">${[['open', 'Not fully paid'], ['', 'All'], ['overdue', 'Overdue'], ['paid', 'Paid']].map(([v, l]) => `<option value="${v}" ${(params.get('status') ?? 'open') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Search <input name="q" value="${h(params.get('q') || '')}" placeholder="Stall code or vendor"></label>
    <button type="submit" class="ghost">Show</button>${extra}
  </form>`;

const wireBillFilter = (page) => view.querySelector('#bill-filter').addEventListener('submit', (e) => {
  e.preventDefault();
  location.hash = `${page}?${new URLSearchParams(formData(e.target))}`;
});

const billParams = () => {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  if (!params.has('status')) params.set('status', 'open');
  return params;
};

const collect = async () => {
  const params = billParams();
  const query = new URLSearchParams([...params].filter(([, v]) => v));
  const { bills, asOf } = await api('GET', `/api/bills?${query}`);
  const due = bills.reduce((sum, b) => sum + b.totalDue, 0);
  render(`
    <div class="page-head"><div><h2>Collect rent</h2><p>${bills.length} bills · ${peso(due)} to collect as of ${date(asOf)}</p></div></div>
    <div data-flash class="alert"></div>
    <section class="panel">${billFilters(params)}${billTable(bills, true)}</section>`);
  wireBillFilter('collect');
  view.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => openPayment(bills.find((x) => x.id === Number(b.dataset.pay)))));
};

const billing = async () => {
  const params = billParams();
  const query = new URLSearchParams([...params].filter(([, v]) => v));
  const { bills } = await api('GET', `/api/bills?${query}`);
  render(`
    <div class="page-head"><div><h2>Billing</h2><p>Bills are due on the 5th. Weekends and Philippine holidays push the due date to the next working day.</p></div></div>
    <div data-flash class="alert"></div>
    <div class="split">
      <section class="panel">${billFilters(params)}${billTable(bills, false)}</section>
      <section class="panel"><h3>Generate monthly bills</h3>
        <form id="generate-form" novalidate>
          <label>Billing month <input name="month" type="month" value="${thisMonth()}" required></label>
          <button type="submit">Generate bills</button>
        </form>
        <p class="muted" style="margin-top:1rem">Creates one bill per active lease. Running it twice for the same month adds nothing.</p>
      </section>
    </div>`);
  wireBillFilter('billing');
  view.querySelector('#generate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/api/bills/generate', formData(e.target));
      await billing();
      flash(`${r.created} bills created for ${r.month} (${r.skipped} already existed). Due date: ${date(r.dueDate)}. Holidays from ${r.holidaySource === 'api' ? 'the Nager.Date API' : 'the built-in list (API unreachable)'}.`);
    } catch (err) { showFieldErrors(e.target, err); flash(err.message, 'error'); }
  });
};

/* Collector receipts */
const payments = async () => {
  const { payments: list } = await api('GET', '/api/payments?mine=1&limit=200');
  const total = list.reduce((s, p) => s + p.amount, 0);
  render(`
    <div class="page-head"><div><h2>My receipts</h2><p>${list.length} receipts · ${peso(total)} collected</p></div></div>
    <section class="panel">${table(['OR number', 'Stall', 'Vendor', 'Month', 'Method', '#Amount', 'Paid on'], list.map((p) => `<tr>
      <td>${h(p.receipt_no)}</td><td>${stallTag(p.stall_code)}</td><td>${h(p.vendor_name)}</td><td>${h(p.billing_month)}</td><td>${method(p.method)}</td>
      <td class="num">${peso(p.amount)}</td><td>${date(p.paid_at)}</td></tr>`), 'No receipts yet. Open Collect rent to record a payment.')}</section>`);
};

/* Accounts (admin) */
const users = async () => {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const { users: list } = await api('GET', `/api/users?${new URLSearchParams([...params].filter(([, v]) => v))}`);
  render(`
    <div class="page-head"><div><h2>Accounts</h2><p>${list.length} accounts shown</p></div></div>
    <div data-flash class="alert"></div>
    <div class="split">
      <section class="panel">
        <form class="toolbar" id="user-filter">
          <label>Role <select name="role"><option value="">All</option>${['admin', 'collector', 'vendor'].map((r) => `<option ${params.get('role') === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
          <label>Search <input name="q" value="${h(params.get('q') || '')}" placeholder="Name or email"></label>
          <button class="ghost" type="submit">Show</button>
        </form>
        ${table(['Name', 'Email', 'Mobile', 'Role', 'Joined'], list.map((u) => `<tr><td>${h(u.fullName)}</td><td>${h(u.email)}</td><td>${h(u.phone || '—')}</td><td>${h(u.role)}</td><td>${date(u.createdAt)}</td></tr>`))}
      </section>
      <section class="panel"><h3>Create an account</h3>
        <form id="user-form" novalidate>
          <label>Full name <input name="fullName" required></label>
          <label>Email <input name="email" type="email" required></label>
          <label>Mobile number <input name="phone" inputmode="tel" placeholder="09171234567"></label>
          <label>Role <select name="role"><option value="collector">Collector</option><option value="admin">Admin</option><option value="vendor">Vendor</option></select></label>
          <label>Temporary password <input name="password" type="text" required><small>Share it with the person in private.</small></label>
          <button type="submit">Create account</button>
        </form>
      </section>
    </div>`);
  view.querySelector('#user-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `users?${new URLSearchParams(formData(e.target))}`;
  });
  view.querySelector('#user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('POST', '/api/users', formData(e.target)); await users(); flash(`Created ${r.user.role} account for ${r.user.fullName}.`); } catch (err) { showFieldErrors(e.target, err); flash(err.message, 'error'); }
  });
};

/* Vendor statement */
const ONLINE_STATUS = { pending: 'waiting for payment', paid: 'paid', expired: 'expired', review: 'checking with the office' };

// Coming back from Xendit: app.html?payment=success&ref=PP-12-ab34cd#statement
const paymentReturn = (() => {
  const q = new URLSearchParams(location.search);
  const result = q.get('payment');
  if (!result) return null;
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
  return { result, ref: q.get('ref') };
})();
let returnChecks = 0;

const statement = async () => {
  const [s, online] = await Promise.all([api('GET', '/api/vendors/me/statement'), api('GET', '/api/payments/online/status')]);
  const canPayOnline = online.enabled && s.lease;
  const mine = paymentReturn?.ref ? s.onlinePayments.find((o) => o.external_id === paymentReturn.ref) : null;
  render(`
    <div class="page-head"><div><h2>My stall</h2><p>As of ${date(s.asOf)}</p></div></div>
    <div data-flash class="alert"></div>
    ${s.lease ? `<dl class="figures">
      <div><dt>Stall</dt><dd>${stallTag(s.lease.stall_code)}</dd></div>
      <div><dt>Section</dt><dd>${h(s.lease.section)}</dd></div>
      <div><dt>Monthly rent</dt><dd>${peso(s.lease.monthly_rate)}</dd></div>
      <div><dt>You owe now</dt><dd class="${s.totals.totalDue > 0 ? 'bad' : ''}">${peso(s.totals.totalDue)}</dd></div>
    </dl>` : '<div class="alert ok">Your account is ready. The market office will assign you a stall; your bills will show here after that.</div>'}
    <section class="panel"><h3>Bills</h3>
      <p class="muted">Pay a collector at your stall or at the market office${canPayOnline ? ', or pay online with GCash, Maya, QR Ph or a card through Xendit' : ''}. Late rent adds 2% of the unpaid amount for every 30 days late.</p>
      ${canPayOnline ? '<p class="test-mode"><strong>Test mode.</strong> Online payment uses Xendit\'s test environment: no real money moves. Never enter a real card number.</p>' : ''}
      ${table(['Month', 'Due', '#Rent', '#Paid', '#Penalty', '#Still due', 'Status', ''], s.bills.map((b) => `<tr><td>${h(b.billingMonth)}</td><td>${date(b.dueDate)}</td>
        <td class="num">${peso(b.amount)}</td><td class="num">${peso(b.paid)}</td><td class="num">${peso(b.penalty)}</td><td class="num"><strong>${peso(b.totalDue)}</strong></td><td>${status(b.status)}</td>
        <td class="actions">${canPayOnline && b.status !== 'paid' ? `<button data-pay-online="${b.id}">Pay ${peso(b.totalDue)} online</button>` : ''}</td></tr>`), 'No bills yet.')}
      ${canPayOnline ? `<div class="pay-online-list">${s.bills.filter((b) => b.status !== 'paid').map((b) => `<button data-pay-online="${b.id}">Pay ${h(b.billingMonth)} rent online · ${peso(b.totalDue)}</button>`).join('')}</div>` : ''}
    </section>
    ${s.onlinePayments.length ? `<section class="panel"><h3>Online payments</h3>
      ${table(['Started', 'Month', '#Amount', 'Status', 'Paid with', 'OR number'], s.onlinePayments.map((o) => `<tr><td>${date(o.created_at)}</td><td>${h(o.billing_month)}</td>
        <td class="num">${peso(o.amount)}</td><td><span class="status ${o.status === 'paid' ? 'paid' : o.status === 'pending' ? 'unpaid' : 'ended'}">${h(ONLINE_STATUS[o.status] ?? o.status)}</span></td>
        <td>${h(o.channel || '—')}</td><td>${h(o.receipt_no || '—')}</td></tr>`))}</section>` : ''}
    <section class="panel"><h3>Receipts</h3>
      ${table(['OR number', 'Month', 'Method', '#Amount', 'Paid on', 'Received by'], s.payments.map((p) => `<tr><td>${h(p.receipt_no)}</td><td>${h(p.billing_month)}</td>
        <td>${method(p.method)}</td><td class="num">${peso(p.amount)}</td><td>${date(p.paid_at)}</td><td>${h(p.collector_name || 'Xendit (online)')}</td></tr>`), 'No payments yet.')}
    </section>`);

  if (paymentReturn) {
    if (paymentReturn.result === 'failed') flash('The online payment was cancelled or did not go through. Nothing was charged. You can try again.', 'error');
    else if (mine?.status === 'paid') flash(`Payment received. Official receipt ${mine.receipt_no} is listed below.`);
    else if (mine?.status === 'review') flash('Xendit received your payment, but the amount did not match your bill. The market office will check it.', 'error');
    else if (returnChecks < 6) {
      // Xendit tells our server a few seconds after the vendor is sent back, so check again shortly.
      flash('Xendit is confirming your payment. Your receipt will appear here in a few seconds.');
      returnChecks += 1;
      setTimeout(() => { if (location.hash === '#statement' || location.hash === '') statement().catch(() => {}); }, 3000);
    } else flash('Xendit has not confirmed the payment yet. Refresh this page in a minute; if you paid, your receipt will appear.', 'error');
  }

  view.querySelectorAll('[data-pay-online]').forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    const label = button.textContent;
    button.textContent = 'Opening Xendit…';
    try {
      const r = await api('POST', `/api/bills/${button.dataset.payOnline}/pay-online`);
      window.location.assign(r.checkoutUrl);
    } catch (err) {
      flash(err.message, 'error');
      button.disabled = false;
      button.textContent = label;
    }
  }));
};

/* Holidays (external API) */
const holidays = async () => {
  const year = new Date().getFullYear();
  const data = await api('GET', `/api/holidays/${year}`);
  render(`
    <div class="page-head"><div><h2>Philippine holidays ${year}</h2>
      <p>${data.source === 'api' ? 'Live from the Nager.Date public holiday API.' : 'The holiday API could not be reached, so this is the built-in list of fixed-date holidays.'} Due dates skip these days.</p></div></div>
    <section class="panel">${table(['Date', 'Holiday'], data.holidays.map((x) => `<tr><td>${date(x.date)}</td><td>${h(x.name)}</td></tr>`))}</section>`);
};

const ROUTES = { overview, stalls, leases, billing, collect, users, payments, statement, holidays };

/* ---------- Payment and receipt dialogs ---------- */
const payDialog = document.getElementById('pay-dialog');
const payForm = document.getElementById('pay-form');
const payMessage = document.getElementById('pay-message');
const receiptDialog = document.getElementById('receipt-dialog');

document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
document.getElementById('print-receipt').addEventListener('click', () => window.print());

const openPayment = (bill) => {
  payForm.reset();
  payMessage.textContent = '';
  showFieldErrors(payForm, {});
  payForm.elements.billId.value = bill.id;
  payForm.elements.amount.value = bill.totalDue.toFixed(2);
  payForm.elements.amount.max = bill.totalDue;
  document.getElementById('pay-summary').innerHTML = `${stallTag(bill.stallCode)} ${h(bill.vendorName)}, ${h(bill.billingMonth)} rent. Amount due ${peso(bill.totalDue)}${bill.penalty ? ` including ${peso(bill.penalty)} penalty` : ''}.`;
  payDialog.showModal();
};

payForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = payForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const { receipt } = await api('POST', '/api/payments', formData(payForm));
    payDialog.close();
    showReceipt(receipt);
    route();
  } catch (err) {
    showFieldErrors(payForm, err);
    payMessage.textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

const showReceipt = (r) => {
  document.getElementById('receipt').innerHTML = `
    <h3 id="receipt-title">Official receipt</h3>
    <div class="or-no">${h(r.receiptNo)}</div>
    <dl>
      <dt>Received from</dt><dd>${h(r.bill.vendorName)}</dd>
      <dt>Stall</dt><dd>${h(r.bill.stallCode)} · ${h(r.bill.section)}</dd>
      <dt>For</dt><dd>${h(r.bill.billingMonth)} stall rent</dd>
      <dt>Paid through</dt><dd>${method(r.method)}</dd>
      <dt>Date</dt><dd>${new Date(r.paidAt).toLocaleString('en-PH')}</dd>
      <dt>Collector</dt><dd>${h(user.fullName)}</dd>
      <dt class="total">Amount</dt><dd class="total">${peso(r.amount)}</dd>
      <dt>Balance left</dt><dd>${peso(r.bill.totalDue)}</dd>
    </dl>`;
  receiptDialog.showModal();
};

/* ---------- Hash router ---------- */
async function route() {
  const page = (location.hash.slice(1).split('?')[0]) || pages[0]?.[0];
  if (!pages.some(([id]) => id === page)) { location.hash = pages[0][0]; return; }
  nav.querySelectorAll('a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.page === page));
  nav.querySelector(`[data-page="${page}"]`)?.setAttribute('aria-current', 'page');
  try {
    await ROUTES[page]();
  } catch (err) {
    render(errorBox(err));
  }
}

window.addEventListener('hashchange', route);
if (user) route();
