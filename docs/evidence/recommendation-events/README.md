# Recommendation events evidence (issue #12)

Captured 2026-12-07 against `npm run build` output served statically (`/en/tours/?utm_campaign=songkran`), after choosing **Allow**.
Two test tour cards were clicked (slot 2, then slot 0). The page sent these beacons to `/api/analytics/events`:

```json
[{"event_id":"8ce135b2-8ac0-43c5-ac8b-803213632705","seq":0,"visitor_id":"27f9daba-869b-4e72-b0c2-65935c938386","consent":true,"event_type":"tour_click","tour_id":"a469342c-5080-42e6-a531-d75052b0559a","page":"/en/tours/","position":2,"results":null,"source":"campaign","campaign":"songkran"},
 {"event_id":"55b9ed38-a4b0-4ce8-b45b-ea721697b541","seq":1,"visitor_id":"27f9daba-869b-4e72-b0c2-65935c938386","consent":true,"event_type":"tour_click","tour_id":"8469342c-5080-42e6-a531-d75052b0559a","page":"/en/tours/","position":0,"results":null,"source":"campaign","campaign":"songkran"}]
```

- Stable pseudonymous `visitor_id`, unique `event_id` (server dedupes retries via `on_conflict=event_id`), increasing `seq`.
- No contact data: unknown fields are dropped; `page` is path-only and allowlisted.
- Before consent nothing is sent; Decline deletes the visitor's rows (`delete_analytics_visitor`).
- Purchases/refunds stay server-side triggers on settled booking state.

Performance: client is `analytics-client.*.js` **2,045 B raw / 1,031 B gzip**, loaded as a deferred module;
events use `navigator.sendBeacon` (fetch keepalive fallback); impressions use one shared `IntersectionObserver` (50% visible, once per card).
The consent banner is `position: fixed`, so it causes no layout shift.

![Consent banner, mobile](consent-banner-mobile.jpg)

Tests: `npm test` 49/49 pass; `npm run check` 0 errors; `npm run build` complete.

## Deploy order

Apply `supabase/migrations/20261207000001_recommendation_events.sql` **before** deploying the worker: the worker now writes the new columns, and PostgREST would reject inserts (502) until they exist.
