// GET /api/v1/cities?q={text}  ->  up to 5 suggestions (FE-4)
import { service } from '../../lib/service.js';
import { enforceRateLimit, methodGuard, queryParam, sendError, sendJson } from '../../lib/http.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res)) return;
  if (!enforceRateLimit(req, res)) return;
  try {
    const { results } = await service.searchCities(queryParam(req, 'q'));
    sendJson(res, 200, { results }, { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' });
  } catch (e) {
    sendError(res, e);
  }
}
