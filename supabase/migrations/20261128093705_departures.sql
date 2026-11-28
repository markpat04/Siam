create table public.departures (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.tours(id) on delete cascade,
  travel_date date not null,
  capacity integer not null check (capacity >= 0),
  committed_seats integer not null default 0 check (committed_seats between 0 and capacity),
  adult_satang integer not null check (adult_satang > 0),
  child_satang integer not null check (child_satang >= 0),
  is_open boolean not null default false,
  unique (tour_id, travel_date)
);

alter table public.departures enable row level security;
revoke all on public.departures from public, anon, authenticated;
grant select, insert (tour_id, travel_date, capacity, adult_satang, child_satang, is_open),
  update (capacity, adult_satang, child_satang, is_open) on public.departures to authenticated;
grant all on public.departures to service_role;
create policy departure_staff on public.departures to authenticated
  using (public.can_manage_tours()) with check (public.can_manage_tours());

create function public.departure_quotes(p_tour uuid, p_adults integer, p_children integer)
returns table (id uuid, travel_date date, available_seats integer, adult_satang integer,
  child_satang integer, total_satang bigint, bookable boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_adults is null or p_children is null or p_adults < 0 or p_children < 0
    or p_adults::bigint + p_children not between 1 and 10000 then
    raise exception 'Invalid passenger count' using errcode = '22023';
  end if;
  return query select d.id, d.travel_date, d.capacity - d.committed_seats, d.adult_satang,
    d.child_satang, p_adults::bigint * d.adult_satang + p_children::bigint * d.child_satang,
    d.capacity - d.committed_seats >= p_adults + p_children
  from public.departures d join public.tours t on d.tour_id = t.id
  where t.id = p_tour and t.published is not null and d.is_open
    and d.travel_date >= (now() at time zone 'Asia/Bangkok')::date
  order by d.travel_date;
end;
$$;
revoke all on function public.departure_quotes(uuid,integer,integer) from public;
grant execute on function public.departure_quotes(uuid,integer,integer) to anon, authenticated;
create table public.departure_audit (
  event_id bigint generated always as identity primary key,
  departure_id uuid not null,
  actor uuid not null,
  occurred_at timestamptz not null default now(),
  changes jsonb not null
);
alter table public.departure_audit enable row level security;
revoke all on public.departure_audit from public, anon, authenticated;
grant select on public.departure_audit to authenticated, service_role;
create policy departure_audit_staff on public.departure_audit for select to authenticated
  using (public.can_manage_tours());

create function public.record_departure_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.departure_audit(departure_id,actor,changes)
    values(new.id, auth.uid(), to_jsonb(new) - 'committed_seats');
  return new;
end;
$$;
revoke all on function public.record_departure_change() from public;
create trigger record_departure_change after insert or update of capacity, adult_satang, child_satang, is_open
  on public.departures for each row execute function public.record_departure_change();
