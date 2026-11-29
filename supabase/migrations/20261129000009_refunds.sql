-- Cancellation lifecycle is independent of the Stripe settlement lifecycle.
alter table public.bookings add column cancelled_at timestamptz;
create table public.booking_cancellations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id),
  requested_by uuid not null,
  reason text not null,
  terms_snapshot jsonb not null,
  requested_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  organizer boolean not null default false
);
create table public.booking_refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  request_key uuid unique,
  payment_intent_id text not null,
  stripe_refund_id text unique,
  amount_satang bigint not null check(amount_satang > 0),
  currency text not null,
  status text not null check(status in ('reserved','review','pending','requires_action','succeeded','failed','canceled')),
  reason text not null,
  organizer boolean not null default false,
  approved_by uuid,
  terms_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  failure text
);
create table public.refund_audit (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings(id),
  refund_id uuid references public.booking_refunds(id),
  kind text not null,
  actor uuid,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create function public.can_refund_bookings() returns boolean
language sql stable set search_path='' as $$
 select coalesce(auth.uid() is not null and auth.jwt()->>'aal'='aal2'
  and auth.jwt()->'app_metadata'->>'siam_role'='staff'
  and auth.jwt()->'app_metadata'->>'siam_refund'='true',false)
$$;
revoke all on function public.can_refund_bookings() from public;
grant execute on function public.can_refund_bookings() to authenticated, service_role;

create function public.request_booking_cancellation(p_booking uuid,p_reason text)
returns public.booking_cancellations language plpgsql security definer set search_path='' as $$
declare b public.bookings; c public.booking_cancellations;
begin
 select * into b from public.bookings where id=p_booking for update;
 if b.id is null or auth.uid() is null or b.customer_id<>auth.uid()
  or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Owner required'; end if;
 if b.stripe_payment_intent_id is null then raise exception 'Paid booking required'; end if;
 if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'Reason required'; end if;
 insert into public.booking_cancellations(booking_id,requested_by,reason,terms_snapshot)
 values(b.id,auth.uid(),trim(p_reason),b.snapshot)
 on conflict(booking_id) do nothing;
 select * into c from public.booking_cancellations where booking_id=b.id;
 return c;
end $$;

create function public.approve_booking_refund(p_booking uuid,p_key uuid,p_amount bigint,p_organizer boolean,p_reason text)
returns public.booking_refunds language plpgsql security definer set search_path='' as $$
declare b public.bookings; r public.booking_refunds; remaining bigint; amount bigint;
begin
 if not public.can_refund_bookings() then raise exception 'Refund authority and MFA required'; end if;
 if p_key is null or p_organizer is null or p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'Invalid approval'; end if;
 -- Match inventory settlement's departure -> booking lock order, including private proposals.
 perform 1 from public.departures d join public.bookings target on target.departure_id=d.id where target.id=p_booking for update of d;
 select * into b from public.bookings where id=p_booking for update;
 if b.id is null or b.stripe_payment_intent_id is null then raise exception 'Paid booking required'; end if;
 select * into r from public.booking_refunds where request_key=p_key;
 if r.id is not null then
  if r.booking_id<>p_booking or (p_amount is not null and r.amount_satang<>p_amount)
   or r.organizer<>p_organizer or r.reason<>trim(p_reason) then raise exception 'Request key conflict'; end if;
  return r;
 end if;
 select b.amount_satang-coalesce(sum(amount_satang),0) into remaining from public.booking_refunds
 where booking_id=b.id and status not in ('failed','canceled');
 amount:=coalesce(p_amount,case when p_organizer then remaining end);
 if amount is null or amount<=0 or amount>remaining then raise exception 'Refund exceeds available payment'; end if;
 insert into public.booking_cancellations(booking_id,requested_by,reason,terms_snapshot,approved_by,approved_at,organizer)
 values(b.id,auth.uid(),trim(p_reason),b.snapshot,auth.uid(),now(),p_organizer)
 on conflict(booking_id) do update set approved_by=excluded.approved_by,approved_at=excluded.approved_at,organizer=excluded.organizer;
 if b.cancelled_at is null then
  if b.seats_reserved and b.departure_id is not null then
   update public.departures set committed_seats=committed_seats-b.quantity where id=b.departure_id;
  end if;
  update public.bookings set cancelled_at=now(),seats_reserved=false where id=b.id;
 end if;
 insert into public.booking_refunds(booking_id,request_key,payment_intent_id,amount_satang,currency,status,reason,organizer,approved_by,terms_snapshot)
 values(b.id,p_key,b.stripe_payment_intent_id,amount,b.currency,'reserved',trim(p_reason),p_organizer,auth.uid(),b.snapshot) returning * into r;
 insert into public.refund_audit(booking_id,refund_id,kind,actor,payload)
 values(b.id,r.id,'refund.approved',auth.uid(),to_jsonb(r));
 return r;
end $$;

create function public.settle_booking_refund(p_stripe_id text,p_payment text,p_amount bigint,p_currency text,p_status text,p_reference uuid,p_failure text)
returns public.booking_refunds language plpgsql security definer set search_path='' as $$
declare b public.bookings; r public.booking_refunds; prior text;
begin
 if p_stripe_id is null or p_stripe_id not like 're\_%' or p_status not in ('pending','requires_action','succeeded','failed','canceled') then raise exception 'Invalid Stripe refund'; end if;
 select * into b from public.bookings where stripe_payment_intent_id=p_payment for update;
 if b.id is null then raise exception 'Unmatched Stripe refund'; end if;
 if b.currency<>p_currency or p_amount is null or p_amount<=0 then raise exception 'Refund payment mismatch'; end if;
 select * into r from public.booking_refunds where stripe_refund_id=p_stripe_id for update;
 if r.id is null and p_reference is not null then
  select * into r from public.booking_refunds where id=p_reference for update;
  if r.id is null then raise exception 'Unknown refund reservation'; end if;
 end if;
 if r.id is not null then
  if r.booking_id<>b.id or r.amount_satang<>p_amount or r.currency<>p_currency
   or (r.stripe_refund_id is not null and r.stripe_refund_id<>p_stripe_id) then raise exception 'Refund identity mismatch'; end if;
  prior:=r.status;
  -- Terminal states cannot be regressed by concurrent stale reads.
  if prior in ('succeeded','failed','canceled') then return r; end if;
  update public.booking_refunds set stripe_refund_id=p_stripe_id,status=p_status,
   failure=left(p_failure,100),updated_at=now() where id=r.id returning * into r;
 else
  insert into public.booking_refunds(booking_id,payment_intent_id,stripe_refund_id,amount_satang,currency,status,reason,terms_snapshot)
  values(b.id,p_payment,p_stripe_id,p_amount,p_currency,p_status,'Stripe Dashboard',b.snapshot) returning * into r;
 end if;
 if prior is distinct from p_status then
  insert into public.refund_audit(booking_id,refund_id,kind,payload)
  values(b.id,r.id,'refund.'||p_status,to_jsonb(r));
 end if;
 if p_status in ('failed','canceled') then
  insert into public.booking_alerts(booking_id,reason) values(b.id,'Refund failed; staff review required')
  on conflict(booking_id) do update set reason=excluded.reason,resolved_at=null;
 end if;
 return r;
end $$;

create function public.flag_refund_review(p_refund uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.booking_refunds set status='review',updated_at=now() where id=p_refund and status='reserved';
 insert into public.booking_alerts(booking_id,reason)
 select booking_id,'Ambiguous refund exceeds retry window; reconcile Stripe before retrying' from public.booking_refunds where id=p_refund
 on conflict(booking_id) do update set reason=excluded.reason,resolved_at=null;
end $$;

alter table public.booking_cancellations enable row level security;
alter table public.booking_refunds enable row level security;
alter table public.refund_audit enable row level security;
revoke all on public.booking_cancellations,public.booking_refunds,public.refund_audit from public,anon,authenticated;
grant all on public.booking_cancellations,public.booking_refunds,public.refund_audit to service_role;
grant select on public.booking_cancellations,public.booking_refunds,public.refund_audit to authenticated;
create policy cancellation_read on public.booking_cancellations for select to authenticated using(
 public.can_manage_tours() or public.can_refund_bookings() or exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=auth.uid()));
create policy refund_read on public.booking_refunds for select to authenticated using(
 public.can_manage_tours() or public.can_refund_bookings() or exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=auth.uid()));
