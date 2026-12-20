// POST /api/v1/events  ->  anonymous analytics events (FE-24)
// Events are written as structured logs with an allowlist of properties.
// No IP, user agent or identifier is recorded.
import { enforceRateLimit, methodGuard, sendJson } from '../../lib/http.js';

const ALLOWED = {
  app_opened: ['entry_point'],
  search_submitted: ['source'],
  card_shown: ['ms_from_submit', 'cache_hit', 'stale'],
  search_failed: ['reason'],
  advice_feedback: ['vote', 'band', 'sky'],
  retry_tapped: ['reason'],
};

export default async function handler(req, res) {
  if (!methodGuard(req, res, ['POST'])) return;
  if (!enforceRateLimit(req, res)) return;
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const name = body?.event;
  if (!name || !ALLOWED[name]) return sendJson(res, 400, { error: { code: 'INVALID_EVENT', message: 'Unknown event.' } });
  const props = {};
  for (const k of ALLOWED[name]) {
    const v = body.props?.[k];
    if (['string', 'number', 'boolean'].includes(typeof v)) props[k] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  console.log(JSON.stringify({ event: 'analytics', name, props }));
  res.statusCode = 204;
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}
