// Read-only staging diagnostics for Stripe sales reconciliation. Prints no customer data.
import { createClient } from '@supabase/supabase-js';

const env = process.env;
const db = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const out = async (label, query) => {
  const { data, error } = await query;
  console.log(label, JSON.stringify(error ?? data));
};
const refund = env.SIAM_DIAG_REFUND,
  proposal = env.SIAM_DIAG_BOOKING;
const { data: r } = await db
  .from('booking_refunds')
  .select('booking_id,status,stripe_refund_id,amount_satang')
  .eq('stripe_refund_id', refund);
const ids = [proposal, ...(r ?? []).map(x => x.booking_id)].filter(Boolean);
console.log('refund', JSON.stringify(r));
await out(
  'bookings',
  db
    .from('bookings')
    .select('id,state,amount_satang,currency,stripe_payment_intent_id,departure_id,snapshot->channel,snapshot->tour_id')
    .in('id', ids),
);
await out(
  'ledger',
  db.from('sales_ledger').select('booking_id,kind,amount_satang,fee_satang,net_satang').in('booking_id', ids),
);
await out(
  'discrepancies',
  db.from('sales_discrepancies').select('booking_id,reason,checked_at,resolved_at').in('booking_id', ids),
);
await out(
  'pending_count',
  db
    .from('sales_pending_bookings')
    .select('id', { count: 'exact', head: true })
    .then(x => ({ data: x.count, error: x.error })),
);
await out(
  'pending_head',
  db
    .from('sales_pending_bookings')
    .select('id,checked_at')
    .order('checked_at', { ascending: true, nullsFirst: true })
    .limit(8),
);
await out('open_discrepancies', db.from('sales_discrepancies').select('reason').is('resolved_at', null).limit(20));
await out('payouts', db.from('sales_payouts').select('stripe_payout_id,status').limit(5));