create policy refund_audit_read on public.refund_audit for select to authenticated using(public.can_manage_tours() or public.can_refund_bookings());
revoke all on function public.request_booking_cancellation(uuid,text),public.approve_booking_refund(uuid,uuid,bigint,boolean,text),
 public.settle_booking_refund(text,text,bigint,text,text,uuid,text),public.flag_refund_review(uuid) from public,anon,authenticated;
grant execute on function public.request_booking_cancellation(uuid,text),public.approve_booking_refund(uuid,uuid,bigint,boolean,text) to authenticated;
grant execute on function public.settle_booking_refund(text,text,bigint,text,text,uuid,text),public.flag_refund_review(uuid) to service_role;

create or replace function public.settle_booking(
  p_booking uuid, p_session text, p_payment text, p_outcome text
) returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
  departure public.departures;
begin
  -- All inventory transitions lock departure before booking to avoid deadlocks.
  select d.* into departure from public.departures d
    join public.bookings b on b.departure_id = d.id
    where b.id = p_booking for update of d;
  select * into booking from public.bookings where id = p_booking for update;
  if booking.id is null then
    raise exception 'Unknown booking';
  end if;
  if booking.stripe_session_id is not null and booking.stripe_session_id <> p_session then
    raise exception 'Session conflict';
  end if;
  if booking.cancelled_at is not null then
    return booking;
  end if;
  if booking.state = 'confirmed' then
    return booking;
  end if;

  if p_outcome = 'paid' then
    if p_payment is null then
      raise exception 'Missing payment';
    end if;
    if not booking.seats_reserved then
      if booking.departure_id is not null and departure.capacity - departure.committed_seats < booking.quantity then
        update public.bookings set state = 'review', stripe_session_id = p_session,
          stripe_payment_intent_id = p_payment where id = booking.id returning * into booking;
        insert into public.booking_alerts(booking_id, reason)
          values (booking.id, 'Paid after capacity was released; review or refund required')
          on conflict (booking_id) do update set reason = excluded.reason, resolved_at = null;
        return booking;
      end if;
      if booking.departure_id is not null then
        update public.departures set committed_seats = committed_seats + booking.quantity
          where id = departure.id;
      end if;
    end if;
    update public.bookings set state = 'confirmed', seats_reserved = true,
      stripe_session_id = p_session, stripe_payment_intent_id = p_payment
      where id = booking.id returning * into booking;
    update public.booking_alerts set resolved_at = now() where booking_id = booking.id;
    insert into public.booking_outbox(booking_id, kind, payload)
      values (booking.id, 'booking.confirmed', to_jsonb(booking)) on conflict do nothing;
  elsif p_outcome = 'expired' and booking.state = 'held' then
    if booking.seats_reserved then
      update public.departures set committed_seats = committed_seats - booking.quantity
        where id = departure.id;
    end if;
    update public.bookings set state = 'expired', seats_reserved = false,
      stripe_session_id = p_session where id = booking.id returning * into booking;
  elsif p_outcome = 'mismatch' then
    insert into public.booking_alerts(booking_id, reason)
      values (booking.id, 'Stripe session verification mismatch; inventory retained')
      on conflict (booking_id) do update set reason = excluded.reason, resolved_at = null;
  end if;
  return booking;
