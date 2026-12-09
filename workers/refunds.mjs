import { database, stripe } from './checkout.mjs';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const rpc = (env, name, body) => database(env, `rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });

export async function refundRoute(request, env) {
  const path = new URL(request.url).pathname;
  const match = path.match(/^\/api\/(admin\/)?bookings\/([\da-f-]{36})\/(cancellation|refunds|unavailable)$/i);
  if (!match) return null;
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return new Response(null, { status: 401, headers });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers });
  try {
    const input = await request.json();
    const staff = Boolean(match[1]);
    const unavailable = match[3] === 'unavailable';
    if ((!staff && match[3] !== 'cancellation') || (staff && match[3] === 'cancellation'))
      return new Response(null, { status: 404, headers });
    if (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 2000)
      return new Response(null, { status: 400, headers });
    if (
      staff &&
      (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(input.request_key ?? '') ||
        (input.amount_satang != null && (!Number.isSafeInteger(input.amount_satang) || input.amount_satang <= 0)) ||
        (!unavailable && typeof input.organizer !== 'boolean'))
    )
      return new Response(null, { status: 400, headers });
    // User JWT is forwarded to the database: owner, permission and MFA are checked there.
    // iTravels seats unavailable: one transaction marks the deposit and reserves its full refund.
    const name = unavailable
      ? 'mark_itravels_deposit_unavailable'
      : staff
        ? 'approve_booking_refund'
        : 'request_booking_cancellation';
    const response = await fetch(new URL(`/rest/v1/rpc/${name}`, env.SIAM_SUPABASE_URL), {
      method: 'POST',
      headers: { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(
        unavailable
          ? { p_booking: match[2], p_key: input.request_key, p_reason: input.reason.trim() }
          : staff
            ? {
                p_booking: match[2],
                p_key: input.request_key,
                p_amount: input.amount_satang ?? null,
                p_organizer: input.organizer,
                p_reason: input.reason.trim(),
              }
            : { p_booking: match[2], p_reason: input.reason.trim() },
      ),
    });
    if (!response.ok) return new Response(null, { status: response.status >= 500 ? 503 : 403, headers });
    const result = await response.json();
    if (staff) {
      // A durable reservation exists before the Stripe network call. Ambiguous failures retry it.
      try {
        await submitRefund(env, result);
      } catch {}
    }
    return Response.json({ accepted: true, reference: result.id }, { status: 202, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}

export async function submitRefund(env, refund) {
  if (refund.status !== 'reserved') return;
  // Stripe idempotency expires after 24 hours; ambiguous old requests require staff reconciliation.
  if (Date.now() - Date.parse(refund.created_at) > 23 * 3600000) {
    await rpc(env, 'flag_refund_review', { p_refund: refund.id });
    return;
  }
  const value = await stripe(
    env,
    'refunds',
    {
      payment_intent: refund.payment_intent_id,
      amount: String(refund.amount_satang),
      'metadata[siam_refund_id]': refund.id,
      'metadata[booking_id]': refund.booking_id,
    },
    `siam-refund/${refund.id}`,
  );
  await reconcileRefundObject(env, value);
}

export async function reconcileRefundObject(env, value) {
  if (!value || typeof value.id !== 'string' || !value.id.startsWith('re_')) throw new Error('Invalid refund');
  // Read authoritative current Stripe status, never trust a reordered event payload.
  const refund = await stripe(env, `refunds/${encodeURIComponent(value.id)}`);
  await rpc(env, 'settle_booking_refund', {
    p_stripe_id: refund.id,
    p_payment: typeof refund.payment_intent === 'string' ? refund.payment_intent : null,
    p_amount: refund.amount,
    p_currency: refund.currency,
    p_status: refund.status,
    p_reference: refund.metadata?.siam_refund_id ?? null,
    p_failure: refund.failure_reason ?? null,
  });
}

export async function reconcileRefundEvent(env, event) {
  if (event.type.startsWith('refund.') || event.type === 'charge.refund.updated') {
    await reconcileRefundObject(env, event.data.object);
  } else if (event.type === 'charge.refunded') {
    // List all refunds, including Dashboard-originated and older partial refunds.
    let after;
    do {
      const query = new URLSearchParams({ charge: event.data.object.id, limit: '100' });
      if (after) query.set('starting_after', after);
      const page = await stripe(env, `refunds?${query}`);
      for (const refund of page.data) await reconcileRefundObject(env, refund);
      after = page.has_more ? page.data.at(-1)?.id : null;
    } while (after);
  }
}

export async function reconcileRefunds(env) {
  if (!env.SIAM_SUPABASE_URL) return;
  const refunds = await database(
    env,
    'booking_refunds?status=in.(reserved,pending,requires_action)&order=created_at.asc&limit=100',
  );
  for (const refund of refunds) {
    try {
      if (refund.stripe_refund_id) await reconcileRefundObject(env, { id: refund.stripe_refund_id });
      else await submitRefund(env, refund);
    } catch {}
  }
}
