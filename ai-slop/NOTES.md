# AI slop: before and after

These files show what an unreviewed AI first draft often looks like. They are **not** part of the app, are not served by `npm start`, and must never be deployed. The comparison page in the running app is `/compare.html`.

## slop-dashboard.html vs public/app.html

| Problem in the slop version | What the real app does |
|---|---|
| Purple-to-pink gradient, glass cards, emoji icons: looks like every generated template | A look taken from the market itself: price-board stall codes, pink carbon-copy receipts |
| "🚀 Welcome Back! ✨" and marketing copy ("seamless", "cutting-edge") | Says what the screen is for: "Collect rent", "43 bills · ₱111,168.00 to collect" |
| Made-up metrics ("Growth +23%", "Engagement 98%") | Only numbers the system can compute: occupancy, collected, outstanding, overdue |
| `51900` with no peso sign or separators | `₱51,900.00`, right-aligned with tabular numbers |
| Status shown as ✅ ❌ ⏳ only | Status in words (paid, overdue, partial) plus color, readable by screen readers |
| Low-contrast white-on-purple table text | Dark text on white, contrast above WCAG AA |
| "Get Started Now" button that does nothing | Every button names its action: "Record payment", "Generate bills" |
| Hover animations on every card | Motion only when a dialog opens; respects reduced motion |
| Fixed 4-column grid, breaks on phones | Tested at 390 px wide; tables scroll sideways |

## slop-payments.js vs src/

| Problem | Fix in the real code |
|---|---|
| SQL built with `+` from user input (SQL injection) | Prepared statements with `?` everywhere (`marketService.js`) |
| Passwords stored and compared in plain text, then sent back to the browser | scrypt hash with a salt per user; `publicUser()` never returns the hash |
| `JSON.parse` without try/catch crashes the server | `jsonBody` middleware answers 400 and the server keeps running |
| No login check on `/pay` | `requireAuth` + `requireRole('admin', 'collector')` |
| Negative amounts and overpayment accepted | `validatePaymentAmount()` and a 422 response |
| Nested `setTimeout` callbacks for no reason | Straight-line code inside a database transaction |
| `console.log` of the whole request body | Structured audit log without secrets |
| `require` mixed with no module structure, one 30-line handler | ES modules split into routes, controllers, services |
| Message "Payment processed successfully! 🎉" with no receipt | Returns an OR number and the updated balance |
