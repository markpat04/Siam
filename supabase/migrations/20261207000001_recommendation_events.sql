-- Recommendation context for first-party events: a client event id makes
-- retried beacons idempotent, seq orders events within one page view, and
-- page/position/results describe where a recommendation appeared. No contact data.
alter table public.analytics_events
  add column event_id uuid unique,
  add column seq integer check (seq between 0 and 100000),
  add column page text check (page ~ '^/[A-Za-z0-9/_.%-]{0,127}$'),
  add column position smallint check (position between 0 and 999),
  add column results smallint check (results between 0 and 1000);
create index analytics_events_visitor_order on public.analytics_events (visitor_id, occurred_at, seq);
