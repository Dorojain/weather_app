# Sky Cred ☁️

**Type a city and get the weather in plain words: what it is, how it feels and what to wear.**

### 🔗 Live app: **[sky-cred-beta.vercel.app](https://sky-cred-beta.vercel.app)**

Open it on your phone, or scan:

<img src="docs/qr.png" alt="QR code that opens sky-cred-beta.vercel.app" width="160">

<p>
  <img src="docs/demo.gif" alt="Demo: opening Sky Cred, tapping London, then searching for Jaipur" width="260">
  &nbsp;
  <img src="docs/2-card-london.png" alt="London weather card: 8°C, feels colder because of the wind, Chilly &amp; Cloudy, wear a warm jacket" width="260">
  &nbsp;
  <img src="docs/3-suggestions.png" alt="City suggestions while typing Jaip" width="260">
</p>

---

## The problem

Popular weather apps bury the answer under jargon: dew point, pressure, AQI, “UV 2.5”. People who just want to know
*what it’s like outside and what to wear* get lost. Sky Cred answers that in one glance, for users of every age.

| Most weather apps | Sky Cred |
| --- | --- |
| `39%`, `11.2 kph`, `UV 2.5` | `39% · Comfortable`, `11 km/h · Light breeze`, `UV 3 · Moderate` |
| Advice from the actual temperature only | Advice from the **feels-like** temperature **plus the sky**, so a hazy day never says “Sunny” |
| Technical error messages | “We couldn’t find that city. Check the spelling or try a nearby city.” + Retry |
| “2026-12-20 15:04” | “Local time 3:04 PM” |

Example: London at 7°C, feels like 4°C, light drizzle →
**🌧️ Chilly & Rainy**: *Wear a warm jacket and layers. Carry an umbrella.*

## How it was made

Sky Cred went from a product requirements document (PRD) to a live product:

1. **PRD first.** The product spec (by Sameeha Jain, Product) defined the problem, personas,
   goals, every plain-word rule and threshold, the API contract, error states, analytics and accessibility targets.
   It came out of a review of an earlier mockup, which had bugs such as “Warm & Sunny” on a smoky day and an API key exposed in the browser.
2. **Rules as code.** Every label, threshold and tip from the PRD was turned into a single rules file
   (`lib/rules.js`), so product can sign off one file and change wording without touching the app.
3. **API layer.** A small serverless API sits between the phone and the weather provider. It keeps the key secret,
   caches answers, translates errors and applies the rules.
4. **Front end.** A single mobile-first page that only displays what the API sends, built without a framework
   to stay fast on low-end phones.
5. **Tests and checks.** 44 unit tests cover every rule boundary and every error path. The app was also checked in a real
   browser: phone width, 200% text size, error states, and fast repeated taps.
6. **Ship.** Deployed on Vercel with GitHub connected, so every push to `main` goes live automatically.

The code was written with **Claude Code** (Anthropic’s AI coding agent), working from the PRD and reviewed against it.

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Front end | Plain HTML, CSS and JavaScript (ES modules), no framework | ~27 KB total, well under the 300 KB budget; loads fast on 4G |
| Back end | Node.js serverless functions on **Vercel** (`api/v1/*`) | No servers to run; scales automatically; free at launch volume |
| Weather data | **WeatherAPI.com** (`current.json`, `search.json`) | Free plan covers 100,000 calls a month |
| Caching | In-memory TTL cache + Vercel CDN (`s-maxage`) | One city costs at most 144 provider calls a day, however many people check it |
| Testing | Node’s built-in test runner (`node --test`) | No dependencies at all |
| Hosting / CI | Vercel + GitHub integration | Push to `main` → production; other branches → preview links |
| Install to home screen | Web app manifest + icons | Works like an app without an app store |

**Zero npm dependencies** at runtime or for tests.

## What went into the API

The browser only ever talks to the Sky Cred API, never to the weather provider.

```
Phone ──► Sky Cred API (Vercel) ──► cache? ──yes──► answer
                     │                 └─no──► WeatherAPI.com (secret key, 3 s timeout, 1 retry)
                     └─ rounds numbers ─► applies rules ─► saves to cache ─► answer
```

### Endpoints

