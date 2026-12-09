-- Database guardrails: run with `supabase test db`.
-- Locks in that guests (anon) and signed-in customers cannot reach data
-- the migrations meant to keep behind Row Level Security or service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is_empty(
  $$ select tablename from pg_tables where schemaname = 'public' and not rowsecurity $$,
  'every public table has Row Level Security enabled'
);

select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
       and has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') $$,
  'guests (anon) have no direct access to any public table'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
       and has_function_privilege('anon', p.oid, 'EXECUTE')
       and p.proname not in ('departure_quotes') $$,
  'guests can only call the public departure_quotes security-definer function'
);

select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relname in ('stripe_events', 'booking_outbox', 'checkout_attempt_limits', 'analytics_events')
       and has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') $$,
  'signed-in users cannot touch payment, outbox, rate-limit or analytics tables'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('settle_booking_refund', 'flag_refund_review', 'hold_proposal', 'allow_checkout_attempt',
                         'claim_booking_confirmations', 'finish_booking_confirmation', 'tour_publication_snapshot')
       and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'server-only functions (refund settlement, confirmations, snapshots) are callable by service_role only'
);

select * from finish();
rollback;
