-- Stripe balance transactions are the accounting source; booking snapshots supply dimensions.
create table public.sales_ledger (
  stripe_balance_transaction_id text primary key,
  booking_id uuid references public.bookings(id),
  stripe_payout_id text,
  kind text not null check (kind in ('payment','refund','payout')),
  amount_satang bigint not null,
  fee_satang bigint not null,
  net_satang bigint not null,
  currency text not null,
  occurred_at timestamptz not null,
  reconciled_at timestamptz not null default now(),
  check (net_satang = amount_satang - fee_satang)
);
create index sales_ledger_booking on public.sales_ledger(booking_id);
create table public.sales_payouts (
  stripe_payout_id text primary key,
  amount_satang bigint not null,
  currency text not null,
  status text not null,
  arrival_at timestamptz not null,
  reconciled_at timestamptz not null default now()
);
create table public.sales_discrepancies (
  booking_id uuid primary key references public.bookings(id),
  reason text not null,
  checked_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.sales_ledger enable row level security;
alter table public.sales_payouts enable row level security;
alter table public.sales_discrepancies enable row level security;
revoke all on public.sales_ledger, public.sales_payouts, public.sales_discrepancies from public, anon, authenticated;
grant all on public.sales_ledger, public.sales_payouts, public.sales_discrepancies to service_role;
grant select on public.sales_ledger, public.sales_payouts, public.sales_discrepancies to authenticated;
create policy sales_staff on public.sales_ledger for select to authenticated using (public.can_manage_tours());
create policy sales_payouts_staff on public.sales_payouts for select to authenticated using (public.can_manage_tours());
create policy sales_discrepancies_staff on public.sales_discrepancies for select to authenticated using (public.can_manage_tours());
create view public.sales_report with (security_invoker=true) as
select b.snapshot->>'tour_id' as tour_id, b.departure_id,
  coalesce(b.snapshot->>'channel','web') as channel, l.currency,
  coalesce(sum(l.amount_satang) filter(where l.kind='payment'),0) as payments_satang,
  coalesce(-sum(l.amount_satang) filter(where l.kind='refund'),0) as refunds_satang,
  coalesce(sum(l.amount_satang) filter(where l.kind in ('payment','refund')),0) as after_refunds_satang,
  coalesce(sum(l.fee_satang) filter(where l.kind in ('payment','refund')),0) as fees_satang,
  coalesce(sum(l.net_satang) filter(where l.kind in ('payment','refund')),0) as net_satang,
  count(distinct l.stripe_payout_id) filter(where l.stripe_payout_id is not null) as payout_count
from public.sales_ledger l join public.bookings b on b.id=l.booking_id
where l.kind in ('payment','refund')
group by b.snapshot->>'tour_id', b.departure_id, coalesce(b.snapshot->>'channel','web'), l.currency;
revoke all on public.sales_report from public, anon;
grant select on public.sales_report to authenticated, service_role;
