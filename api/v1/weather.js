// GET /api/v1/weather?q={city | lat,lon | id:<id>}  ->  one weather card
import { service } from '../../lib/service.js';
import { FRESH_MS } from '../../lib/weather-service.js';
import { enforceRateLimit, methodGuard, queryParam, sendError, sendJson } from '../../lib/http.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res)) return;
  if (!enforceRateLimit(req, res)) return;
  const started = Date.now();
  const q = queryParam(req, 'q');
  try {
    const { card, cacheHit, ageMs, stale } = await service.getWeather(q);
    const body = { ...card, meta: { ...card.meta, cache_hit: cacheHit } };
    // Shared CDN cache for the rest of the 10-minute window; stale answers only briefly.
    const sMaxAge = stale ? 60 : Math.max(1, Math.floor((FRESH_MS - ageMs) / 1000));
    log({ q, status: 200, cache_hit: cacheHit, stale: Boolean(stale), ms: Date.now() - started });
    sendJson(res, 200, body, { 'Cache-Control': `public, max-age=0, s-maxage=${sMaxAge}` });
  } catch (e) {
    log({ q, status: e.status || 500, code: e.code, ms: Date.now() - started });
    sendError(res, e);
  }
}

// City queries are logged with no user identifier (no IP, no headers).
function log(fields) {
  console.log(JSON.stringify({ event: 'weather_query', q: String(fields.q ?? '').slice(0, 100), ...fields }));
}
