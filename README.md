# PalengkePay

Stall rental and rent collection for a Philippine public market. **Sample project for ELEC 3 (Node.js)**, built as a model of what a finished group project should include.

> Case study (made up): the *Pamilihang Bayan ng San Isidro* rents 48 stalls in six sections (Isda, Karne, Gulay, Prutas, Dry Goods, Kakanin). Rent is due on the 5th of each month. Collectors walk the aisles and issue official receipts; late rent adds a penalty. Today this is tracked in a logbook, so vendors never know their balance and the office cannot see who is overdue.

**Live demo:** https://palengkepay.onrender.com (Render free plan; the first visit after it sleeps takes about a minute) · **Architecture:** https://palengkepay.onrender.com/architecture

All names, emails and numbers in this project are invented.

---

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Getting started](#getting-started)
4. [npm scripts](#npm-scripts)
5. [Sample data and test accounts](#sample-data-and-test-accounts)
6. [Live demo checklist](#live-demo-checklist-presentation-day)
7. [Business rules](#business-rules)
8. [REST API](#rest-api)
9. [External API](#external-api)
10. [Testing](#testing)
11. [Project structure](#project-structure)
12. [Where each ELEC 3 topic is used](#where-each-elec-3-topic-is-used)
13. [AI slop: before and after](#ai-slop-before-and-after)
14. [Deployment](#deployment-free-tier)
15. [Online payments with Xendit (test mode)](#online-payments-with-xendit-test-mode)
16. [Security notes](#security-notes)
17. [Contributors](#contributors)

---

## Features

| Role | Can do |
|---|---|
| **Admin** (market office) | See occupancy and collections, add/edit/delete stalls, start and end leases, generate monthly bills, create admin/collector/vendor accounts, collect rent |
| **Collector** | Find open bills by stall or vendor, record cash or GCash payments, print the official receipt, see own receipts |
| **Vendor** | Sign up, see their stall, every bill with penalty, what they owe now, and their receipts; **pay a bill online through Xendit (test mode)** |
| Everyone | See this year's Philippine holidays (from the external API) |

Pages: `/` (log in / sign up), `/app.html` (dashboard per role), `/architecture` (system architecture, also `docs/architecture.html`), `/compare.html` (UI before and after).

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Runtime | Node.js **22.13 or newer** | Has built-in SQLite, test runner, `--watch` and `.env` loading |
| Web server | `node:http` + our own Express-style router (`src/lib/router.js`) | Shows how middleware and routing work under Express |
| Database | `node:sqlite` (`DatabaseSync`) | No database server to install |
| Passwords | `crypto.scrypt` with a random salt per user | Built in, slow on purpose |
| Tests | `node:test` + `node:assert` | Node.js built-in testing, no Jest needed |
| Front end | Plain HTML, CSS, JavaScript modules | No build step |
| External API | [Nager.Date](https://date.nager.at) public holidays | Free, no API key, found on free-apis.github.io |
| Payments | [Xendit](https://www.xendit.co) Invoices API, **test mode only** | Philippine e-wallets (GCash, Maya), QR Ph and cards; test mode needs no business verification |

**There are no npm dependencies.** `npm install` still runs (it creates `package-lock.json`), so you can add Express or other packages later the usual way: `npm install express`.

## Getting started

```bash
# 1. Check Node (must be 22.13 or newer)
node --version

# 2. Get the code
git clone https://github.com/<your-group>/palengkepay.git
cd palengkepay

# 3. Optional: settings
copy .env.example .env        # Windows
# cp .env.example .env        # macOS / Linux

# 4. Run (npm start runs npm install first)
npm start
```

Open http://localhost:3000. On first start the app creates `data/palengkepay.db` and loads the sample data automatically.

## npm scripts

| Command | What it does |
|---|---|
| `npm start` | Runs `npm install` (the `prestart` script), then starts the server |
| `npm run dev` | Starts with `node --watch`: the server restarts when you save a file |
| `npm test` | Runs every `test/*.test.js` with the Node.js built-in test runner |
| `npm run seed` | **Wipes** the database and loads fresh sample data |

## Sample data and test accounts

`npm run seed` (or the first `npm start`) creates:

| Table | Rows | Notes |
|---|---|---|
| users: **admin** | **20** | `admin01@palengkepay.test` … `admin20@palengkepay.test` |
| users: **collector** | **20** | `collector01@palengkepay.test` … `collector20@palengkepay.test` |
| users: **vendor** | **40** | `vendor01@palengkepay.test` … `vendor40@palengkepay.test` |
| stalls | 48 | 8 per section; 40 occupied, 6 available, 2 under repair |
| leases | 44 | 40 active + 4 ended (history) |
| bills | 120 | the last 3 months × 40 active leases |
| payments | about 85 | mix of full and half payments, cash and GCash |

**Every sample account uses the password `Palengke@2026`.** The data is the same every time you seed, so these always work:

| Role | Email | Name | Notes |
|---|---|---|---|
| Admin | admin01@palengkepay.test | Maria Bautista | |
| Admin | admin02@palengkepay.test | Analyn Salazar | |
| Collector | collector01@palengkepay.test | Bong Manalo | |
| Collector | collector02@palengkepay.test | Imelda Bernardo | |
| Vendor | vendor01@palengkepay.test | Jun Villanueva | Stall IS-01, has an overdue bill |
| Vendor | vendor02@palengkepay.test | Gemma Tolentino | Stall IS-02 |

The login page has **Admin / Collector / Vendor** buttons that fill these in.

Passwords are stored only as scrypt hashes. The test `stores passwords as salted hashes, never plain text` checks this.

## Live demo checklist (presentation day)

Do these live, in this order:

1. `npm test`: all tests pass.
2. `npm start` (or open the deployed URL).
3. **Old users:** log in as `admin01`, `collector01` and `vendor01` and show that each sees a different menu.
4. **New user:** on the login page choose **New vendor account**, register a vendor the panel names (for example *Lourdes Bagsik*), and show the empty "My stall" page.
5. **Wrong input:** try a short password and a duplicate email; show the field messages.
6. As **admin**: start a lease for the new vendor on an available stall; generate bills for next month and read out the due date (it skips weekends and holidays).
7. As **collector**: collect from the new vendor, show the OR number, then try to overpay and show the 422 message.
8. Log in as the new vendor again: the bill now shows as paid.
9. Open `/architecture` and walk through one request.

## Business rules

- **Due date:** the 5th of the billing month. If that day is a Saturday, Sunday or a Philippine holiday, it moves to the next working day. Example: December 2026 → Dec 5 is a Saturday → due **Mon, Dec 7**.
- **Penalty:** 2% of the unpaid rent for every started 30 days after the due date, up to 12 periods (24%).
- **Payments:** must be more than ₱0 and at most rent + penalty still due. Partial payments are allowed.
- **Leases:** a stall has at most one active lease and a vendor rents at most one stall. A stall becomes "occupied" only through a lease.
- **Dates use Philippine time** (Asia/Manila) even when the server runs in UTC.

## REST API

All responses are JSON. Errors always look like `{ "error": "message", "details": { "field": "message" } }`. Send the token from login as `Authorization: Bearer <token>`.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/health` | anyone | `{ "status": "ok" }` |
| POST | `/api/auth/register` | anyone | `{ fullName, email, phone?, password }`, creates a vendor |
| POST | `/api/auth/login` | anyone | `{ email, password }` → `{ token, user, expiresAt }` |
| POST | `/api/auth/logout` | signed in | 204 |
| GET | `/api/me` | signed in | current user |
| GET | `/api/users?role=&q=` | admin | list accounts |
| POST | `/api/users` | admin | `{ fullName, email, phone?, role, password }` |
| GET | `/api/stalls?section=&status=&q=` | signed in | |
| GET | `/api/stalls/:id` | signed in | |
| POST | `/api/stalls` | admin | `{ code, section, sizeSqm, monthlyRate }` |
| PUT | `/api/stalls/:id` | admin | any of the above + `status` |
| DELETE | `/api/stalls/:id` | admin | 409 if the stall has lease history |
| GET | `/api/leases?status=` | admin | |
| POST | `/api/leases` | admin | `{ stallId, vendorId, startDate }` |
| PUT | `/api/leases/:id/end` | admin | `{ endDate? }` |
| POST | `/api/bills/generate` | admin | `{ month: "2026-12" }`, safe to run twice |
| GET | `/api/bills?month=&status=open\|paid\|overdue&q=` | admin, collector | |
| GET | `/api/bills/:id` | signed in | vendors only their own |
| POST | `/api/payments` | admin, collector | `{ billId, amount, method: cash\|gcash }` → receipt |
| GET | `/api/payments?mine=1&limit=` | admin, collector | |
| GET | `/api/vendors/me/statement` | vendor | |
| GET | `/api/vendors/:id/statement` | admin, collector | |
| GET | `/api/stats?month=` | admin | dashboard numbers |
| GET | `/api/holidays/:year` | anyone | from the external API |
| GET | `/api/payments/online/status` | signed in | `{ enabled, mode: "test"\|"off" }` |
| POST | `/api/bills/:id/pay-online` | vendor (own bill) | no body; amount comes from the database → `{ checkoutUrl, externalId, amount }` |
| POST | `/api/webhooks/xendit` | Xendit only (`x-callback-token`) | invoice callback; confirms with Xendit, then records the payment once |
| GET | `/api/payments/online?status=` | admin | every online checkout, including ones flagged `review` |

Quick try with curl (Windows PowerShell: use `curl.exe`):

```bash
curl -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"collector01@palengkepay.test\",\"password\":\"Palengke@2026\"}"
curl http://localhost:3000/api/bills?status=overdue -H "Authorization: Bearer PASTE_TOKEN_HERE"
```

## External API

**Nager.Date** (`https://date.nager.at/api/v3/PublicHolidays/{year}/PH`), free, no key.

- Used when generating bills, so due dates skip holidays, and on the Holidays page.
- `src/services/holidayService.js` calls it with a `.then().catch().finally()` Promise chain and a 5-second timeout, and caches each year for 12 hours.
- **If the API is down or you are offline**, it falls back to `src/services/ph-holidays-fallback.json` (fixed-date holidays only) and the response says `"source": "fallback"`. The app keeps working.
- In tests, `fetch` is replaced with a mock, so tests never need the internet.

**Xendit** (payments, test mode): see [Online payments with Xendit](#online-payments-with-xendit-test-mode).

## Testing

```bash
npm test
```

82 tests in 7 files (see `docs/test-results.txt` for a full run):

| File | Covers |
|---|---|
| `test/billing.test.js` | penalty periods, bill status, totals, overpayment rules, receipt numbers |
| `test/dueDates.test.js` | weekend and holiday shifting, Manila time |
| `test/validation.test.js` | every validation rule, PH mobile numbers |
| `test/holidayService.test.js` | external API with `mock.fn`, caching, fallback on network and HTTP errors |
| `test/router.test.js` | routing, params, JSON body, 400/403/404/405/500, async errors |
| `test/xenditService.test.js` | Xendit client with `mock.fn`: request format and Basic auth, error handling, live keys refused, callback-token check |
| `test/api.test.js` | the whole app on a random port: sample data counts, login per role, new-user sign-up, roles, stalls, leases, billing, payments, statements, and online payment with a fake Xendit (checkout, wrong token, unconfirmed webhook, paid once, amount mismatch, expiry) |

## Project structure

```
palengkepay/
├─ src/
│  ├─ server.js            starts node:http, seeds an empty database
│  ├─ app.js               builds the middleware chain and routes
│  ├─ config.js            settings from .env (process.loadEnvFile)
│  ├─ lib/                 router.js (Router, HttpError), http.js (sendJson)
│  ├─ middleware/          logger, securityHeaders, staticFiles, bodyParser, auth, errorHandler
│  ├─ routes/index.js      every endpoint and its middleware
│  ├─ controllers/         authController.js, marketController.js, paymentController.js (Xendit checkout + webhook)
│  ├─ services/            billing, dueDates, validation, authService, marketService,
│  │                       holidayService (external API), xenditService (payments, test mode),
│  │                       auditLog (EventEmitter)
│  └─ db/                  database.js (schema), seed.js (sample data)
├─ public/                 index.html, app.html, architecture.html, compare.html, css/, js/, img/
├─ test/                   *.test.js (node:test)
├─ ai-slop/                the "before" versions, never deployed
├─ docs/                   architecture.html (same page as /architecture), test-results.txt
├─ data/                   SQLite file and audit log (git-ignored)
├─ .env.example
├─ render.yaml
└─ package.json
```

## Where each ELEC 3 topic is used

| Topic | Where |
|---|---|
| Methods | `router.get/post/put/delete`; class methods in `Router`; HTTP GET/POST/PUT/DELETE |
| Callbacks | `crypto.scrypt` (authService), `fs.stat` (staticFiles), `fs.appendFile` (auditLog), `server.listen` |
| Sync vs async | `hashPasswordSync` for seeding vs `hashPassword` for requests; `DatabaseSync` vs `fetch` |
| Promises | `.then/.catch/.finally` in holidayService; callbacks wrapped with `new Promise` |
| async/await | controllers, `public/js/api.js`, tests |
| Error handling | `HttpError`, try/catch in `transaction()`, 4-argument `errorHandler`, rejected Promises sent to `next(err)` |
| Modules | ES modules everywhere (`"type": "module"`), browser `<script type="module">` |
| npm | `package.json` scripts including `prestart`, `engines` |
| Middleware | `src/middleware/*`, order set in `src/app.js` |
| Built-in testing | `node --test`, `mock.fn`, `mock.method` |
| Events | `EventEmitter` audit log, `res.on('finish')` |

`/architecture` (also `docs/architecture.html`) shows the layers, the deployment steps and two request flows.

## AI slop: before and after

`ai-slop/` keeps the unreviewed first drafts so you can see what changed:

- `slop-dashboard.html`: purple gradient, emoji, invented metrics.
- `slop-payments.js`: SQL injection, plain-text passwords, no login check.
- `NOTES.md`: every problem and its fix.

Screens side by side: `/compare.html`. **Never deploy the files in `ai-slop/`.** They are not in `public/`, so the server cannot serve them.


A second pair on `/compare.html` shows the login screen: the first version split the left panel with a large empty gap and had no headline; the fix groups brand, a one-line purpose and the detail together, and puts the form on the first screen of a phone.
## Deployment (free tier)

**Render** (recommended, free web service):

1. Push to GitHub (check that `.env` and `data/*.db` are not committed).
2. On render.com: **New → Blueprint**, pick the repo. `render.yaml` sets the build and start commands and the health check.
3. Open the `.onrender.com` URL (this project runs at https://palengkepay.onrender.com). The first request after a sleep takes about a minute on the free plan.
4. A public repository URL does not auto-deploy. After you push, open the service on Render and choose **Manual Deploy → Deploy latest commit**, or connect your GitHub account to Render to deploy on every push.

Railway works the same way (start command `npm start`). Vercel is made for static sites and serverless functions, so it does not suit a long-running Node server with a SQLite file.

The free plans have no permanent disk, so the database resets to the sample data when the service restarts. That is fine for a class demo; a real market would use a hosted database.

## Online payments with Xendit (test mode)

Vendors can pay a bill online. It runs in **Xendit test mode only**: no real money moves, and the app refuses live keys (`xnd_production_...`).

**How it works**

1. The vendor presses **Pay ₱… online** on *My stall*. The browser calls `POST /api/bills/:id/pay-online`.
2. The server reads the amount still due **from the database** (never from the browser), creates a Xendit invoice (`POST https://api.xendit.co/v2/invoices`) and sends back its checkout link. Pressing the button again reuses the open checkout.
3. The vendor pays on Xendit's hosted page (test GCash, Maya, QR Ph or a test card). Card and e-wallet details never touch our server.
4. Xendit calls `POST /api/webhooks/xendit`. The server checks the `x-callback-token` header against `XENDIT_WEBHOOK_TOKEN` (constant-time compare), then **reads the invoice back from Xendit** before trusting it.
5. If Xendit confirms `PAID` for the right amount, the payment is recorded with method `xendit` and the Xendit invoice ID, and an official receipt number is issued. A repeated webhook changes nothing. If the amount does not match, or the bill was already paid in cash meanwhile, the checkout is marked `review` for the office instead.

Files: `src/services/xenditService.js` (API client), `src/controllers/paymentController.js` (checkout and webhook), `online_payments` table in `src/db/database.js`.

**Set it up (once)**

1. In the Xendit dashboard, stay in **Test Mode**.
2. **Settings → Developers → API Keys**: generate a secret key with **Money-in: Write**. It starts with `xnd_development_`.
3. **Settings → Webhooks**: copy the **verification token**, and set the **Invoices → Invoice paid** URL to `https://<your-app>/api/webhooks/xendit` (for this project: `https://palengkepay.onrender.com/api/webhooks/xendit`).
4. Add `XENDIT_SECRET_KEY` (starts with `xnd_development_`) and `XENDIT_WEBHOOK_TOKEN` (does **not** start with `xnd_`; do not swap them): on Render under the service's **Environment**, locally in `.env`. Never commit them. If the button does not appear, `GET /api/payments/online/status` says what is wrong with the key.
5. Press **Test and save** on the webhook in Xendit. It must answer **200**; a 401 means the token on Render does not match.
6. Log in as a vendor with an unpaid bill (for example `vendor01@palengkepay.test`), press **Pay online**, choose GCash and press **Proceed to Pay** on Xendit's test page. You come back to *My stall* with the receipt and the bill marked paid.

On Render's free plan the database resets whenever the service restarts, including when you save an environment variable. A checkout opened before a restart is then unknown to the app, so its webhook is acknowledged and ignored: open a new checkout after the restart.

On localhost, Xendit cannot reach your webhook (it needs a public HTTPS URL), so the checkout opens but the bill only turns paid on the deployed site. The automated tests use a fake Xendit, so `npm test` never needs the internet or a key.

**Proof that it works (live, November 28, 2026)**

A test payment on https://palengkepay.onrender.com, from the bill to the receipt. Test mode: no real money moved.

1. The vendor's overdue bill with the **Pay online** button and the test-mode note.

   ![Vendor bill with the Pay online button](docs/screenshots/payment-1-bill.jpg)

2. Xendit's hosted test checkout for the exact amount still due (₱3,744.00, rent plus the late penalty). GCash was chosen, then **Proceed to Pay**.

   ![Xendit test checkout](docs/screenshots/payment-2-xendit-checkout.jpg)

3. Back on *My stall*: the webhook was verified, the bill is paid and the official receipt is issued.

   ![Payment received with receipt number](docs/screenshots/payment-3-paid.jpg)

4. The online payment (paid with GCASH) and the receipt list.

   ![Online payments and receipts](docs/screenshots/payment-4-receipts.jpg)

5. The REST API on the live site: `GET /api/payments/online/status` and `GET /api/payments/online` (admin).

   ![API responses](docs/screenshots/payment-5-api.jpg)

**Variables**

| Variable | Example | Notes |
|---|---|---|
| `XENDIT_SECRET_KEY` | `xnd_development_…` | Test key only. Blank turns online payment off and hides the button. |
| `XENDIT_WEBHOOK_TOKEN` | from Settings → Webhooks | Checked on every webhook call. |
| `PUBLIC_URL` | `http://localhost:3000` | Where Xendit sends the vendor back. Not needed on Render (it sets `RENDER_EXTERNAL_URL`). |

## Security notes

- Passwords: scrypt + 16-byte random salt, compared with `timingSafeEqual`.
- Every SQL statement uses `?` placeholders.
- Sessions are random 32-byte tokens that expire after 12 hours; logout deletes them.
- Roles are checked on the server for every endpoint, not only hidden in the menu.
- `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy` headers; static files cannot escape `public/`.
- 500 errors never show internal details to the browser.
- Xendit: test keys only (live keys are refused), the secret key never reaches the browser, webhooks need the verification token and are confirmed with Xendit before a payment is recorded.

## Contributors

| Name | GitHub | Role |
|---|---|---|
| *Member 1* | @username | Back end: routes, services |
| *Member 2* | @username | Front end |
| *Member 3* | @username | Tests and documentation |

Each member commits from their own GitHub account so the repository's **Contributors** list shows everyone.
