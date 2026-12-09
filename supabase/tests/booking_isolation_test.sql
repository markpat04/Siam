-- Customers see only their own bookings, cancellations and refunds; guests see none.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

-- Seed two customers' bookings directly; replica mode skips FK and trigger checks for fixtures.
set local session_replication_role = replica;
insert into public.bookings (id, customer_id, request_key, departure_id, adults, children, quantity, amount_satang, snapshot)
values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', gen_random_uuid(), gen_random_uuid(), 2, 0, 2, 100000, '{}'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b', gen_random_uuid(), gen_random_uuid(), 1, 0, 1, 50000, '{}');
set local session_replication_role = origin;

-- Customer A, signed in without staff MFA.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}', true);

select results_eq(
  $$ select id from public.bookings order by id $$,
  $$ values ('00000000-0000-0000-0000-0000000000a1'::uuid) $$,
  'customer A sees only their own booking'
);

select is_empty(
  $$ select id from public.bookings where customer_id = '00000000-0000-0000-0000-00000000000b' $$,
  'customer A cannot read customer B''s booking even by filtering for it'
);

select throws_ok(
  $$ update public.bookings set amount_satang = 1 where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '42501', null,
  'customers cannot change a booking amount directly'
);

-- Customer B.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}', true);
select results_eq(
  $$ select id from public.bookings $$,
  $$ values ('00000000-0000-0000-0000-0000000000b1'::uuid) $$,
  'customer B sees only their own booking'
);

-- Guest.
reset role;
set local role anon;
select throws_ok($$ select id from public.bookings $$, '42501', null, 'guests cannot read bookings at all');

select * from finish();
rollback;
