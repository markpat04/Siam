alter table public.booking_outbox
 add column recipient_email text,
 add column attempts integer not null default 0,
 add column next_attempt_at timestamptz not null default now(),
 add column first_attempt_at timestamptz,
 add column claim_token uuid,
 add column leased_until timestamptz,
 add column last_error text check(last_error in ('delivery_failed','retry_window_expired'));

create function public.claim_booking_confirmations() returns setof public.booking_outbox
language sql security definer set search_path='' as $$
 update public.booking_outbox set attempts=attempts+1,
 first_attempt_at=coalesce(first_attempt_at,now()), claim_token=gen_random_uuid(), leased_until=now()+interval '5 minutes'
 where id in (select id from public.booking_outbox
 where kind='booking.confirmed' and delivered_at is null and next_attempt_at<=now()
 and (leased_until is null or leased_until<now()) and attempts<12
 order by next_attempt_at for update skip locked limit 10)
 returning *;
$$;
create function public.finish_booking_confirmation(p_id uuid,p_claim uuid,p_success boolean,p_error text default null)
returns void language sql security definer set search_path='' as $$
 update public.booking_outbox set delivered_at=case when p_success then now() else null end,
 leased_until=null,claim_token=null,last_error=case when p_success then null else p_error end,
 attempts=case when p_error='retry_window_expired' then 12 else attempts end,
 next_attempt_at=now()+make_interval(secs=>least(3600,30*power(2,least(attempts,7)))::integer)
 where id=p_id and claim_token=p_claim;
$$;
create function public.resend_booking_confirmation(p_booking uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.bookings where id=p_booking and state='confirmed' for update;
 if not found then return false; end if;
 insert into public.booking_outbox(booking_id,kind,payload)
 select id,'booking.confirmed',to_jsonb(b) from public.bookings b where id=p_booking
 on conflict(booking_id,kind) do update set id=gen_random_uuid(),payload=excluded.payload,delivered_at=null,
 recipient_email=null,attempts=0,next_attempt_at=now(),first_attempt_at=null,claim_token=null,leased_until=null,last_error=null
 where public.booking_outbox.delivered_at is not null or (public.booking_outbox.attempts>=12 and (public.booking_outbox.leased_until is null or public.booking_outbox.leased_until<now()));
 return true;
end;
$$;
revoke all on function public.claim_booking_confirmations(),public.finish_booking_confirmation(uuid,uuid,boolean,text),public.resend_booking_confirmation(uuid) from public,anon,authenticated;
grant execute on function public.claim_booking_confirmations(),public.finish_booking_confirmation(uuid,uuid,boolean,text),public.resend_booking_confirmation(uuid) to service_role;

create function public.prepare_booking_confirmation_recipient(p_id uuid,p_claim uuid,p_email text)
returns text language sql security definer set search_path='' as $$
 update public.booking_outbox set recipient_email=coalesce(recipient_email,p_email)
 where id=p_id and claim_token=p_claim and leased_until>now() returning recipient_email;
$$;
revoke all on function public.prepare_booking_confirmation_recipient(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.prepare_booking_confirmation_recipient(uuid,uuid,text) to service_role;
