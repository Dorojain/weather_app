# Sky Cred

Type a city and get the weather in plain words: what it is, how it feels and what to wear.

A single-screen, mobile-first web app (v1 of the Sky Cred PRD). The browser only talks to the
Sky Cred API; the API holds the WeatherAPI.com key, caches answers and turns raw data into plain words.

## Project layout

```
public/            Front end (static, no build step, ~30 KB)
  index.html       Header, search, city chips, weather card, footer
  app.js           States, one-answer-at-a-time, suggestions, analytics
  styles.css       Dark gold/purple theme, WCAG 2.1 AA contrast
api/v1/            Vercel serverless functions
  weather.js       GET /api/v1/weather?q={city | lat,lon | id:<id>}
  cities.js        GET /api/v1/cities?q={text}        (suggestions, FE-4)
  health.js        GET /api/v1/health                 (uptime checks)
  events.js        POST /api/v1/events                (anonymous analytics, FE-24)
lib/
  rules.js         ALL wording and thresholds (Rules 1-4). The file the PM signs off.
  weather-service.js  Provider calls, 3 s timeout + 1 retry, error mapping, cache, stale fallback
  cache.js, http.js   TTL cache, rate limit (60 req/min/IP), JSON helpers
test/              Unit tests for every rule and the service (node --test)
```

## Run locally

```bash
cp .env.example .env   # add WEATHERAPI_KEY
npm run dev            # http://localhost:3000
npm test               # 44 tests
```

No dependencies; Node 20+.

## Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `WEATHERAPI_KEY` | Vercel (Production + Preview), `.env` locally | Provider key. Server-side only. |
| `WEATHERAPI_BASE_URL` | optional | Defaults to `https://api.weatherapi.com/v1` (always forced to HTTPS). |
| `GITHUB_TOKEN`, `VERCEL_TOKEN` | `.env` only | Used for pushing and deploying; never read by the app. |

`.env` is git-ignored and excluded from Vercel uploads (`.vercelignore`).

## How a weather request is handled

1. Empty or malformed `q` → `400 INVALID_QUERY`.
2. Cached answer for that place under 10 minutes old → returned straight away (`meta.cache_hit: true`).
3. Otherwise WeatherAPI.com `current.json` is called (3 s timeout, one retry on timeouts, 5xx and non-JSON).
4. Temperature, feels-like, wind and UV are rounded first, so the words always match the numbers on screen.
5. Rules 1–4 in `lib/rules.js` build the labels and advice.
6. The answer is cached. If the provider fails (502/503), the last good copy (up to 60 minutes old) is sent with `meta.stale: true`.

Caching works in two layers: each warm function instance keeps an in-memory cache, and responses carry
`s-maxage` so Vercel's CDN shares them across all users for the rest of the 10-minute window. The app
lower-cases and trims queries so the CDN key matches the PRD's cache key.

| Provider error | Sky Cred sends |
| --- | --- |
| 1006 no match | `404 CITY_NOT_FOUND` |
| 1003 / 1005 | `400 INVALID_QUERY` |
| 2012 | `429 BUSY` + `Retry-After` |
| 2006–2011 key / quota | `503 SERVICE_UNAVAILABLE` (logs an `"alert":"ONCALL"` line), stale copy if available |
| 9999, non-JSON, timeout | `502 UPSTREAM_ERROR`, stale copy if available |

## Analytics

The app fires `app_opened`, `search_submitted`, `card_shown`, `search_failed`, `advice_feedback` and
`retry_tapped` to `POST /api/v1/events`, which writes allow-listed properties as structured log lines
(`{"event":"analytics",...}`) with no IP or identifier. Point a Vercel log drain at your analytics tool to
build the goal dashboards.

## Privacy

No accounts and no personal data. The last city and last card live only in the browser's localStorage.
City queries are logged without user identifiers; IPs are used in memory for rate limiting only.

## Deployment

The Vercel project `sky-cred` is connected to this repo: every push to `main` deploys to production
(https://sky-cred-beta.vercel.app), and other branches get preview deployments. `WEATHERAPI_KEY` is set in
the Vercel project's environment variables.
