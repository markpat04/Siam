const identity = {
  id: "00000000-0000-4000-8000-000000000001",
  is_anonymous: false,
  email: "test@example.test",
  email_confirmed_at: "2026-01-01",
};
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingRoute, deliverConfirmations } from "../workers/bookings.mjs";
test("customer collection uses verified owner and rejects unauthenticated requests", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return Response.json(String(url).includes("/auth/") ? identity : []);
  };
  try {
    const env = {
      SIAM_SUPABASE_URL: "https://db.test",
      SIAM_SUPABASE_PUBLISHABLE_KEY: "public",
      SIAM_SUPABASE_SECRET_KEY: "secret",
    };
    assert.equal(
      (await bookingRoute(new Request("https://siam.test/api/bookings"), env))
        .status,
      401,
    );
    const r = await bookingRoute(
      new Request("https://siam.test/api/bookings?customer_id=other", {
        headers: { Authorization: "Bearer valid" },
      }),
      env,
    );
    assert.equal(r.status, 200);
    assert.ok(
      calls.some((x) =>
        x.includes("customer_id=eq.00000000-0000-4000-8000-000000000001"),
      ),
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("staff search and resend require verified MFA staff permission", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) =>
    Response.json(String(url).includes("/auth/") ? identity : false);
  try {
    const env = {
      SIAM_SUPABASE_URL: "https://db.test",
      SIAM_SUPABASE_PUBLISHABLE_KEY: "public",
    };
    for (const method of ["GET", "POST"])
      assert.equal(
        (
          await bookingRoute(
            new Request(
              "https://siam.test/api/admin/bookings" +
                (method === "POST"
                  ? "/00000000-0000-0000-0000-000000000001/resend"
                  : ""),
              { method, headers: { Authorization: "Bearer valid" } },
            ),
            env,
          )
        ).status,
        403,
      );
  } finally {
    globalThis.fetch = original;
  }
});
test("localized confirmation sends stable delivery identity and retries without exposing provider error", async () => {
  const original = globalThis.fetch,
    calls = [];
  let fail = true;
  const job = {
    id: "job",
    claim_token: "claim",
    booking_id: "b",
    payload: {
      id: "b",
      customer_id: "owner",
      amount_satang: 150050,
      currency: "thb",
      snapshot: { locale: "th", travel_date: "2026-12-15", pickup: "โรงแรม" },
    },
  };
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("claim_booking")) return Response.json([job]);
    if (String(url).includes("/auth/v1/admin/users/"))
      return Response.json({ email: "customer@example.com" });
    if (String(url).includes("prepare_booking_confirmation_recipient"))
      return Response.json("customer@example.com");
    if (String(url).includes("api.resend.com"))
      return fail
        ? new Response("secret personal provider error", { status: 503 })
        : Response.json({ id: "sent" });
    return Response.json(true);
  };
  try {
    const env = {
      SIAM_SUPABASE_URL: "https://db.test",
      SIAM_SUPABASE_SECRET_KEY: "secret",
      SIAM_EMAIL_PROVIDER: "resend",
      SIAM_EMAIL_API_KEY: "key",
      SIAM_EMAIL_FROM: "Siam <booking@example.com>",
    };
    await deliverConfirmations(env);
    assert.ok(
      calls.some(
        (c) =>
          c.url.includes("finish_booking") &&
          c.options.body.includes("delivery_failed"),
      ),
    );
    assert.ok(
      !JSON.stringify(
        calls.filter((c) => c.url.includes("finish_booking")),
      ).includes("personal provider"),
    );
    fail = false;
    await deliverConfirmations(env);
    const sends = calls.filter((c) => c.url.includes("api.resend.com"));
    assert.equal(sends.length, 2);
    assert.equal(
      sends[0].options.headers["Idempotency-Key"],
      sends[1].options.headers["Idempotency-Key"],
    );
    assert.match(JSON.parse(sends[0].options.body).subject, /ยืนยัน/);
    assert.ok(
      calls.some(
        (c) =>
          c.url.includes("finish_booking") &&
          c.options.body.includes('"p_success":true'),
      ),
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("authorized staff find a reference and queue resend without accepting a destination", async () => {
  const original = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/auth/")) return Response.json(identity);
    if (
      String(url).includes("can_manage_tours") ||
      String(url).includes("resend_booking_confirmation")
    )
      return Response.json(true);
    return Response.json([]);
  };
  try {
    const env = {
        SIAM_SUPABASE_URL: "https://db.test",
        SIAM_SUPABASE_PUBLISHABLE_KEY: "public",
        SIAM_SUPABASE_SECRET_KEY: "secret",
      },
      reference = "00000000-0000-4000-8000-000000000007",
      headers = { Authorization: "Bearer mfa-staff" };
    assert.equal(
      (
        await bookingRoute(
          new Request(
            "https://siam.test/api/admin/bookings?reference=" + reference,
            { headers },
          ),
          env,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await bookingRoute(
          new Request(
            "https://siam.test/api/admin/bookings/" + reference + "/resend",
            {
              method: "POST",
              headers,
              body: JSON.stringify({ email: "attacker@example.test" }),
            },
          ),
          env,
        )
      ).status,
      202,
    );
    const resend = calls.find((c) =>
      c.url.includes("resend_booking_confirmation"),
    );
    assert.deepEqual(JSON.parse(resend.options.body), { p_booking: reference });
    assert.equal(
      (
        await bookingRoute(
          new Request(
            "https://siam.test/api/admin/bookings?reference=bad%26or=all",
            { headers },
          ),
          env,
        )
      ).status,
      400,
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("customer booking list refuses anonymous and unconfirmed identities", async () => {
  const original = globalThis.fetch;
  try {
    for (const user of [
      { id: "bad" },
      {
        id: "00000000-0000-4000-8000-000000000001",
        is_anonymous: true,
        email: "test@example.test",
        email_confirmed_at: "2026-01-01",
      },
      {
        id: "00000000-0000-4000-8000-000000000001",
        is_anonymous: false,
        email: "test@example.test",
      },
    ]) {
      globalThis.fetch = async () => Response.json(user);
      const r = await bookingRoute(
        new Request("https://siam.test/api/bookings", {
          headers: { Authorization: "Bearer token" },
        }),
        { SIAM_SUPABASE_URL: "https://db.test" },
      );
      assert.equal(r.status, 403);
    }
  } finally {
    globalThis.fetch = original;
  }
});
