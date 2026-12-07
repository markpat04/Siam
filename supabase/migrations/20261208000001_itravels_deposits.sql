-- iTravels deposits: the customer pays a deposit now, staff confirm seats with iTravels by phone,
-- then either send a balance proposal or refund the deposit in full.
-- A deposit booking has no Siam departure (seats live at iTravels), so it never touches inventory.
alter table public.bookings
  add column supplier_status text check (supplier_status in (
    'awaiting_supplier_confirmation', 'supplier_confirmed', 'supplier_unavailable')),
  add column supplier_note text,
  add column supplier_updated_at timestamptz,
  add column supplier_updated_by uuid;

create index bookings_supplier_awaiting on public.bookings (created_at)
  where supplier_status = 'awaiting_supplier_confirmation';

-- Only the Worker calls this, with a deposit it priced from the deployed iTravels catalog.
create function public.hold_itravels_deposit(
  p_customer uuid, p_key uuid, p_adults integer, p_locale text, p_amount bigint, p_snapshot jsonb
) returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
  reserved_at timestamptz;
begin
  if p_locale is null or p_locale not in ('en', 'th') then
    raise exception 'Invalid locale';
  end if;
  if p_customer is null or p_key is null or p_adults is null or p_adults not between 1 and 20 then
    raise exception 'Invalid passengers';
  end if;
  if p_amount is null or p_amount <= 0 or p_snapshot is null
    or p_snapshot->'deposit'->>'tour_code' is null or p_snapshot->'deposit'->>'period_code' is null
    or (p_snapshot->'deposit'->>'deposit_satang')::bigint is distinct from p_amount then
    raise exception 'Invalid deposit';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text || p_key::text, 0));
  select * into booking from public.bookings where customer_id = p_customer and request_key = p_key;
  if found then
    if booking.adults <> p_adults or booking.snapshot->>'locale' <> p_locale
      or booking.snapshot->'deposit'->>'tour_code' is distinct from p_snapshot->'deposit'->>'tour_code'
      or booking.snapshot->'deposit'->>'period_code' is distinct from p_snapshot->'deposit'->>'period_code' then
      raise exception 'Request key reused with different selection';
    end if;
    return booking;
  end if;
  reserved_at := clock_timestamp();
  insert into public.bookings(
    customer_id, request_key, departure_id, adults, children, quantity, amount_satang,
    created_at, hold_until, seats_reserved, supplier_status, snapshot
  ) values (
    p_customer, p_key, null, p_adults, 0, p_adults, p_amount,
    reserved_at, reserved_at + interval '30 minutes', false, 'awaiting_supplier_confirmation',
    p_snapshot || jsonb_build_object('channel', 'itravels_deposit', 'locale', p_locale)
  ) returning * into booking;
  return booking;
end;
$$;

-- Staff record that iTravels confirmed the seats by phone. The balance is then sent as a proposal.
create function public.confirm_itravels_deposit(p_booking uuid, p_note text)
returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
begin
  if not public.can_manage_tours() then
    raise exception 'MFA staff required';
  end if;
  if p_note is null or length(trim(p_note)) not between 1 and 500 then
    raise exception 'Phone confirmation note required';
  end if;
  select * into booking from public.bookings where id = p_booking for update;
  if booking.id is null or booking.supplier_status is null then
    raise exception 'Deposit booking required';
  end if;
  if booking.supplier_status = 'supplier_confirmed' then
    return booking;
  end if;
  if booking.supplier_status <> 'awaiting_supplier_confirmation' or booking.state <> 'confirmed'
    or booking.stripe_payment_intent_id is null or booking.cancelled_at is not null then
    raise exception 'Paid deposit awaiting confirmation required';
  end if;
  update public.bookings set supplier_status = 'supplier_confirmed', supplier_note = trim(p_note),
    supplier_updated_at = now(), supplier_updated_by = auth.uid()
    where id = booking.id returning * into booking;
  return booking;
end;
$$;

-- Seats unavailable at iTravels: cancel and reserve a full refund of the deposit in one transaction.
-- The Worker then submits the reserved refund to Stripe (refunds worker), retried by the scheduler.
create function public.mark_itravels_deposit_unavailable(p_booking uuid, p_key uuid, p_reason text)
returns public.booking_refunds
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
begin
  if not public.can_refund_bookings() then
    raise exception 'Refund authority and MFA required';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then
    raise exception 'Invalid approval';
  end if;
  select * into booking from public.bookings where id = p_booking for update;
  if booking.id is null or booking.supplier_status is null then
    raise exception 'Deposit booking required';
  end if;
  if booking.supplier_status = 'supplier_confirmed' or booking.stripe_payment_intent_id is null then
    raise exception 'Paid deposit awaiting confirmation required';
  end if;
  if booking.supplier_status <> 'supplier_unavailable' then
    update public.bookings set supplier_status = 'supplier_unavailable', supplier_note = trim(p_reason),
      supplier_updated_at = now(), supplier_updated_by = auth.uid()
      where id = booking.id;
  end if;
  return public.approve_booking_refund(p_booking, p_key, null, true, p_reason);
end;
$$;

revoke all on function public.hold_itravels_deposit(uuid,uuid,integer,text,bigint,jsonb),
  public.confirm_itravels_deposit(uuid,text),
  public.mark_itravels_deposit_unavailable(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hold_itravels_deposit(uuid,uuid,integer,text,bigint,jsonb) to service_role;
grant execute on function public.confirm_itravels_deposit(uuid,text),
  public.mark_itravels_deposit_unavailable(uuid,uuid,text) to authenticated;
