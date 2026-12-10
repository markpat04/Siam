# Load tests (k6)

Install k6 on Windows: `winget install k6` (then open a new terminal; `k6 version`).

## Browse (`k6/browse.js`)

Ramps to `PEAK_RPS` (default 500) over 1 min, holds 3 min, across `/`, `/tour/<slug>/` and
`/api/departures?tour=<uuid>&adults=2&children=0`.

```powershell
$env:BASE_URL = "https://staging.example.com"   # default http://127.0.0.1:8787
$env:TOUR_SLUG = "<slug>"
$env:TOUR_ID = "<tour uuid>"
k6 run loadtest/k6/browse.js
```

Pass: k6 exits 0, i.e. `http_req_failed` < 1% and `http_req_duration` p(95) < 500 ms.

## Checkout contention (`k6/checkout-contention.js`) - staging only

Fires `VUS` (default 1000) simultaneous checkouts at one departure, each with a fresh request key.
`tokens.json` is a JSON array of Supabase access tokens for confirmed test users (do not commit it).

```powershell
$env:BASE_URL = "https://staging.example.com"
$env:DEPARTURE_ID = "<departure uuid>"
$env:TOKENS_FILE = "C:/path/to/tokens.json"
$env:VUS = "1000"
k6 run loadtest/k6/checkout-contention.js
```

Pass:
- `checkout_error` is 0 (only 200 / 429 / 503 returned).
- `checkout_ok` x `ADULTS` <= capacity, and in the database
  `select capacity, committed_seats from departures where id = '<uuid>';` shows
  `committed_seats <= capacity` (equal when demand exceeded capacity). Zero overbooking.
