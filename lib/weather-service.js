// Sky Cred API core: provider calls, caching, error mapping and stale fallback.
// Handlers in api/v1 are thin wrappers around these functions.

import { TtlCache, normalizeQuery, placeKey } from './cache.js';
import { buildCard } from './rules.js';

export const FRESH_MS = 10 * 60 * 1000; // 10 minutes per place
export const LAST_GOOD_MS = 60 * 60 * 1000; // fallback copy kept 60 minutes
export const CITIES_MS = 24 * 60 * 60 * 1000; // 24 hours per suggestion query
export const PROVIDER_TIMEOUT_MS = 3000;
export const MAX_QUERY_LENGTH = 100;

const DEFAULT_BASE = 'https://api.weatherapi.com/v1';

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const MESSAGES = {
  INVALID_QUERY: 'Please type a city name.',
  CITY_NOT_FOUND: "We couldn't find that city. Check the spelling or try a nearby city.",
  BUSY: "The sky's a bit busy right now. Try again in a minute.",
  SERVICE_UNAVAILABLE: "The sky's a bit busy right now. Try again in a minute.",
  UPSTREAM_ERROR: "The sky's a bit busy right now. Try again in a minute.",
};

const err = (status, code, extra) => new ApiError(status, code, MESSAGES[code], extra);

/** Maps a WeatherAPI.com error code to a Sky Cred error (PRD "Errors" table). */
export function mapProviderError(providerCode) {
  const c = Number(providerCode);
  if (c === 1006) return err(404, 'CITY_NOT_FOUND');
  if (c === 1003 || c === 1005) return err(400, 'INVALID_QUERY');
  if (c === 2012) return err(429, 'BUSY', { retry_after: 60 });
  if (c >= 2006 && c <= 2011) {
    // Alert hook: Vercel log drains / monitors match on this tag.
    console.error(JSON.stringify({ alert: 'ONCALL', reason: 'provider_key_or_quota', provider_code: c }));
    return err(503, 'SERVICE_UNAVAILABLE');
  }
  return err(502, 'UPSTREAM_ERROR');
}

/** Validates the q parameter: city text, "lat,lon" or "id:<id>". */
export function validateQuery(raw) {
  const q = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!q) throw err(400, 'INVALID_QUERY');
  if (q.length > MAX_QUERY_LENGTH) throw err(400, 'INVALID_QUERY');
  if (/^id:/i.test(q) && !/^id:\d+$/i.test(q)) throw err(400, 'INVALID_QUERY');
  return q;
}

export function createWeatherService({
  apiKey = process.env.WEATHERAPI_KEY,
  baseUrl = process.env.WEATHERAPI_BASE_URL || DEFAULT_BASE,
  fetchImpl = (...a) => fetch(...a),
  now = () => Date.now(),
  timeoutMs = PROVIDER_TIMEOUT_MS,
} = {}) {
  // Always talk to the provider over HTTPS: the key travels in the URL.
  const base = String(baseUrl).replace(/^http:\/\//i, 'https://').replace(/\/+$/, '');
  const cards = new TtlCache({ now }); // placeKey -> card
  const aliases = new TtlCache({ now }); // normalized query -> placeKey
  const cities = new TtlCache({ now }); // normalized text -> suggestions
  let providerCalls = 0;

  /** One provider GET with a timeout; retries once on network/timeout/5xx/non-JSON. */
  async function callProvider(path, params) {
    if (!apiKey) {
      console.error(JSON.stringify({ alert: 'ONCALL', reason: 'missing_provider_key' }));
      throw err(503, 'SERVICE_UNAVAILABLE');
    }
    const url = `${base}/${path}?${new URLSearchParams({ key: apiKey, ...params })}`;
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      providerCalls++;
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
        let body;
        try {
          body = await res.json();
        } catch {
          lastError = err(502, 'UPSTREAM_ERROR');
          continue; // non-JSON reply: retry once
        }
        if (body && body.error) {
          const mapped = mapProviderError(body.error.code);
          if (mapped.status === 502) {
            lastError = mapped;
            continue; // provider error 9999 etc: retry once
          }
          throw mapped; // client-side problems are not retried
        }
        if (!res.ok) {
          lastError = err(502, 'UPSTREAM_ERROR');
          continue;
        }
        return body;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        lastError = err(502, 'UPSTREAM_ERROR'); // timeout or network failure
      }
    }
    throw lastError;
  }

  /**
   * Returns { card, cacheHit, ageMs }. Throws ApiError when nothing can be shown.
   * On 502/503 it falls back to the last good copy (up to 60 min) marked stale.
   */
  async function getWeather(rawQuery) {
    const q = validateQuery(rawQuery);
    const qKey = normalizeQuery(q);

    const alias = aliases.get(qKey, LAST_GOOD_MS);
    if (alias) {
      const hit = cards.get(alias.value, FRESH_MS);
      if (hit) return { card: hit.value, cacheHit: true, ageMs: hit.ageMs };
    }

    try {
      const raw = await callProvider('current.json', { q });
      const card = buildCard(raw);
      const pKey = placeKey(card.location.lat, card.location.lon);
      cards.set(pKey, card);
      aliases.set(qKey, pKey);
      return { card, cacheHit: false, ageMs: 0 };
    } catch (e) {
      if (e instanceof ApiError && (e.status === 502 || e.status === 503) && alias) {
        const lastGood = cards.get(alias.value, LAST_GOOD_MS);
        if (lastGood) {
          const card = { ...lastGood.value, meta: { ...lastGood.value.meta, stale: true } };
          return { card, cacheHit: true, ageMs: lastGood.ageMs, stale: true };
        }
      }
      throw e;
    }
  }

  /** Suggestions for FE-4: up to 5 places as { id, name, region, country, label }. */
  async function searchCities(rawText) {
    const text = String(rawText ?? '').trim().replace(/\s+/g, ' ');
    if (text.length < 3 || text.length > MAX_QUERY_LENGTH) return { results: [], cacheHit: false };
    const key = normalizeQuery(text);
    const hit = cities.get(key, CITIES_MS);
    if (hit) return { results: hit.value, cacheHit: true };

    const raw = await callProvider('search.json', { q: text });
    const results = (Array.isArray(raw) ? raw : []).slice(0, 5).map((p) => ({
      id: p.id,
      name: p.name,
      region: p.region || '',
      country: p.country || '',
      label: [p.name, p.region, p.country].filter(Boolean).join(', '),
    }));
    cities.set(key, results);
    return { results, cacheHit: false };
  }

  return {
    getWeather,
    searchCities,
    stats: () => ({ providerCalls }),
    hasKey: () => Boolean(apiKey),
  };
}
