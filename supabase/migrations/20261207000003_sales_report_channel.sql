-- Checkout stores web bookings as channel 'direct'. Report every non-Messenger sale as 'web'
-- so the Admin channel filter (web | messenger) matches them.
create or replace view public.sales_report with (security_invoker=true) as
select b.snapshot->>'tour_id' as tour_id, b.departure_id,
  case when b.snapshot->>'channel' = 'messenger' then 'messenger' else 'web' end as channel, l.currency,
  coalesce(sum(l.amount_satang) filter(where l.kind='payment'),0) as payments_satang,
  coalesce(-sum(l.amount_satang) filter(where l.kind='refund'),0) as refunds_satang,
  coalesce(sum(l.amount_satang) filter(where l.kind in ('payment','refund')),0) as after_refunds_satang,
  coalesce(sum(l.fee_satang) filter(where l.kind in ('payment','refund')),0) as fees_satang,
  coalesce(sum(l.net_satang) filter(where l.kind in ('payment','refund')),0) as net_satang,
  count(distinct l.stripe_payout_id) filter(where l.stripe_payout_id is not null) as payout_count
from public.sales_ledger l join public.bookings b on b.id=l.booking_id
where l.kind in ('payment','refund')
group by b.snapshot->>'tour_id', b.departure_id, case when b.snapshot->>'channel' = 'messenger' then 'messenger' else 'web' end, l.currency;
