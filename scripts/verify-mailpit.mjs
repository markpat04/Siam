import assert from "node:assert/strict";
import { sendConfirmation } from "../workers/bookings.mjs";
const url = process.env.SIAM_MAILPIT_URL ?? "http://127.0.0.1:18025";
for (const locale of ["en", "th"]) {
  await sendConfirmation(
    {
      SIAM_EMAIL_PROVIDER: "mailpit",
      SIAM_MAILPIT_URL: url,
      SIAM_EMAIL_FROM: "bookings@siam.test",
    },
    {
      id: "local-" + locale,
      email: "customer@example.test",
      booking: {
        id: "00000000-0000-4000-8000-000000000007",
        amount_satang: 150050,
        currency: "thb",
        snapshot: {
          locale,
          travel_date: "2026-12-15",
          pickup: "Hotel / โรงแรม",
        },
      },
    },
  );
}
const response = await fetch(new URL("/api/v1/messages", url));
assert.equal(response.status, 200);
const data = await response.json();
for (const subject of ["Siam booking confirmed", "ยืนยันการจอง Siam"])
  assert.ok(data.messages.some((m) => m.Subject === subject));
console.log("Real Mailpit captured English and Thai confirmations.");
