create table public.analytics_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  visitor_id uuid not null,
  event_type text not null check (event_type in ('impression','tour_click','search','availability','messenger_click','purchase','refund')),
  tour_id uuid references public.tours(id) on delete set null,
  source text check (source in ('site','campaign','messenger','checkout')),
  campaign text check (campaign ~ '^[a-zA-Z0-9_-]{1,64}$'),
  consent boolean not null check (consent or event_type in ('purchase','refund')),
  check (occurred_at <= now() + interval '5 minutes')
);
create index analytics_events_time on public.analytics_events (occurred_at desc);
create index analytics_events_tour_time on public.analytics_events (tour_id, occurred_at desc);
create index analytics_events_visitor on public.analytics_events (visitor_id);
alter table public.analytics_events enable row level security;
revoke all on public.analytics_events from public, anon, authenticated;
grant select, insert, delete on public.analytics_events to service_role;
create function public.delete_analytics_visitor(p_visitor uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.analytics_events where visitor_id = p_visitor and consent;
$$;
revoke all on function public.delete_analytics_visitor(uuid) from public, anon, authenticated;
grant execute on function public.delete_analytics_visitor(uuid) to service_role;

-- Financial outcomes come from settled database state, never a browser claim.
create function public.record_booking_purchase() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.state = 'confirmed' and old.state is distinct from 'confirmed' then
    insert into public.analytics_events(visitor_id, event_type, tour_id, source, consent)
    select new.id, 'purchase', d.tour_id, 'checkout', false
    from public.departures d where d.id = new.departure_id;
  end if;
  return new;
end $$;
create trigger record_booking_purchase after update on public.bookings
for each row execute function public.record_booking_purchase();

create function public.record_booking_refund() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'succeeded' and tg_op = 'INSERT' then
    insert into public.analytics_events(visitor_id, event_type, tour_id, source, consent)
    select new.booking_id, 'refund', d.tour_id, 'checkout', false
    from public.bookings b join public.departures d on d.id = b.departure_id
    where b.id = new.booking_id;
  elsif new.status = 'succeeded' and old.status is distinct from 'succeeded' then
    insert into public.analytics_events(visitor_id, event_type, tour_id, source, consent)
    select new.booking_id, 'refund', d.tour_id, 'checkout', false
    from public.bookings b join public.departures d on d.id = b.departure_id
    where b.id = new.booking_id;
  end if;
  return new;
end $$;
create trigger record_booking_refund after insert or update on public.booking_refunds
for each row execute function public.record_booking_refund();
