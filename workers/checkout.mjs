import { reconcileRefundEvent } from './refunds.mjs';
export function validateSession(b, s) {
  if (
    s.mode !== "payment" ||
    s.client_reference_id !== b.id ||
    s.metadata?.booking_id !== b.id ||
    Number(s.amount_total) !== Number(b.amount_satang) ||
    s.currency !== b.currency ||
    (b.stripe_session_id && s.id !== b.stripe_session_id)
  )
    return "mismatch";
  if (
    s.status === "complete" &&
    s.payment_status === "paid" &&
    typeof s.payment_intent === "string"
  )
    return "paid";
  return s.status === "expired" ? "expired" : "pending";
}
export async function verifySignature(
  body,
  header,
  secret,
  now = Math.floor(Date.now() / 1000),
) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((x) => x.split("="));
  const t = parts.find((x) => x[0] === "t")?.[1];
  if (!/^\d+$/.test(t ?? "") || Math.abs(now - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(t + "." + body),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  return parts
    .filter((x) => x[0] === "v1")
    .some(([, v]) => {
      if (typeof v !== "string") return false;
      let diff = v.length ^ digest.length;
      for (let i = 0; i < digest.length; i++)
        diff |= digest.charCodeAt(i) ^ (v.charCodeAt(i) || 0);
      return diff === 0;
    });
}
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
export function ready(env) {
  return (
    env.SIAM_SUPABASE_URL &&
    (env.SIAM_SUPABASE_SECRET_KEY || env.SIAM_SUPABASE_SERVICE_ROLE_KEY) &&
    (env.STRIPE_SECRET_KEY || env.SIAM_STRIPE_SECRET_KEY) &&
    env.SIAM_PUBLIC_ORIGIN
  );
}
export async function database(env, path, options = {}) {
  const r = await fetch(new URL("/rest/v1/" + path, env.SIAM_SUPABASE_URL), {
    ...options,
    headers: {
      apikey:
        env.SIAM_SUPABASE_SECRET_KEY || env.SIAM_SUPABASE_SERVICE_ROLE_KEY,
      ...((
        env.SIAM_SUPABASE_SECRET_KEY || env.SIAM_SUPABASE_SERVICE_ROLE_KEY
      ).startsWith("sb_secret_")
        ? {}
        : {
            authorization:
              "Bearer " +
              (env.SIAM_SUPABASE_SECRET_KEY ||
                env.SIAM_SUPABASE_SERVICE_ROLE_KEY),
          }),
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  if (!r.ok) throw new Error("Booking storage unavailable: " + r.status);
  // return=minimal inserts answer 201 with an empty body.
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}
export async function rpc(env, name, args) {
  const result = await database(env, "rpc/" + name, {
    method: "POST",
    body: JSON.stringify(args),
  });
  return Array.isArray(result) ? result[0] : result;
}
export async function stripe(env, path, body, key) {
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization:
        "Bearer " + (env.STRIPE_SECRET_KEY || env.SIAM_STRIPE_SECRET_KEY),
      "Stripe-Version": "2026-11-18.endive",
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    ...(body ? { body: new URLSearchParams(body).toString() } : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error("Stripe reconciliation unavailable: " + r.status);
  return r.json();
}
async function alert(env, id, reason) {
  await database(env, "booking_alerts?on_conflict=booking_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ booking_id: id, reason, resolved_at: null }),
  });
}
export async function checkoutSession(env, b) {
  if (b.stripe_session_id)
    return stripe(
      env,
      "checkout/sessions/" + encodeURIComponent(b.stripe_session_id),
    );
  // Stripe only retains idempotency keys for at least 24 hours. Ambiguous older attempts require staff reconciliation.
  if (Date.now() - Date.parse(b.created_at) > 23 * 3600000) {
    await alert(
      env,
      b.id,
      "Session creation unresolved beyond safe Stripe idempotency window; seats retained",
    );
    throw new Error("Manual reconciliation required");
  }
  const origin = new URL(env.SIAM_PUBLIC_ORIGIN).origin;
  const request = {
    integration_identifier:
      "siam_" +
      b.id
        .replace(/[^a-f]/g, "")
        .padEnd(8, "a")
        .slice(0, 8),
    "allowed_payment_method_types[0]": "card",
    "allowed_payment_method_types[1]": "promptpay",
    "adaptive_pricing[enabled]": "false",
    mode: "payment",
    client_reference_id: b.id,
    "metadata[booking_id]": b.id,
    "payment_intent_data[metadata][booking_id]": b.id,
    "line_items[0][price_data][currency]": b.currency,
    "line_items[0][price_data][unit_amount]": String(b.amount_satang),
    "line_items[0][price_data][product_data][name]": b.snapshot.deposit
      ? "Deposit " + b.snapshot.deposit.percent + "% · iTravels " + b.snapshot.deposit.tour_code + " · " + b.snapshot.travel_date
      : "Siam departure " + b.snapshot.travel_date,
    "line_items[0][quantity]": "1",
    success_url: origin + "/booking-result?booking=" + b.id + (b.snapshot.locale === "en" ? "&lang=en" : ""),
    cancel_url: origin + "/booking-result?booking=" + b.id + (b.snapshot.locale === "en" ? "&lang=en" : ""),
  };
  b = await rpc(env, "prepare_checkout", {
    p_booking: b.id,
    p_request: request,
  });
  const s = await stripe(
    env,
    "checkout/sessions",
    b.checkout_request,
    "siam-checkout-" + b.id,
  );
  await rpc(env, "attach_checkout", {
    p_booking: b.id,
    p_session: s.id,
    p_url: s.url,
  });
  return s;
}
async function verifiedOutcome(env, b, s) {
  const outcome = validateSession(b, s);
  if (
    outcome === "mismatch" ||
    s.status !== "complete" ||
    typeof s.payment_intent !== "string"
  )
    return outcome;
  const payment = await stripe(
    env,
    "payment_intents/" + encodeURIComponent(s.payment_intent),
  );
  if (
    payment.id !== s.payment_intent ||
    Number(payment.amount) !== Number(b.amount_satang) ||
    payment.currency !== b.currency ||
    payment.metadata?.booking_id !== b.id
  )
    return "mismatch";
  if (outcome === "paid")
    return payment.status === "succeeded" &&
      Number(payment.amount_received) === Number(b.amount_satang)
      ? "paid"
      : "mismatch";
  return ["canceled", "requires_payment_method"].includes(payment.status)
    ? "expired"
    : "pending";
}
export async function reconcileBooking(env, b) {
  let s = await checkoutSession(env, b);
  if (s.status === "open" && Date.parse(b.hold_until) <= Date.now()) {
    try {
      await stripe(
        env,
        "checkout/sessions/" + encodeURIComponent(s.id) + "/expire",
        {},
        "siam-expire-" + b.id,
      );
    } catch {
      /* Retrieve after expiry/payment race; never release on an unknown response. */
    }
    s = await stripe(env, "checkout/sessions/" + encodeURIComponent(s.id));
  }
  const outcome = await verifiedOutcome(env, b, s);
  if (outcome !== "pending")
    await rpc(env, "settle_booking", {
      p_booking: b.id,
      p_session: s.id,
      p_payment: typeof s.payment_intent === "string" ? s.payment_intent : null,
      p_outcome: outcome,
    });
  return s;
}
async function processEvent(env, event) {
  try {
    await database(env, "stripe_events?id=eq." + encodeURIComponent(event.id), {
      method: "PATCH",
      body: JSON.stringify({ attempted_at: new Date().toISOString() }),
    });
    await reconcileRefundEvent(env, event);
    if (event.type.startsWith("checkout.session.")) {
      const id = event.data?.object?.metadata?.booking_id;
      if (!id) throw new Error("Checkout event has no booking reference");
      const rows = await database(
        env,
        "bookings?id=eq." + encodeURIComponent(id) + "&select=*",
      );
      if (!rows[0]) throw new Error("Checkout booking unavailable");
      const s = await stripe(
        env,
        "checkout/sessions/" + encodeURIComponent(event.data.object.id),
      );
      const outcome = await verifiedOutcome(env, rows[0], s);
      if (outcome !== "pending")
        await rpc(env, "settle_booking", {
          p_booking: id,
          p_session: s.id,
          p_payment:
            typeof s.payment_intent === "string" ? s.payment_intent : null,
          p_outcome: outcome,
        });
    }
    await database(env, "stripe_events?id=eq." + encodeURIComponent(event.id), {
      method: "PATCH",
      body: JSON.stringify({
        processed_at: new Date().toISOString(),
        last_error: null,
      }),
    });
  } catch (error) {
    await database(env, "stripe_events?id=eq." + encodeURIComponent(event.id), {
      method: "PATCH",
      body: JSON.stringify({ last_error: String(error.message).slice(0, 500) }),
    });
    throw error;
  }
}
export async function reconcileCheckouts(env) {
  if (!ready(env)) return;
  // Oldest unresolved receipts and bookings remain durable across Worker restarts.
  const events = await database(
    env,
    "stripe_events?processed_at=is.null&order=attempted_at.asc.nullsfirst,received_at.asc&limit=100",
  );
  for (const row of events)
    try {
      await processEvent(env, row.payload);
    } catch {}
  const bookings = await database(
    env,
    "bookings?state=eq.held&order=last_checked_at.asc.nullsfirst,created_at.asc&limit=100",
  );
  for (const b of bookings)
    try {
      await database(env, "bookings?id=eq." + b.id, {
        method: "PATCH",
        body: JSON.stringify({ last_checked_at: new Date().toISOString() }),
      });
      await reconcileBooking(env, b);
    } catch (error) {
      await alert(
        env,
        b.id,
        "Payment reconciliation pending: " + error.message,
      );
    }
}
// Read incrementally so chunked requests cannot bypass the checkout body limit.
export async function checkoutInput(request) {
  const reader = request.body?.getReader();
  if (!reader) return { status: 400 };
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return { status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const input = JSON.parse(new TextDecoder().decode(bytes));
    if (!input || typeof input !== "object" || Array.isArray(input))
      return { status: 400 };
    return { input };
  } catch {
    return { status: 400 };
  } finally {
    reader.releaseLock();
  }
}
// Per-isolate hint only: the locked database check still decides every sale. A retry of
// an already-held request key on a full departure waits out this TTL before it succeeds.
const SOLD_OUT_TTL_MS = 5000;
const soldOut = new Map();
export function clearSoldOutCache() { soldOut.clear(); }

export async function checkoutRoute(request, env, ctx) {
  const url = new URL(request.url),
    path = url.pathname;
  if (
    path !== "/api/checkout" &&
    path !== "/api/stripe/webhook" &&
    !path.startsWith("/api/bookings/")
  )
    return null;
  if (!ready(env))
    return Response.json(
      { error: "Booking temporarily unavailable" },
      { status: 503, headers },
    );
  // Per-stage durations for load diagnostics (no identifiers, only milliseconds).
  const timing = [];
  let last = Date.now();
  const mark = (name) => {
    const now = Date.now();
    timing.push(`${name};dur=${now - last}`);
    last = now;
  };
  const timed = () => ({ ...headers, "Server-Timing": timing.join(", ") });
  try {
    if (path === "/api/stripe/webhook") {
      if (request.method !== "POST")
        return new Response(null, { status: 405, headers });
      const raw = await request.text();
      if (
        !(await verifySignature(
          raw,
          request.headers.get("stripe-signature"),
          env.STRIPE_WEBHOOK_SECRET || env.SIAM_STRIPE_WEBHOOK_SECRET,
        ))
      )
        return new Response(null, { status: 400, headers });
      const event = JSON.parse(raw);
      if (
        typeof event.id !== "string" ||
        !/^evt_/.test(event.id) ||
        typeof event.type !== "string"
      )
        return new Response(null, { status: 400, headers });
      try {
        await database(env, "stripe_events?on_conflict=id", {
          method: "POST",
          headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
          body: JSON.stringify({ id: event.id, payload: event }),
        });
      } catch (error) {
        // Non-2xx makes Stripe retry. Expose only the storage status code, never payloads.
        const code = /: (\d{3})$/.exec(error?.message ?? "")?.[1] ?? "network";
        console.error("stripe webhook receipt not stored", code);
        return new Response(null, {
          status: 503,
          headers: { ...headers, "X-Siam-Error": "receipt-storage-" + code },
        });
      }
      // Receipt is durable before acknowledgment. Scheduler retries processing failures.
      ctx.waitUntil(processEvent(env, event).catch(() => {}));
      return new Response(null, { status: 200, headers });
    }
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer "))
      return new Response(null, { status: 401, headers });
    const checkout = path === "/api/checkout" && request.method === "POST";
    let input;
    if (checkout) {
      const parsed = await checkoutInput(request);
      if (parsed.status)
        return new Response(null, { status: parsed.status, headers });
      ({ input } = parsed);
      if (
        ![input.departure, input.request_key].every(
          (v) =>
            typeof v === "string" &&
            /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v),
        ) ||
        (input.locale !== undefined && !["en", "th"].includes(input.locale)) ||
        !Number.isInteger(input.adults) ||
        !Number.isInteger(input.children) ||
        input.adults < 0 ||
        input.children < 0 ||
        input.adults + input.children < 1 ||
        input.adults + input.children > 10000
      )
        return new Response(null, { status: 400, headers });
      // Peak load: skip auth and the database for a departure this isolate just saw sold out.
      const full = soldOut.get(input.departure);
      if (full && full.until > Date.now() && input.adults + input.children >= full.seats) {
        mark("soldout");
        throw new Error("Departure unavailable");
      }
    }
    const auth = await fetch(new URL("/auth/v1/user", env.SIAM_SUPABASE_URL), {
      headers: { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization },
    });
    mark("auth");
    if (!auth.ok) return new Response(null, { status: 401, headers });
    const user = await auth.json();
    if (
      !user ||
      typeof user.id !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(user.id) ||
      user.is_anonymous !== false ||
      typeof user.email !== "string" ||
      !user.email.trim() ||
      typeof user.email_confirmed_at !== "string" ||
      !Number.isFinite(Date.parse(user.email_confirmed_at))
    )
      return new Response(null, { status: 403, headers });
    if (path.startsWith("/api/bookings/") && request.method === "GET") {
      const id = path.slice("/api/bookings/".length);
      if (!/^[a-f0-9-]{36}$/i.test(id))
        return new Response(null, { status: 400, headers });
      const rows = await database(
        env,
        "bookings?id=eq." +
          id +
          "&customer_id=eq." +
          encodeURIComponent(user.id) +
          "&select=id,state,hold_until,amount_satang,currency,quantity,departure_id,adults,children,snapshot",
      );
      return rows[0]
        ? Response.json(rows[0], { headers })
        : new Response(null, { status: 404, headers });
    }
    if (path !== "/api/checkout" || request.method !== "POST")
      return new Response(null, { status: 405, headers });
    const held = await rpc(env, "checkout_hold", {
      p_customer: user.id,
      p_key: input.request_key,
      p_departure: input.departure,
      p_adults: input.adults,
      p_children: input.children,
      p_locale: input.locale ?? "en",
    });
    mark("hold");
    if (held?.status === "limited")
      return new Response(null, {
        status: 429,
        headers: { ...timed(), "Retry-After": "60" },
      });
    if (held?.status !== "ok") {
      if (held?.message === "Departure unavailable")
        soldOut.set(input.departure, {
          until: Date.now() + SOLD_OUT_TTL_MS,
          // Smaller parties may still fit; only block requests at least this large.
          seats: Math.min(input.adults + input.children, soldOut.get(input.departure)?.until > Date.now() ? soldOut.get(input.departure).seats : Infinity),
        });
      throw new Error(held?.message ?? "Hold failed");
    }
    const b = held.booking;
    const s = await reconcileBooking(env, b);
    mark("stripe");
    return Response.json(
      {
        booking_id: b.id,
        url:
          s.status === "open" && Date.parse(b.hold_until) > Date.now()
            ? s.url
            : null,
        hold_until: b.hold_until,
      },
      { headers: timed() },
    );
  } catch {
    mark("failed");
    return Response.json(
      {
        error:
          "Checkout could not complete. Retry the same request; your booking is preserved.",
      },
      { status: 503, headers: timed() },
    );
  }
}
