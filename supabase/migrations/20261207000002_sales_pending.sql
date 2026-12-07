-- Bookings whose Stripe money is not fully in the ledger yet. The minute cron reconciles
-- only these, oldest check first, so its outbound requests stay bounded as bookings grow.
create view public.sales_pending_bookings with (security_invoker=true) as
select b.id, b.amount_satang, b.currency, b.stripe_payment_intent_id, d.checked_at
from public.bookings b
left join public.sales_discrepancies d on d.booking_id = b.id
where b.stripe_payment_intent_id is not null
  and (
    (d.booking_id is not null and d.resolved_at is null)
    or not exists (select 1 from public.sales_ledger l where l.booking_id = b.id and l.kind = 'payment')
    or (select count(*) from public.booking_refunds r where r.booking_id = b.id and r.status = 'succeeded')
       > (select count(*) from public.sales_ledger l where l.booking_id = b.id and l.kind = 'refund')
  );
revoke all on public.sales_pending_bookings from public, anon, authenticated;
grant select on public.sales_pending_bookings to service_role;
