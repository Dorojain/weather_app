// GET /api/v1/health  ->  uptime checks; never calls the provider
import { service } from '../../lib/service.js';
import { RULES_VERSION } from '../../lib/rules.js';
import { sendJson } from '../../lib/http.js';

export default function handler(req, res) {
  const ok = service.hasKey();
  sendJson(
    res,
    ok ? 200 : 503,
    { status: ok ? 'ok' : 'degraded', provider_key_configured: ok, rules_version: RULES_VERSION, time: new Date().toISOString() },
    { 'Cache-Control': 'no-store' },
  );
}
