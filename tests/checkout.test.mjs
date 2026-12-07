import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSession, verifySignature } from "../workers/checkout.mjs";
test("only a matching paid Checkout session is fulfillable", () => {
  const booking = {
    id: "b",
    amount_satang: 150050,
    currency: "thb",
    stripe_session_id: "cs_1",
  };
  const session = {
    id: "cs_1",
    mode: "payment",
    client_reference_id: "b",
    metadata: { booking_id: "b" },
    amount_total: 150050,
    currency: "thb",
    status: "complete",
    payment_status: "paid",
    payment_intent: "pi_1",
  };
  assert.equal(validateSession(booking, session), "paid");
  for (const patch of [
    { amount_total: 1 },
    { currency: "usd" },
    { mode: "subscription" },
    { client_reference_id: "other" },
    { metadata: { booking_id: "other" } },
  ])
    assert.equal(
      validateSession(booking, { ...session, ...patch }),
      "mismatch",
    );
  assert.equal(
    validateSession(booking, { ...session, payment_status: "unpaid" }),
    "pending",
  );
});
test("raw webhook signatures reject stale and altered bodies", async () => {
  const body = '{"id":"evt_1"}',
    now = 1800000000,
    secret = "whsec_test";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(now + "." + body),
  );
  const signature = Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  assert.equal(
    await verifySignature(body, `t=${now},v1=${signature}`, secret, now),
    true,
  );
  assert.equal(
    await verifySignature(body + " ", `t=${now},v1=${signature}`, secret, now),
    false,
  );
  assert.equal(
    await verifySignature(body, `t=${now},v1=${signature}`, secret, now + 301),
    false,
  );
});
import {
  checkoutRoute,
  reconcileBooking,
  checkoutSession,
} from "../workers/checkout.mjs";
test("retry after ambiguous Stripe creation reuses the persisted request and idempotency key", async () => {
  const original = globalThis.fetch;
  const requests = [];
  let saved, attached;
  const b = {
    id: "b",
    created_at: new Date().toISOString(),
    hold_until: new Date(Date.now() + 1800000).toISOString(),
    currency: "thb",
    amount_satang: 150050,
    snapshot: { travel_date: "2026-12-30" },
  };
  globalThis.fetch = async (url, options) => {
    url = String(url);
    if (url.includes("prepare_checkout")) {
      saved ??= JSON.parse(options.body).p_request;
      return Response.json({ ...b, checkout_request: saved });
    }
    if (url.includes("attach_checkout")) {
      attached = JSON.parse(options.body);
      return Response.json(null);
    }
    requests.push(options);
    if (requests.length === 1) throw new Error("network timeout after create");
    return Response.json({ id: "cs_1", url: "https://checkout.stripe.com/1" });
  };
  const env = {
    SIAM_SUPABASE_URL: "https://db.test",
    SIAM_SUPABASE_SERVICE_ROLE_KEY: "service",
    SIAM_STRIPE_SECRET_KEY: "sandbox",
    SIAM_PUBLIC_ORIGIN: "https://siam.test",
  };
  try {
    await assert.rejects(checkoutSession(env, b), /timeout/);
    await checkoutSession(
      { ...env, SIAM_PUBLIC_ORIGIN: "https://changed.test" },
      b,
    );
    assert.equal(
      requests[0].headers["Idempotency-Key"],
      requests[1].headers["Idempotency-Key"],
    );
    assert.equal(requests[0].body, requests[1].body);
    assert.equal(
      new URLSearchParams(requests[1].body).get(
        "line_items[0][price_data][unit_amount]",
      ),
      "150050",
    );
    assert.equal(attached.p_session, "cs_1");
  } finally {
    globalThis.fetch = original;
  }
});
test("expiry with Stripe timeout retains seats; expiry racing payment confirms from current Stripe state", async () => {
  const original = globalThis.fetch;
  let outcome;
  let read = 0;
  const b = {
    id: "b",
    stripe_session_id: "cs_1",
    amount_satang: 150050,
    currency: "thb",
    hold_until: new Date(0).toISOString(),
  };
  const env = {
    SIAM_SUPABASE_URL: "https://db.test",
    SIAM_SUPABASE_SERVICE_ROLE_KEY: "service",
    SIAM_STRIPE_SECRET_KEY: "sandbox",
  };
  const session = {
    id: "cs_1",
    mode: "payment",
    client_reference_id: "b",
    metadata: { booking_id: "b" },
    amount_total: 150050,
    currency: "thb",
    status: "open",
    payment_status: "unpaid",
  };
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("settle_booking")) {
      outcome = JSON.parse(options.body);
      return Response.json({});
    }
    if (String(url).endsWith("/expire")) throw new Error("timeout");
    read++;
    if (read === 2) throw new Error("Stripe unavailable");
    return Response.json(session);
  };
  try {
    await assert.rejects(reconcileBooking(env, b));
    assert.equal(outcome, undefined);
    read = 0;
    globalThis.fetch = async (url, options) => {
      if (String(url).includes("settle_booking")) {
        outcome = JSON.parse(options.body);
        return Response.json({});
      }
      if (String(url).endsWith("/expire")) throw new Error("already paid");
      if (String(url).includes("/payment_intents/"))
        return Response.json({
          id: "pi_1",
          amount: 150050,
          amount_received: 150050,
          currency: "thb",
          metadata: { booking_id: "b" },
          status: "succeeded",
        });
      read++;
      return Response.json(
        read === 1
          ? session
          : {
              ...session,
              status: "complete",
              payment_status: "paid",
              payment_intent: "pi_1",
            },
      );
    };
    await reconcileBooking(env, b);
    assert.equal(outcome.p_outcome, "paid");
  } finally {
    globalThis.fetch = original;
  }
});
test("checkout requires customer authentication and webhook never accepts an unsigned event", async () => {
  const env = {
    SIAM_SUPABASE_URL: "https://db.test",
    SIAM_SUPABASE_SERVICE_ROLE_KEY: "service",
    SIAM_STRIPE_SECRET_KEY: "sandbox",
    SIAM_PUBLIC_ORIGIN: "https://siam.test",
    SIAM_STRIPE_WEBHOOK_SECRET: "whsec_test",
  };
  assert.equal(
    (
      await checkoutRoute(
        new Request("https://siam.test/api/checkout", { method: "POST" }),
        env,
        {},
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await checkoutRoute(
        new Request("https://siam.test/api/stripe/webhook", {
          method: "POST",
          body: "{}",
        }),
        env,
        {},
      )
    ).status,
    400,
  );
});
test("a completed but failed delayed payment releases seats only after Stripe verifies terminal failure", async () => {
  const original = globalThis.fetch;
  let outcome;
  const b = {
    id: "b",
    stripe_session_id: "cs_1",
    amount_satang: 150050,
    currency: "thb",
    hold_until: new Date(0).toISOString(),
  };
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("settle_booking")) {
      outcome = JSON.parse(options.body);
      return Response.json({});
    }
    if (String(url).includes("/payment_intents/"))
      return Response.json({
        id: "pi_1",
        amount: 150050,
        currency: "thb",
        metadata: { booking_id: "b" },
        status: "requires_payment_method",
      });
    return Response.json({
      id: "cs_1",
      mode: "payment",
      client_reference_id: "b",
      metadata: { booking_id: "b" },
      amount_total: 150050,
      currency: "thb",
      status: "complete",
      payment_status: "unpaid",
      payment_intent: "pi_1",
    });
  };
  try {
    await reconcileBooking(
      {
        SIAM_SUPABASE_URL: "https://db.test",
        SIAM_SUPABASE_SECRET_KEY: "sb_secret_test",
      },
      b,
    );
    assert.equal(outcome?.p_outcome, "expired");
  } finally {
    globalThis.fetch = original;
  }
});

