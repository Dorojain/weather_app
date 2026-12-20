import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherService, mapProviderError, validateQuery, ApiError } from '../lib/weather-service.js';
import { provider } from './rules.test.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const notJson = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } });

function setup(responses, { clock = { t: 0 } } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r() : r;
  };
  const svc = createWeatherService({ apiKey: 'k', baseUrl: 'http://api.weatherapi.com/v1', fetchImpl, now: () => clock.t });
  return { svc, calls, clock };
}

test('validateQuery: empty, too long and bad ids are rejected', () => {
  for (const q of ['', '   ', null, 'x'.repeat(101), 'id:abc']) {
    assert.throws(() => validateQuery(q), (e) => e instanceof ApiError && e.status === 400 && e.code === 'INVALID_QUERY');
  }
  assert.equal(validateQuery('  New   York '), 'New York');
  assert.equal(validateQuery('id:2801268'), 'id:2801268');
  assert.equal(validateQuery('18.98,72.83'), '18.98,72.83');
});

test('Error table: provider codes map to Sky Cred errors', () => {
  const cases = [[1006, 404, 'CITY_NOT_FOUND'], [1003, 400, 'INVALID_QUERY'], [1005, 400, 'INVALID_QUERY'], [2012, 429, 'BUSY'],
    [2006, 503, 'SERVICE_UNAVAILABLE'], [2007, 503, 'SERVICE_UNAVAILABLE'], [2011, 503, 'SERVICE_UNAVAILABLE'], [9999, 502, 'UPSTREAM_ERROR']];
  const orig = console.error; console.error = () => {};
  try {
    for (const [code, status, name] of cases) {
      const e = mapProviderError(code);
      assert.equal(e.status, status, `code ${code}`);
      assert.equal(e.code, name);
    }
    assert.equal(mapProviderError(2012).extra.retry_after, 60);
  } finally { console.error = orig; }
});

test('Uses HTTPS and sends key + trimmed q to current.json', async () => {
  const { svc, calls } = setup([json(provider())]);
  await svc.getWeather('  Mumbai ');
  const u = new URL(calls[0]);
  assert.equal(u.protocol, 'https:');
  assert.equal(u.pathname, '/v1/current.json');
  assert.equal(u.searchParams.get('key'), 'k');
  assert.equal(u.searchParams.get('q'), 'Mumbai');
  assert.equal(u.searchParams.has('aqi'), false);
});

test('Cache: same place within 10 minutes is a hit, regardless of case/spaces', async () => {
  const { svc, calls, clock } = setup([json(provider()), json(provider())]);
  const a = await svc.getWeather('Mumbai');
  assert.equal(a.cacheHit, false);
  clock.t = 9 * 60 * 1000;
  const b = await svc.getWeather('  mUMBAI ');
  assert.equal(b.cacheHit, true);
  assert.equal(calls.length, 1);
  clock.t = 11 * 60 * 1000;
  const c = await svc.getWeather('mumbai');
  assert.equal(c.cacheHit, false);
  assert.equal(calls.length, 2);
});

test('City not found is not retried and returns 404', async () => {
  const { svc, calls } = setup([json({ error: { code: 1006, message: 'No matching location found.' } }, 400)]);
  await assert.rejects(svc.getWeather('Atlantisville'), (e) => e.status === 404 && e.code === 'CITY_NOT_FOUND');
  assert.equal(calls.length, 1);
});

test('Timeout / network failure retries once, then 502', async () => {
  const { svc, calls } = setup([new Error('timeout'), new Error('timeout')]);
  await assert.rejects(svc.getWeather('Pune'), (e) => e.status === 502 && e.code === 'UPSTREAM_ERROR');
  assert.equal(calls.length, 2);
});

test('Non-JSON reply is retried once and can recover', async () => {
  const { svc, calls } = setup([notJson(), json(provider())]);
  const r = await svc.getWeather('Mumbai');
  assert.equal(r.card.location.name, 'Mumbai');
  assert.equal(calls.length, 2);
});

test('Provider down: last good copy (<60 min) is served marked stale', async () => {
  const clock = { t: 0 };
  const { svc } = setup([json(provider()), new Error('x'), new Error('x')], { clock });
  await svc.getWeather('Mumbai');
  clock.t = 30 * 60 * 1000;
  const r = await svc.getWeather('Mumbai');
  assert.equal(r.card.meta.stale, true);
  assert.equal(r.stale, true);
});

test('Provider down: copy older than 60 minutes is not served', async () => {
  const clock = { t: 0 };
  const { svc } = setup([json(provider()), new Error('x'), new Error('x')], { clock });
  await svc.getWeather('Mumbai');
  clock.t = 61 * 60 * 1000;
  await assert.rejects(svc.getWeather('Mumbai'), (e) => e.status === 502);
});

test('Quota problem (2007) falls back to saved data too', async () => {
  const orig = console.error; console.error = () => {};
  try {
    const clock = { t: 0 };
    const { svc } = setup([json(provider()), json({ error: { code: 2007, message: 'quota' } }, 403)], { clock });
    await svc.getWeather('Mumbai');
    clock.t = 15 * 60 * 1000;
    const r = await svc.getWeather('Mumbai');
    assert.equal(r.card.meta.stale, true);
  } finally { console.error = orig; }
});

test('Missing key gives 503 without calling the provider', async () => {
  const orig = console.error; console.error = () => {};
  try {
    let called = false;
    const svc = createWeatherService({ apiKey: '', fetchImpl: async () => { called = true; } });
    await assert.rejects(svc.getWeather('Delhi'), (e) => e.status === 503);
    assert.equal(called, false);
  } finally { console.error = orig; }
});

test('Cities: needs 3+ chars, returns up to 5 labelled results, cached 24h', async () => {
  const places = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: `Pune ${i}`, region: i % 2 ? 'Maharashtra' : '', country: 'India' }));
  const { svc, calls } = setup([json(places)]);
  assert.deepEqual((await svc.searchCities('pu')).results, []);
  const r = await svc.searchCities('Pun');
  assert.equal(r.results.length, 5);
  assert.deepEqual(r.results[0], { id: 1, name: 'Pune 0', region: '', country: 'India', label: 'Pune 0, India' });
  assert.equal(r.results[1].label, 'Pune 1, Maharashtra, India');
  const again = await svc.searchCities(' PUN ');
  assert.equal(again.cacheHit, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /search\.json/);
});