end;
$$;


create or replace function public.claim_booking_confirmations() returns setof public.booking_outbox
language sql security definer set search_path='' as $$
 update public.booking_outbox set attempts=attempts+1,
 first_attempt_at=coalesce(first_attempt_at,now()), claim_token=gen_random_uuid(), leased_until=now()+interval '5 minutes'
 where id in (select id from public.booking_outbox
 where exists(select 1 from public.bookings b where b.id=booking_id and b.cancelled_at is null)
 and kind='booking.confirmed' and delivered_at is null and next_attempt_at<=now()
 and (leased_until is null or leased_until<now()) and attempts<12
 order by next_attempt_at for update skip locked limit 10)
 returning *;
$$;
create or replace function public.resend_booking_confirmation(p_booking uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.bookings where id=p_booking and state='confirmed' and cancelled_at is null for update;
 if not found then return false; end if;
 insert into public.booking_outbox(booking_id,kind,payload)
 select id,'booking.confirmed',to_jsonb(b) from public.bookings b where id=p_booking
 on conflict(booking_id,kind) do update set id=gen_random_uuid(),payload=excluded.payload,delivered_at=null,
 recipient_email=null,attempts=0,next_attempt_at=now(),first_attempt_at=null,claim_token=null,leased_until=null,last_error=null
 where public.booking_outbox.delivered_at is not null or (public.booking_outbox.attempts>=12 and (public.booking_outbox.leased_until is null or public.booking_outbox.leased_until<now()));
 return true;
end;
$$;
