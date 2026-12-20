import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  skyFromCode, plainLabel, feelsLine, humidityLabel, windLabel, uvLevel,
  temperatureBand, extraTip, advice, buildCard, utcOffsetMinutes, isoWithOffset, RULES_VERSION,
} from '../lib/rules.js';

// A provider payload shaped like WeatherAPI.com current.json
export function provider(over = {}) {
  const cur = over.current || {};
  return {
    location: {
      name: 'Mumbai', region: 'Maharashtra', country: 'India', lat: 18.975, lon: 72.826, tz_id: 'Asia/Kolkata',
      localtime_epoch: 1797759240, localtime: '2026-12-20 15:04', ...(over.location || {}),
    },
    current: {
      last_updated_epoch: 1797759000, temp_c: 30.9, is_day: 1,
      condition: { text: 'Smoky haze', icon: '//cdn.weatherapi.com/weather/64x64/day/149.png', code: 1036 },
      wind_kph: 11.2, humidity: 39, feelslike_c: 30.4, uv: 2.5, ...cur,
    },
  };
}

test('Rule 1: every PRD code maps to its sky word', () => {
  const cases = {
    cloudy: [1003, 1006, 1009], hazy: [1012, 1033, 1036, 1039, 1042],
    dusty: [1015, 1018, 1021, 1024, 1027, 1045, 1048], foggy: [1030, 1135, 1147],
    rainy: [1063, 1072, 1150, 1153, 1168, 1171, 1180, 1189, 1201, 1240, 1243, 1246],
    stormy: [1087, 1273, 1276, 1279, 1282], snowy: [1066, 1069, 1114, 1117, 1204, 1219, 1237, 1249, 1258, 1264],
  };
  for (const [sky, codes] of Object.entries(cases)) for (const c of codes) assert.equal(skyFromCode(c, true), sky, `code ${c}`);
});

test('Rule 1: 1000 is Sunny by day and Clear at night', () => {
  assert.equal(skyFromCode(1000, true), 'sunny');
  assert.equal(skyFromCode(1000, false), 'clear');
});

test('Rule 1: unknown codes never claim sunshine', () => {
  assert.equal(skyFromCode(9999, true), 'cloudy');
});

test('Rule 1: technical labels are rewritten, plain ones kept', () => {
  assert.equal(plainLabel('Thundery outbreaks possible'), 'Storms possible');
  assert.equal(plainLabel('Smoky haze'), 'Smoky haze');
  assert.equal(plainLabel('  Light drizzle '), 'Light drizzle');
});

test('Rule 2: feels-like line', () => {
  assert.deepEqual(feelsLine({ actualC: 31, feelsC: 30, windKph: 30, humidity: 90 }), { gap: 'same', reason: null });
  assert.deepEqual(feelsLine({ actualC: 31, feelsC: 29, windKph: 30, humidity: 90 }), { gap: 'same', reason: null });
  assert.deepEqual(feelsLine({ actualC: 7, feelsC: 4, windKph: 15, humidity: 50 }), { gap: 'colder', reason: 'because of the wind' });
  assert.deepEqual(feelsLine({ actualC: 7, feelsC: 4, windKph: 14, humidity: 50 }), { gap: 'colder', reason: null });
  assert.deepEqual(feelsLine({ actualC: 30, feelsC: 33, windKph: 5, humidity: 60 }), { gap: 'hotter', reason: 'because of the humidity' });
  assert.deepEqual(feelsLine({ actualC: 30, feelsC: 33, windKph: 5, humidity: 59 }), { gap: 'hotter', reason: null });
});

test('Rule 3: humidity bands', () => {
  assert.equal(humidityLabel(29), 'Dry');
  assert.equal(humidityLabel(30), 'Comfortable');
  assert.equal(humidityLabel(59), 'Comfortable');
  assert.equal(humidityLabel(60), 'Humid');
  assert.equal(humidityLabel(79), 'Humid');
  assert.equal(humidityLabel(80), 'Very humid');
});

test('Rule 3: wind bands', () => {
  assert.equal(windLabel(5), 'Calm');
  assert.equal(windLabel(6), 'Light breeze');
  assert.equal(windLabel(19), 'Light breeze');
  assert.equal(windLabel(20), 'Breezy');
  assert.equal(windLabel(38), 'Breezy');
  assert.equal(windLabel(39), 'Strong wind');
  assert.equal(windLabel(61), 'Strong wind');
  assert.equal(windLabel(62), 'Gale');
});

test('Rule 3: UV bands (WHO)', () => {
  assert.equal(uvLevel(0), 'Low');
  assert.equal(uvLevel(2), 'Low');
  assert.equal(uvLevel(3), 'Moderate');
  assert.equal(uvLevel(5), 'Moderate');
  assert.equal(uvLevel(6), 'High');
  assert.equal(uvLevel(7), 'High');
  assert.equal(uvLevel(8), 'Very high');
  assert.equal(uvLevel(10), 'Very high');
  assert.equal(uvLevel(11), 'Extreme');
});

test('Rule 4A: temperature bands at every boundary', () => {
  const at = (c) => temperatureBand(c).band;
  assert.equal(at(36), 'scorching');
  assert.equal(at(35), 'warm');
  assert.equal(at(28), 'warm');
  assert.equal(at(27), 'pleasant');
  assert.equal(at(20), 'pleasant');
  assert.equal(at(19), 'cool');
  assert.equal(at(12), 'cool');
  assert.equal(at(11), 'chilly');
  assert.equal(at(3), 'chilly');
  assert.equal(at(2), 'freezing');
  assert.equal(at(-15), 'freezing');
});

