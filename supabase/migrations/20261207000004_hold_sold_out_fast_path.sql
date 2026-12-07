-- Issue #13: 1,000 simultaneous checkouts on one departure queued on its row lock.
create or replace function public.hold_booking(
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

  -- Peak load: once a departure is full, refuse without queueing on its row lock.
  -- Only an optimistic early exit; the locked check below still decides every sale.
  if exists (select 1 from public.departures
      where id = p_departure and capacity - committed_seats < p_adults::bigint + p_children) then
    raise exception 'Departure unavailable';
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
