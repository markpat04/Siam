import { database, stripe } from './checkout.mjs';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
export const SALES_BATCH = 4;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

async function put(env, path, value) {
  return database(env, path, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(value),
  });
}

export function ledgerEntry(transaction, kind, bookingId, payoutId = null) {
  if (
    !transaction?.id ||
    !Number.isSafeInteger(transaction.amount) ||
    !Number.isSafeInteger(transaction.fee) ||
    transaction.net !== transaction.amount - transaction.fee ||
    transaction.currency !== 'thb'
  )
    throw new Error('Invalid Stripe balance transaction');
  return {
    stripe_balance_transaction_id: transaction.id,
    booking_id: bookingId,
    stripe_payout_id: payoutId,
    kind,
    amount_satang: transaction.amount,
    fee_satang: transaction.fee,
    net_satang: transaction.net,
    currency: transaction.currency,
    occurred_at: new Date(transaction.created * 1000).toISOString(),
  };
}

async function transaction(env, id, kind, bookingId) {
  const t = await stripe(env, `balance_transactions/${encodeURIComponent(id)}`);
  if (t.id !== id) throw new Error('Stripe balance transaction mismatch');
  await put(
    env,
    'sales_ledger?on_conflict=stripe_balance_transaction_id',
    ledgerEntry(t, kind, bookingId, t.payout || null),
  );
}

async function discrepancy(env, bookingId, reason) {
  await put(env, 'sales_discrepancies?on_conflict=booking_id', {
    booking_id: bookingId,
    reason,
    checked_at: new Date().toISOString(),
    resolved_at: null,
  });
}

