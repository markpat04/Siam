alter table public.bookings alter column departure_id drop not null;
create table public.proposals (
 id uuid primary key default gen_random_uuid(), recipient_email text not null,
 tour_id uuid not null references public.tours(id), departure_id uuid references public.departures(id),
 travel_date date not null, adults integer not null, children integer not null,
 amount_satang bigint not null check(amount_satang > 0), terms text not null,
 expires_at timestamptz not null, locale text not null check(locale in ('en','th')),
 private_ready boolean not null, issued_by uuid not null, issued_at timestamptz not null default now()
);
alter table public.bookings add column proposal_id uuid unique references public.proposals(id);
alter table public.proposals enable row level security;
revoke all on public.proposals from public, anon, authenticated;
grant select on public.proposals to authenticated;
grant all on public.proposals to service_role;
create policy proposal_staff on public.proposals for select to authenticated using(public.can_manage_tours());
create function public.issue_proposal(
  p_email text,
  p_tour uuid,
  p_departure uuid,
  p_date date,
  p_adults integer,
  p_children integer,
  p_amount bigint,
  p_terms text,
  p_expiry timestamptz,
  p_locale text,
  p_ready boolean
)
returns public.proposals language plpgsql security definer set search_path = '' as $$
declare
  offer public.proposals;
  d public.departures;
begin
  if not public.can_manage_tours() then
    raise exception 'MFA staff required';
  end if;
  if p_email is null
  or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  or p_expiry is null
  or p_expiry <= now()
  or p_date is null
  or p_date < current_date
  or p_adults is null
  or p_children is null
  or p_adults < 0
  or p_children < 0
  or p_adults::bigint + p_children not between 1 and 10000
  or p_amount is null
  or p_amount <= 0
  or p_terms is null or length(trim(p_terms)) = 0
  or p_locale is null
  or p_locale not in ('en','th') then
    raise exception 'Invalid proposal';
  end if;
  if p_departure is null then
    if p_ready is distinct from true then
      raise exception 'Private readiness confirmation required';
    end if;
  else
    select * into d
    from public.departures
    where id = p_departure;
    if not found or d.tour_id <> p_tour or d.travel_date <> p_date or not d.is_open then
      raise exception 'Departure unavailable';
    end if;
  end if;
  insert into public.proposals(
  recipient_email,
  tour_id,
  departure_id,
  travel_date,
  adults,
  children,
  amount_satang,
  terms,
  expires_at,
  locale,
  private_ready,
  issued_by
  )
  values (
  lower(trim(p_email)),
  p_tour,
  p_departure,
  p_date,
  p_adults,
  p_children,
  p_amount,
  p_terms,
  p_expiry,
  p_locale,
  p_ready,
  auth.uid()
  ) returning * into offer;
  return offer;
end $$;

create function public.hold_proposal(
  p_proposal uuid,
  p_customer uuid,
  p_email text,
  p_verified boolean
)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare
  offer public.proposals;
  b public.bookings;
  d public.departures;
  t public.tours;
  held_at timestamptz;
begin
  -- Lock a departure before proposal/booking, matching settlement inventory lock order.
  select d0.* into d
  from public.departures d0 join public.proposals p on p.departure_id = d0.id
  where p.id = p_proposal
  for update of d0;
  select * into offer
  from public.proposals
  where id = p_proposal
  for update;
  if not found
  or p_verified is distinct from true
  or p_customer is null or lower(p_email) is distinct from offer.recipient_email then
    raise exception 'Verified recipient required';
  end if;
  select * into b
  from public.bookings
  where proposal_id = offer.id;
  if found then
    if b.customer_id <> p_customer then
      raise exception 'Verified recipient required';
    end if;
    return b;
  end if;
  if offer.expires_at <= clock_timestamp() or offer.travel_date < current_date then
    raise exception 'Proposal expired';
  end if;
  if offer.departure_id is not null then
    if not d.is_open or d.travel_date < current_date or d.capacity-d.committed_seats < offer.adults + offer.children then
      raise exception 'Departure unavailable';
    end if;
    update public.departures set committed_seats = committed_seats + offer.adults + offer.children
    where id = d.id;
  end if;
  select * into t
  from public.tours
  where id = offer.tour_id;
  held_at := clock_timestamp();
  insert into public.bookings(
  customer_id,
  request_key,
  departure_id,
  proposal_id,
  adults,
  children,
  quantity,
  amount_satang,
  snapshot,
  created_at,
  hold_until
  )
  values (
  p_customer,
  offer.id,
  offer.departure_id,
  offer.id,
  offer.adults,
  offer.children,
  offer.adults + offer.children,
  offer.amount_satang,
  jsonb_build_object('tour_id', t.id,
  'tour_slug', t.slug,
  'tour', t.published,
  'travel_date', offer.travel_date,
  'locale', offer.locale,
  'channel','messenger',
  'cancellation', offer.terms,
  'proposal_id', offer.id,
  'pickup', t.published->offer.locale->'pickup'),
  held_at,
  held_at + interval '30 minutes'
  ) returning * into b;
  return b;
end $$;

revoke all on function public.issue_proposal(text, uuid, uuid, date, integer, integer, bigint, text, timestamptz, text, boolean), public.hold_proposal(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.issue_proposal(text, uuid, uuid, date, integer, integer, bigint, text, timestamptz, text, boolean) to authenticated;
grant execute on function public.hold_proposal(uuid, uuid, text, boolean) to service_role;
