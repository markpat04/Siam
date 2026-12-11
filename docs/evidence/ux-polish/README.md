# UX polish: home → catalogue → tour → booking

Before/after screenshots for the style and usability pass. Captured with Playwright (Chromium) against
`wrangler dev` serving `npm run build` with `SIAM_ITRAVELS_FILE=tests/fixtures/seo-itravels.json` (two
sample tours), the analytics consent banner removed. "Before" is the same build with that step's files
stashed.

| Step | Before | After | What changed |
| --- | --- | --- | --- |
| Home header, scrolled (1440px) | [before](desktop-scrolled-before.png) | [after](desktop-scrolled-after.png) | Header stays fixed and turns solid with blur as the hero scrolls away (CSS scroll-driven animation). |
| Phone shortcuts (390px) | [before](mobile-about-before.png) | [after](mobile-about-after.png) | Bottom bar: find a tour / chat / call, on every public page. |
| Catalogue (1440px) | [before](tours-desktop-before.png) | [after](tours-desktop-after.png) | New tour cards: country and low-seat badges, highlight, meta chips, large price, whole card clickable, placeholder when there is no photo. |
| Catalogue (390px, full page) | [before](tours-mobile-before.png) | [after](tours-mobile-after.png) | Filter chips scroll sideways; first tour moves from ~1530px to ~960px. |
| Tour detail (1440px) | [before](detail-desktop-before.png) | [after](detail-desktop-after.png) | Departure cards replace the truncated dropdown (Thai dates, price, seats); itinerary timeline. |
| Tour detail (390px, full page) | [before](detail-mobile-before.png) | [after](detail-mobile-after.png) | Sticky "from ฿… · choose a date" bar that hides while the booking card is on screen. |
| Deposit form (390px) | [before](booking-form-before.png) | [after](booking-form-after.png) | Three-step indicator, payment-method badges, status callout, spinner on the pay button. |
| My bookings (390px) | — | [after, sample data](booking-status-after-sample.png) | Title, coloured status badge, deposit progress tracker. The list needs sign-in, so the sample rows were injected with the same markup `my-bookings.mjs` renders. |

Not covered here: Lighthouse, Playwright visual baselines (regenerate with the Linux workflow), a real
OTP email and a Stripe sandbox payment.