export async function reconcileSale(env, booking) {
  const id = booking.id;
  try {
    if (!booking.stripe_payment_intent_id) return;
    const intent = await stripe(env, `payment_intents/${encodeURIComponent(booking.stripe_payment_intent_id)}`);
    if (
      intent.id !== booking.stripe_payment_intent_id ||
      intent.currency !== booking.currency ||
      intent.amount_received !== booking.amount_satang ||
      intent.status !== 'succeeded'
    ) {
      throw new Error('PaymentIntent differs from booking');
    }
    const chargeId = typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id;
    if (!chargeId) throw new Error('Payment charge missing');
    const charge = await stripe(env, `charges/${encodeURIComponent(chargeId)}`);
    if (
      charge.payment_intent !== intent.id ||
      charge.amount !== booking.amount_satang ||
      charge.paid !== true ||
      !charge.balance_transaction
    )
      throw new Error('Charge differs from booking');
    await transaction(env, charge.balance_transaction, 'payment', id);
    const refunds = await database(
      env,
      `booking_refunds?select=stripe_refund_id,amount_satang,status&booking_id=eq.${id}&status=eq.succeeded`,
    );
    for (const refund of refunds) {
      if (!refund.stripe_refund_id) throw new Error('Succeeded refund missing Stripe ID');
      const remote = await stripe(env, `refunds/${encodeURIComponent(refund.stripe_refund_id)}`);
      if (
        remote.payment_intent !== intent.id ||
        remote.amount !== refund.amount_satang ||
        remote.status !== 'succeeded' ||
        !remote.balance_transaction
      )
        throw new Error('Refund differs from booking');
      await transaction(env, remote.balance_transaction, 'refund', id);
    }
    await database(env, `sales_discrepancies?booking_id=eq.${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ resolved_at: new Date().toISOString() }),
    });
  } catch (error) {
    await discrepancy(env, id, error.message);
    throw error;
  }
}

export async function reconcileSales(env) {
  if (
    !env.SIAM_SUPABASE_URL ||
    !(env.SIAM_SUPABASE_SECRET_KEY || env.SIAM_SUPABASE_SERVICE_ROLE_KEY) ||
    !(env.STRIPE_SECRET_KEY || env.SIAM_STRIPE_SECRET_KEY)
  )
    return;
  // Only unreconciled bookings, a few per run: each costs ~6 subrequests and Workers cap them per invocation.
  const bookings = await database(
    env,
    `sales_pending_bookings?select=id,amount_satang,currency,stripe_payment_intent_id&order=checked_at.asc.nullsfirst,id.asc&limit=${SALES_BATCH}`,
  );
  for (const booking of bookings) await reconcileSale(env, booking).catch(() => {});
  // Recent payouts only; one unsettled payout per run. Settled payouts never change their lines.
  const payouts = await stripe(env, 'payouts?limit=10');
  const known = new Map(
    (await database(env, 'sales_payouts?select=stripe_payout_id,status&order=arrival_at.desc&limit=100')).map(p => [
      p.stripe_payout_id,
      p.status,
    ]),
  );
  const payout = (payouts.data ?? []).find(
    p =>
      p.currency === 'thb' &&
      Number.isSafeInteger(p.amount) &&
      !(known.get(p.id) === p.status && ['paid', 'failed', 'canceled'].includes(p.status)),
  );
  if (!payout) return;
  let lineAfter;
  do {
    const lines = await stripe(
      env,
      `balance_transactions?payout=${encodeURIComponent(payout.id)}&limit=100${lineAfter ? `&starting_after=${encodeURIComponent(lineAfter)}` : ''}`,
    );
    const ids = (lines.data ?? [])
      .filter(line => line.type === 'charge' || line.type === 'refund')
      .map(line => line.id);
    if (ids.length)
      await database(env, `sales_ledger?stripe_balance_transaction_id=in.(${ids.map(encodeURIComponent).join(',')})`, {
        method: 'PATCH',
        body: JSON.stringify({ stripe_payout_id: payout.id }),
      });
    lineAfter = lines.has_more ? lines.data.at(-1)?.id : undefined;
    if (lines.has_more && !lineAfter) throw new Error('Stripe payout pagination incomplete');
  } while (lineAfter);
  // Recorded last, so an interrupted run retries this payout.
  await put(env, 'sales_payouts?on_conflict=stripe_payout_id', {
    stripe_payout_id: payout.id,
    amount_satang: payout.amount,
    currency: payout.currency,
    status: payout.status,
    arrival_at: new Date(payout.arrival_date * 1000).toISOString(),
  });
}

export async function salesRoute(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/admin/sales') return null;
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return new Response(null, { status: 401, headers });
  if (!env.SIAM_SUPABASE_URL || !env.SIAM_SUPABASE_PUBLISHABLE_KEY) return new Response(null, { status: 503, headers });
  const tour = url.searchParams.get('tour');
  const departure = url.searchParams.get('departure');
  const channel = url.searchParams.get('channel');
  if (
    (tour && !uuid.test(tour)) ||
    (departure && departure !== 'private' && !uuid.test(departure)) ||
    (channel && !['web', 'messenger'].includes(channel))
  )
    return new Response(null, { status: 400, headers });
  try {
    const access = await fetch(new URL('/rest/v1/rpc/can_manage_tours', env.SIAM_SUPABASE_URL), {
      method: 'POST',
      headers: { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!access.ok || (await access.json()) !== true)
      return new Response(null, { status: access.status >= 500 ? 502 : 403, headers });
    const query = new URLSearchParams({ select: '*', order: 'tour_id.asc' });
    if (tour) query.set('tour_id', `eq.${tour}`);
    if (departure) query.set('departure_id', departure === 'private' ? 'is.null' : `eq.${departure}`);
    if (channel) query.set('channel', `eq.${channel}`);
    const base = new URL('/rest/v1/', env.SIAM_SUPABASE_URL);
    const authHeaders = { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization };
    const [report, alerts, payouts] = await Promise.all([
      fetch(new URL(`sales_report?${query}`, base), { headers: authHeaders }),
      fetch(
        new URL(
          'sales_discrepancies?select=booking_id,reason,checked_at&resolved_at=is.null&order=checked_at.desc&limit=100',
          base,
        ),
        { headers: authHeaders },
      ),
      fetch(
        new URL(
          'sales_payouts?select=stripe_payout_id,amount_satang,currency,status,arrival_at&order=arrival_at.desc&limit=100',
          base,
        ),
        { headers: authHeaders },
      ),
    ]);
    if (!report.ok || !alerts.ok || !payouts.ok) return new Response(null, { status: 502, headers });
    return Response.json(
      { rows: await report.json(), discrepancies: await alerts.json(), payouts: await payouts.json() },
      { headers },
    );
  } catch {
    return new Response(null, { status: 502, headers });
  }
}
