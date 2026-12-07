-- Issue #13: one PostgREST round trip per checkout instead of two (limit, then hold).
-- The attempt counter commits even when the hold fails, so failures still count.
create function public.checkout_hold(
  p_customer uuid, p_key uuid, p_departure uuid,
  p_adults integer, p_children integer, p_locale text default 'en'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  booking public.bookings;
begin
  if not public.allow_checkout_attempt(p_customer) then
    return jsonb_build_object('status', 'limited');
  end if;
  begin
    booking := public.hold_booking(p_customer, p_key, p_departure, p_adults, p_children, p_locale);
  exception when others then
    return jsonb_build_object('status', 'error', 'message', sqlerrm);
  end;
  return jsonb_build_object('status', 'ok', 'booking', to_jsonb(booking));
end;
$$;
revoke all on function public.checkout_hold(uuid, uuid, uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.checkout_hold(uuid, uuid, uuid, integer, integer, text) to service_role;