| Endpoint | What it does | Cache |
| --- | --- | --- |
| `GET /api/v1/weather?q=Mumbai` | One weather card (also accepts `lat,lon` or `id:<id>`) | 10 minutes per place |
| `GET /api/v1/cities?q=jaip` | Up to 5 suggestions while typing | 24 hours per query |
| `GET /api/v1/health` | Uptime check | none |
| `POST /api/v1/events` | Anonymous analytics events | none |

### Key decisions

- **The key never reaches the browser.** It lives in Vercel’s encrypted environment variables. The earlier mockup
  exposed it in the page source.
- **Round first, then apply rules.** Temperature, feels-like, wind and UV are rounded before any rule reads them, so
  a card showing 36°C always says “Scorching”, never “Warm”.
- **Words must match the sky.** The advice title joins a temperature band (from feels-like) with a sky word (from the
  provider’s condition code), e.g. “Warm & Hazy”, plus one extra tip in priority order: storms → dust → rain → snow →
  haze → strong UV → strong wind.
- **Clear errors.** Provider errors become Sky Cred errors the app can explain:

  | Provider says | Sky Cred sends | User sees |
  | --- | --- | --- |
  | No matching city (1006) | `404 CITY_NOT_FOUND` | “We couldn’t find that city…” |
  | Too many requests (2012) | `429 BUSY` + wait time | “The sky’s a bit busy right now…” + Retry |
  | Key or quota problem (2006–2011) | `503`, and an alert is logged | Saved data marked older, or Retry |
  | Provider error, bad reply or timeout | `502` | Saved data (up to 60 min old) marked older, or Retry |

- **Still useful when the provider is down.** The last good answer is kept for 60 minutes and served with
  `meta.stale: true`; the app shows “Showing weather from 3:00 PM; live data is delayed.”
- **Fair use.** 60 requests a minute per IP address; IPs are held in memory only, never stored.
- **Privacy.** No accounts, no personal data. City queries are logged without any user identifier.

### Example response

```json
{
  "location": { "name": "Mumbai", "region": "Maharashtra", "country": "India", "local_time": "2026-12-20T15:04:00+05:30" },
  "temperature": { "actual_c": 31, "feels_like_c": 30, "feels_gap": "same", "feels_reason": null },
  "condition": { "code": 1036, "label": "Smoky haze", "sky": "hazy", "is_day": true },
  "humidity": { "percent": 39, "label": "Comfortable" },
  "wind": { "kph": 11, "label": "Light breeze" },
  "uv": { "index": 3, "level": "Moderate" },
  "advice": { "band": "warm", "emoji": "🌫️", "title": "Warm & Hazy",
              "tip": "Pleasant warmth, light layers work.", "extra_tip": "Hazy air: consider a mask outdoors." },
  "meta": { "source": "WeatherAPI.com", "stale": false, "cache_hit": false }
}
```

## Front-end features

- Search with suggestions after 3 letters, plus one-tap chips for 10 popular cities
- Remembers the last city on this device (no account)
- Only the newest search is shown, even after fast repeated taps
- Loading, not-found, offline and busy states, each with a clear next step
- Refreshes itself when reopened after 15 minutes
- “Was this helpful?” thumbs up/down to tune the advice
- **Accessible:** WCAG 2.1 AA contrast, 16 px+ text, works at 200% text size, 44 px tap targets, screen-reader labels

## Project layout

```
public/              Front end (index.html, app.js, styles.css, manifest, icons)
api/v1/              Serverless endpoints: weather, cities, health, events
lib/rules.js         ALL wording and thresholds (the file product signs off)
lib/weather-service.js  Provider calls, timeout + retry, error mapping, cache, stale fallback
lib/cache.js, http.js   TTL cache, rate limiting, JSON helpers
test/                44 unit tests
docs/                Screenshots and demo GIF for this README
```

## Run it locally

```bash
cp .env.example .env   # add your WEATHERAPI_KEY
npm run dev            # http://localhost:3000
npm test               # runs the 44 tests
```

Needs Node 20 or newer. Nothing to install.

## Deployment

The Vercel project is connected to this repo: every push to `main` deploys to
[sky-cred-beta.vercel.app](https://sky-cred-beta.vercel.app), and other branches get preview links.
`WEATHERAPI_KEY` is set in the Vercel project’s environment variables.

---

<sub>Weather data: <a href="https://www.weatherapi.com/">Powered by WeatherAPI.com</a> · Not a real credit score, just vibes.</sub>
