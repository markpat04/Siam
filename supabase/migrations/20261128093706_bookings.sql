create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null,
  request_key uuid not null,
  departure_id uuid not null references public.departures (id),
  adults integer not null,
  children integer not null,
  quantity integer not null,
  amount_satang bigint not null,
  currency text not null default 'thb',
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  hold_until timestamptz not null default now() + interval '30 minutes',
  state text not null default 'held' check (
    state in ('held', 'confirmed', 'expired', 'review')
  ),
  seats_reserved boolean not null default true,
  stripe_session_id text unique,
  stripe_payment_intent_id text unique,
  checkout_url text,
  checkout_request jsonb,
  last_checked_at timestamptz,
  unique (customer_id, request_key)
);

create table public.booking_alerts (
  booking_id uuid primary key references public.bookings (id),
  reason text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.booking_outbox (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id),
  kind text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  unique (booking_id, kind)
);

create table public.stripe_events (
  id text primary key,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  attempts integer not null default 0,
  attempted_at timestamptz,
  last_error text
);

alter table public.bookings enable row level security;

alter table public.booking_alerts enable row level security;

alter table public.booking_outbox enable row level security;

alter table public.stripe_events enable row level security;

revoke all on public.bookings,
public.booking_alerts,
public.booking_outbox,
public.stripe_events
from
  public,
  anon,
  authenticated;

grant all on public.bookings,
public.booking_alerts,
public.booking_outbox,
public.stripe_events to service_role;

grant
select
  on public.bookings,
  public.booking_alerts to authenticated;

create policy booking_owner on public.bookings for
select
  to authenticated using (
    customer_id = auth.uid ()
    or public.can_manage_tours ()
  );

create policy booking_alert_staff on public.booking_alerts for
select
  to authenticated using (public.can_manage_tours ());

create function public.hold_booking(
  p_customer uuid, p_key uuid, p_departure uuid,
  p_adults integer, p_children integer, p_locale text default 'en'
) returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
  departure public.departures;
  tour public.tours;
  total bigint;
  reserved_at timestamptz;
begin
  if p_locale is null or p_locale not in ('en', 'th') then
    raise exception 'Invalid locale';
  end if;
  if p_customer is null or p_key is null or p_adults is null or p_children is null
    or p_adults < 0 or p_children < 0
    or p_adults::bigint + p_children not between 1 and 10000 then
    raise exception 'Invalid passengers';
  end if;

  -- Serialize a durable key even when concurrent retries select different departures.
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text || p_key::text, 0));
  select * into booking from public.bookings
    where customer_id = p_customer and request_key = p_key;
  if found then
    if booking.departure_id <> p_departure or booking.adults <> p_adults
      or booking.children <> p_children or booking.snapshot->>'locale' <> p_locale then
      raise exception 'Request key reused with different selection';
    end if;
    return booking;
  end if;

  select * into departure from public.departures where id = p_departure for update;
  if not found then
    raise exception 'Departure unavailable';
  end if;
  select * into tour from public.tours where id = departure.tour_id;
  if tour.published is null or not departure.is_open
    or departure.travel_date < (now() at time zone 'Asia/Bangkok')::date
    or departure.capacity - departure.committed_seats < p_adults + p_children then
    raise exception 'Departure unavailable';
  end if;
  total := p_adults::bigint * departure.adult_satang + p_children::bigint * departure.child_satang;
  if total <= 0 then
    raise exception 'Payment amount must be positive';
  end if;

  update public.departures
    set committed_seats = committed_seats + p_adults + p_children
    where id = departure.id;
  reserved_at := clock_timestamp();
  insert into public.bookings(
    customer_id, request_key, departure_id, adults, children, quantity, amount_satang, created_at, hold_until, snapshot
  ) values (
    p_customer, p_key, departure.id, p_adults, p_children, p_adults + p_children, total, reserved_at, reserved_at + interval '30 minutes',
    jsonb_build_object(
      'tour_id', tour.id, 'tour_slug', tour.slug, 'tour', tour.published,
      'travel_date', departure.travel_date, 'adult_satang', departure.adult_satang,
      'child_satang', departure.child_satang, 'channel', 'direct', 'locale', p_locale,
      'terms_version', tour.revision, 'pickup', tour.published->p_locale->'pickup',
      'cancellation', tour.published->p_locale->'cancellation'
    )
  ) returning * into booking;
  return booking;
end;
$$;

create function public.prepare_checkout(p_booking uuid, p_request jsonb)
returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
begin
  select * into booking from public.bookings where id = p_booking for update;
  if booking.checkout_request is null then
    update public.bookings set checkout_request = p_request
      where id = booking.id returning * into booking;
  end if;
  return booking;
end;
$$;

create function public.attach_checkout(p_booking uuid, p_session text, p_url text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set stripe_session_id = p_session, checkout_url = p_url
    where id = p_booking and (stripe_session_id is null or stripe_session_id = p_session);
  if not found then
    raise exception 'Session conflict';
  end if;
end;
$$;

-- Only the Worker may call this transition, after retrieving and verifying Stripe.
create function public.settle_booking(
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
  if booking.state = 'confirmed' then
    return booking;
  end if;

  if p_outcome = 'paid' then
    if p_payment is null then
      raise exception 'Missing payment';
    end if;
    if not booking.seats_reserved then
      if departure.capacity - departure.committed_seats < booking.quantity then
        update public.bookings set state = 'review', stripe_session_id = p_session,
          stripe_payment_intent_id = p_payment where id = booking.id returning * into booking;
        insert into public.booking_alerts(booking_id, reason)
          values (booking.id, 'Paid after capacity was released; review or refund required')
          on conflict (booking_id) do update set reason = excluded.reason, resolved_at = null;
        return booking;
      end if;
      update public.departures set committed_seats = committed_seats + booking.quantity
        where id = departure.id;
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

revoke all on function public.hold_booking(uuid,uuid,uuid,integer,integer,text),
  public.prepare_checkout(uuid,jsonb), public.attach_checkout(uuid,text,text),
  public.settle_booking(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.hold_booking(uuid,uuid,uuid,integer,integer,text),
  public.prepare_checkout(uuid,jsonb), public.attach_checkout(uuid,text,text),
  public.settle_booking(uuid,text,text,text) to service_role;