test('Rule 4C: extra tip priority order', () => {
  assert.equal(extraTip({ sky: 'stormy', uv: 11, windKph: 80 }), 'Storms around: stay indoors if you can.');
  assert.equal(extraTip({ sky: 'dusty', uv: 11, windKph: 80 }), 'Dusty air: cover your nose and mouth outdoors.');
  assert.equal(extraTip({ sky: 'rainy', uv: 11, windKph: 80 }), 'Carry an umbrella.');
  assert.equal(extraTip({ sky: 'snowy', uv: 11, windKph: 80 }), 'Wear waterproof shoes.');
  assert.equal(extraTip({ sky: 'hazy', uv: 11, windKph: 80 }), 'Hazy air: consider a mask outdoors.');
  assert.equal(extraTip({ sky: 'sunny', uv: 6, windKph: 80 }), 'Strong sun: use sunscreen and a hat.');
  assert.equal(extraTip({ sky: 'sunny', uv: 5, windKph: 39 }), 'Strong winds: hold onto your hat.');
  assert.equal(extraTip({ sky: 'sunny', uv: 5, windKph: 38 }), null);
  assert.equal(extraTip({ sky: 'foggy', uv: 0, windKph: 0 }), null);
});

test('Rule 4B: title joins band and sky word; emoji is the sky emoji', () => {
  assert.deepEqual(advice({ feelsC: 30, sky: 'hazy', uv: 3, windKph: 11 }), {
    band: 'warm', emoji: '🌫️', title: 'Warm & Hazy', tip: 'Pleasant warmth, light layers work.', extra_tip: 'Hazy air: consider a mask outdoors.',
  });
  assert.equal(advice({ feelsC: 10, sky: 'clear', uv: 0, windKph: 0 }).title, 'Chilly & Clear');
  assert.equal(advice({ feelsC: 10, sky: 'clear', uv: 0, windKph: 0 }).emoji, '🌙');
});

test('PRD example: Mumbai, smoky haze -> Warm & Hazy (matches example response)', () => {
  const card = buildCard(provider());
  assert.deepEqual(card, {
    location: { name: 'Mumbai', region: 'Maharashtra', country: 'India', lat: 18.975, lon: 72.826, tz: 'Asia/Kolkata', local_time: '2026-12-20T15:04:00+05:30' },
    observed_at: '2026-12-20T15:00:00+05:30',
    temperature: { actual_c: 31, feels_like_c: 30, feels_gap: 'same', feels_reason: null },
    condition: { code: 1036, label: 'Smoky haze', sky: 'hazy', is_day: true, icon: 'https://cdn.weatherapi.com/weather/64x64/day/149.png' },
    humidity: { percent: 39, label: 'Comfortable' },
    wind: { kph: 11, label: 'Light breeze' },
    uv: { index: 3, level: 'Moderate' },
    advice: { band: 'warm', emoji: '🌫️', title: 'Warm & Hazy', tip: 'Pleasant warmth, light layers work.', extra_tip: 'Hazy air: consider a mask outdoors.' },
    meta: { source: 'WeatherAPI.com', stale: false, rules_version: RULES_VERSION },
  });
});

test('PRD example: London 7°C, feels 4°C, light drizzle -> Chilly & Rainy + umbrella', () => {
  const card = buildCard(provider({
    location: { name: 'London', region: 'City of London, Greater London', country: 'United Kingdom', tz_id: 'Europe/London', localtime: '2026-12-20 09:34', localtime_epoch: 1797759240 },
    current: { temp_c: 7, feelslike_c: 4, wind_kph: 13, humidity: 87, uv: 0, is_day: 1, condition: { text: 'Light drizzle', code: 1153, icon: '' } },
  }));
  assert.equal(card.advice.title, 'Chilly & Rainy');
  assert.equal(card.advice.emoji, '🌧️');
  assert.equal(card.advice.tip, 'Wear a warm jacket and layers.');
  assert.equal(card.advice.extra_tip, 'Carry an umbrella.');
  assert.equal(card.temperature.feels_gap, 'colder');
  assert.equal(card.temperature.feels_reason, null);
  assert.equal(card.location.local_time, '2026-12-20T09:34:00+00:00');
  assert.equal(card.condition.icon, null);
});

test('PRD example: raw 35.6°C reads as 36°C -> Scorching (rules use rounded numbers)', () => {
  const card = buildCard(provider({ current: { temp_c: 35.6, feelslike_c: 35.6, condition: { text: 'Sunny', code: 1000 } } }));
  assert.equal(card.temperature.actual_c, 36);
  assert.equal(card.advice.band, 'scorching');
  assert.equal(card.advice.title, 'Scorching & Sunny');
});

test('Rounding: UV 5.5 shows 6 and triggers the strong sun tip', () => {
  const card = buildCard(provider({ current: { uv: 5.5, condition: { text: 'Sunny', code: 1000 } } }));
  assert.equal(card.uv.index, 6);
  assert.equal(card.uv.level, 'High');
  assert.equal(card.advice.extra_tip, 'Strong sun: use sunscreen and a hat.');
});

test('Time: offsets for half-hour and negative zones', () => {
  assert.equal(utcOffsetMinutes('2026-12-20 15:04', 1797759240), 330);
  assert.equal(isoWithOffset(1797759240, -300), '2026-12-20T04:34:00-05:00');
  assert.equal(isoWithOffset(1797759240, 345), '2026-12-20T15:19:00+05:45');
});
