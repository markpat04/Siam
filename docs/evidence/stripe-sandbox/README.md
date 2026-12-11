# Hosted Stripe sandbox evidence — 2026-12-07

Staging (`siamburitour.com`), Stripe sandbox account `acct_1UfS93BfmWoNCZg6`, test mode only. Card payments were entered by hand with test card 4242, because hosted Checkout refuses headless browsers.

| Issue | Proof | Files |
|---|---|---|
| #5 Email sign-in resumes the selection | `scripts/smoke-admin.mjs` signs in with an email code and returns to the chosen date and party size on every staging deploy. Today's deploys passed. | `../staging-v5/longshan-signin.png` |
| #6 Book and pay | Run 47782840152: server-calculated price, 30-minute hold, real webhook, replayed event booked once, expired session released its seat | `2026-12-07-report.json` |
| #7 My Bookings + confirmation | Run 47786935012: owner-only list, staff MFA search, resend queues once | `my-bookings-{en,th}-{390,1440}.png`, `2026-12-07-flows-report.json` |
| #8 Messenger proposal | Same run: only the recipient can open it, fixed THB 120, channel=messenger, shares departure capacity, paid in Checkout | `proposal-th-{390,1440}.png` |
| #9 Cancellation + refund | Same run: owner requests cancellation; only MFA refund staff can approve; organizer cancellation refunds THB 150 in full, once | `admin-booking-refund-{390,1440}.png` |
| #10 Reconciliation | Run 47792690653: payments, refunds, after refunds, fees and net per tour/departure/channel from Stripe balance transactions | `admin-sales-{390,1440}.png`, `2026-12-07-sales-report.json` |

Rerun with: repo variable `SIAM_MANUAL_CHECKOUT=true`, then run the workflow "Stripe sandbox evidence" and pay both URLs it logs. For #10 alone on existing bookings, run "Staging sales diagnostics" with `tour`, `booking` and `refund` inputs.
