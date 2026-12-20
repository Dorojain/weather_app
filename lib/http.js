// Shared HTTP helpers for the Vercel Node functions in api/v1.

import { ApiError } from './weather-service.js';

export const RATE_LIMIT = 60; // requests per minute per IP
const WINDOW_MS = 60 * 1000;
const hits = new Map(); // ip -> [timestamps]; memory only, never logged or stored

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (Array.isArray(fwd) ? fwd[0] : String(fwd || '')).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

/** Sliding-window limiter. Returns seconds to wait, or 0 when allowed. */
export function rateLimit(ip, now = Date.now()) {
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    hits.set(ip, recent);
    return Math.max(1, Math.ceil((WINDOW_MS - (now - recent[0])) / 1000));
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 10000) hits.clear(); // keep memory bounded
  return 0;
}

export function resetRateLimit() {
  hits.clear();
}

export function sendJson(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

export function sendError(res, e) {
  if (!(e instanceof ApiError)) {
    console.error(JSON.stringify({ event: 'unhandled_error', message: String(e?.message || e) }));
    return sendJson(res, 500, { error: { code: 'UPSTREAM_ERROR', message: "The sky's a bit busy right now. Try again in a minute." } }, { 'Cache-Control': 'no-store' });
  }
  const headers = { 'Cache-Control': 'no-store' };
  const body = { error: { code: e.code, message: e.message } };
  if (e.extra?.retry_after) {
    headers['Retry-After'] = String(e.extra.retry_after);
    body.error.retry_after = e.extra.retry_after;
  }
  return sendJson(res, e.status, body, headers);
}

export function enforceRateLimit(req, res) {
  const wait = rateLimit(clientIp(req));
  if (wait > 0) {
    sendError(res, new ApiError(429, 'BUSY', "The sky's a bit busy right now. Try again in a minute.", { retry_after: wait }));
    return false;
  }
  return true;
}

export function methodGuard(req, res, allowed = ['GET']) {
  if (allowed.includes(req.method)) return true;
  res.setHeader('Allow', allowed.join(', '));
  sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } });
  return false;
}

export function queryParam(req, name) {
  const url = new URL(req.url, 'http://localhost');
  return url.searchParams.get(name);
}