test("signed webhooks persist receipt before acknowledgment and retry current Stripe state on reordered delivery", async () => {
  const original = globalThis.fetch;
  const writes = [];
  const pending = [];
  const env = {
    SIAM_SUPABASE_URL: "https://db.test",
    SIAM_SUPABASE_SECRET_KEY: "sb_secret_test",
    STRIPE_SECRET_KEY: "rk_test",
    STRIPE_WEBHOOK_SECRET: "whsec_test",
    SIAM_PUBLIC_ORIGIN: "https://siam.test",
  };
  const event = {
    id: "evt_late_expired",
    type: "checkout.session.expired",
    data: {
      object: { id: "cs_1", metadata: { booking_id: "b" }, status: "expired" },
    },
  };
  const body = JSON.stringify(event),
    now = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(now + "." + body),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  globalThis.fetch = async (url, options) => {
    const path = String(url);
    if (path.includes("/bookings?"))
      return Response.json([
        {
          id: "b",
          amount_satang: 150050,
          currency: "thb",
          stripe_session_id: "cs_1",
        },
      ]);
    if (path.includes("/checkout/sessions/"))
      return Response.json({
        id: "cs_1",
        mode: "payment",
        client_reference_id: "b",
        metadata: { booking_id: "b" },
        amount_total: 150050,
        currency: "thb",
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_1",
      });
    if (path.includes("/payment_intents/"))
      return Response.json({
        id: "pi_1",
        amount: 150050,
        amount_received: 150050,
        currency: "thb",
        metadata: { booking_id: "b" },
        status: "succeeded",
      });
    writes.push({
      path,
      method: options.method,
      body: JSON.parse(options.body),
    });
    // PostgREST answers inserts with return=minimal as 201 with an empty body.
    if (path.includes("stripe_events")) return new Response(null, { status: 201 });
    return new Response(null, { status: 204 });
  };
  try {
    const response = await checkoutRoute(
      new Request("https://siam.test/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": `t=${now},v1=${digest}` },
        body,
      }),
      env,
      { waitUntil: (p) => pending.push(p) },
    );
    assert.equal(response.status, 200);
    assert.equal(writes[0].body.id, event.id);
    assert.equal(writes[0].method, "POST");
    await Promise.all(pending);
    assert.equal(
      writes.find((x) => x.path.includes("settle_booking")).body.p_outcome,
      "paid",
    );
    globalThis.fetch = async () => new Response(null, { status: 503 });
    const failed = await checkoutRoute(
      new Request("https://siam.test/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": `t=${now},v1=${digest}` },
        body,
      }),
      env,
      {
        waitUntil: () =>
          assert.fail("must not acknowledge without persistence"),
      },
    );
    assert.equal(failed.status, 503);
  } finally {
    globalThis.fetch = original;
  }
});
