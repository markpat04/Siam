-- A shared database counter prevents new Worker isolates bypassing checkout limits.
create table public.checkout_attempt_limits (
  customer_id uuid primary key,
  window_started timestamptz not null,
  attempts integer not null
);
create index checkout_attempt_limits_window on public.checkout_attempt_limits(window_started);
alter table public.checkout_attempt_limits enable row level security;
revoke all on public.checkout_attempt_limits from public, anon, authenticated;

create function public.allow_checkout_attempt(p_customer uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  attempt_count integer;
  attempted_at timestamptz := clock_timestamp();
begin
  if p_customer is null then return false; end if;
  delete from public.checkout_attempt_limits
    where window_started < attempted_at - interval '1 day';
  insert into public.checkout_attempt_limits as counters(customer_id, window_started, attempts)
    values (p_customer, attempted_at, 1)
    on conflict (customer_id) do update set
      window_started = case when counters.window_started <= attempted_at - interval '60 seconds'
        then attempted_at else counters.window_started end,
      attempts = case when counters.window_started <= attempted_at - interval '60 seconds'
        then 1 else least(counters.attempts + 1, 21) end
    returning attempts into attempt_count;
  return attempt_count <= 20;
end;
$$;
revoke all on function public.allow_checkout_attempt(uuid) from public, anon, authenticated;
grant execute on function public.allow_checkout_attempt(uuid) to service_role;
