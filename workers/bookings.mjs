import { database } from "./checkout.mjs";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
export async function bookingRoute(request, env) {
  const url = new URL(request.url),
    staff = url.pathname.startsWith("/api/admin/bookings");
  if (url.pathname !== "/api/bookings" && !staff) return null;
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer "))
    return new Response(null, { status: 401, headers });
  try {
    const authHeaders = {
      apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY,
      authorization,
    };
    const auth = await fetch(new URL("/auth/v1/user", env.SIAM_SUPABASE_URL), {
      headers: authHeaders,
    });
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
    if (staff) {
      const access = await fetch(
        new URL("/rest/v1/rpc/can_manage_tours", env.SIAM_SUPABASE_URL),
        {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: "{}",
        },
      );
      if (!access.ok || (await access.json()) !== true)
        return new Response(null, { status: 403, headers });
    }
    if (staff && request.method === "POST") {
      const match = url.pathname.match(
        /^\/api\/admin\/bookings\/([\da-f-]{36})\/resend$/i,
      );
      if (!match) return new Response(null, { status: 404, headers });
      const result = await database(env, "rpc/resend_booking_confirmation", {
        method: "POST",
        body: JSON.stringify({ p_booking: match[1] }),
      });
      return Response.json(
        { queued: result === true },
        { status: result === true ? 202 : 409, headers },
      );
    }
    if (request.method !== "GET")
      return new Response(null, { status: 405, headers });
    let filter = "customer_id=eq." + encodeURIComponent(user.id);
    if (staff) {
      const q = url.searchParams.get("reference") ?? "";
      if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(q))
        return new Response(null, { status: 400, headers });
      filter = "id=eq." + q;
    }
    const rows = await database(
      env,
      "bookings?" +
        filter +
        "&select=id,state,amount_satang,currency,snapshot,created_at,cancelled_at,stripe_payment_intent_id,supplier_status&order=created_at.desc&limit=100",
    );
    if (staff && rows.length) {
      const jobs = await database(
        env,
        "booking_outbox?booking_id=eq." +
          rows[0].id +
          "&select=attempts,delivered_at,last_error,next_attempt_at",
      );
      rows[0].delivery = jobs[0] ?? null;
    }
    for (const booking of rows) {
      booking.refunds = await database(env, 'booking_refunds?booking_id=eq.' + booking.id +
        '&select=id,amount_satang,currency,status,failure,created_at&order=created_at.asc');
      const cancellations = await database(env, 'booking_cancellations?booking_id=eq.' + booking.id +
        '&select=requested_at,approved_at,organizer,reason,terms_snapshot');
      booking.cancellation = cancellations[0] ?? null;
    }
    return Response.json(
      rows.map(({ stripe_payment_intent_id, ...b }) => ({
        ...b,
        paid_satang: stripe_payment_intent_id ? b.amount_satang : 0,
      })),
      { headers },
    );
  } catch {
    return new Response(null, { status: 503, headers });
  }
}

export function confirmationMessage(booking) {
  const s = booking.snapshot,
    th = s.locale === "th",
    locale = th ? "th" : "en";
  const title = s.tour?.[locale]?.title ?? "Siam";
  const amount = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: booking.currency,
  }).format(booking.amount_satang / 100);
  return {
    subject: s.deposit
      ? th ? "ได้รับเงินมัดจำแล้ว รอยืนยันที่นั่ง" : "Deposit received, seats being confirmed"
      : th ? "ยืนยันการจอง Siam" : "Siam booking confirmed",
    text: [
      s.deposit
        ? th
          ? `ได้รับเงินมัดจำแล้ว ทีมงานจะโทรยืนยันที่นั่งกับผู้จัดภายใน ${s.deposit.confirm_hours} ชั่วโมง หากที่นั่งเต็มจะคืนเงินมัดจำเต็มจำนวน`
          : `Deposit received. We will confirm seats with the operator by phone within ${s.deposit.confirm_hours} hours. If seats are unavailable, the deposit is refunded in full.`
        : th
          ? "ยืนยันการจองและรับชำระเงินแล้ว"
          : "Your booking is confirmed and payment received.",
      title,
      (th ? "หมายเลขการจอง: " : "Booking reference: ") + booking.id,
      (th ? "วันเดินทาง: " : "Travel date: ") + s.travel_date,
      (th ? "จุดรับ: " : "Pickup: ") + (s.pickup ?? ""),
      (th ? "ยอดชำระ: " : "Paid: ") + amount,
    ].join("\n"),
  };
}
export async function sendConfirmation(env, { id, email, booking }) {
  const message = confirmationMessage(booking);
  let endpoint,
    body,
    headers = { "Content-Type": "application/json" };
  if (env.SIAM_EMAIL_PROVIDER === "mailpit") {
    const base = new URL(env.SIAM_MAILPIT_URL);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
      throw new Error("Local mail transport required");
    endpoint = new URL("/api/v1/send", base);
    body = {
      From: { Email: env.SIAM_EMAIL_FROM },
      To: [{ Email: email }],
      Subject: message.subject,
      Text: message.text,
    };
  } else if (env.SIAM_EMAIL_PROVIDER === "resend") {
    endpoint = "https://api.resend.com/emails";
    headers = {
      ...headers,
      Authorization: "Bearer " + env.SIAM_EMAIL_API_KEY,
      "Idempotency-Key": "booking-confirmation/" + id,
    };
    body = { from: env.SIAM_EMAIL_FROM, to: [email], ...message };
  } else throw new Error("Mail transport unavailable");
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Mail transport unavailable");
}
export async function deliverConfirmations(env) {
  if (!env.SIAM_EMAIL_PROVIDER || !env.SIAM_EMAIL_FROM) return;
  const jobs = await database(env, "rpc/claim_booking_confirmations", {
    method: "POST",
    body: "{}",
  });
  for (const job of jobs) {
    let success = false,
      error = "delivery_failed";
    try {
      if (
        job.first_attempt_at &&
        Date.now() - Date.parse(job.first_attempt_at) > 23 * 3600000
      ) {
        error = "retry_window_expired";
        throw new Error("Delivery requires staff review");
      }
      let email = job.recipient_email;
      if (!email) {
        const response = await fetch(
          new URL(
            "/auth/v1/admin/users/" +
              encodeURIComponent(job.payload.customer_id),
            env.SIAM_SUPABASE_URL,
          ),
          {
            headers: {
              apikey:
                env.SIAM_SUPABASE_SECRET_KEY ||
                env.SIAM_SUPABASE_SERVICE_ROLE_KEY,
              Authorization:
                "Bearer " +
                (env.SIAM_SUPABASE_SECRET_KEY ||
                  env.SIAM_SUPABASE_SERVICE_ROLE_KEY),
            },
            signal: AbortSignal.timeout(15000),
          },
        );
        if (!response.ok) throw new Error("Recipient unavailable");
        const user = await response.json();
        if (!user.email) throw new Error("Recipient unavailable");
        email = await database(
          env,
          "rpc/prepare_booking_confirmation_recipient",
          {
            method: "POST",
            body: JSON.stringify({
              p_id: job.id,
              p_claim: job.claim_token,
              p_email: user.email,
            }),
          },
        );
        if (!email) throw new Error("Delivery claim expired");
      }
      await sendConfirmation(env, {
        id: job.id,
        email,
        booking: job.payload,
      });
      success = true;
    } catch {}
    await database(env, "rpc/finish_booking_confirmation", {
      method: "POST",
      body: JSON.stringify({
        p_id: job.id,
        p_claim: job.claim_token,
        p_success: success,
        p_error: success ? null : error,
      }),
    });
  }
}
