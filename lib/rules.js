// Sky Cred rules: every plain-word label, threshold and tip lives here.
// This is the single file the PM signs off (PRD "Back end: key logic").
// Every rule below has a unit test in test/rules.test.js.

export const RULES_VERSION = '2026-12-20';

// ---------------------------------------------------------------------------
// Rule 1: sky word and emoji, from the WeatherAPI.com condition code
// ---------------------------------------------------------------------------
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const SKY_CODES = {
  cloudy: [1003, 1006, 1009],
  hazy: [1012, 1033, 1036, 1039, 1042],
  dusty: [1015, 1018, 1021, 1024, 1027, 1045, 1048],
  foggy: [1030, 1135, 1147],
  rainy: [1063, 1072, 1150, 1153, 1168, 1171, ...range(1180, 1201), 1240, 1243, 1246],
  stormy: [1087, 1273, 1276, 1279, 1282],
  snowy: [1066, 1069, 1114, 1117, ...range(1204, 1237), ...range(1249, 1264)],
};

export const SKY = {
  sunny: { word: 'Sunny', emoji: '☀️' },
  clear: { word: 'Clear', emoji: '🌙' },
  cloudy: { word: 'Cloudy', emoji: '☁️' },
  hazy: { word: 'Hazy', emoji: '🌫️' },
  dusty: { word: 'Dusty', emoji: '💨' },
  foggy: { word: 'Foggy', emoji: '🌫️' },
  rainy: { word: 'Rainy', emoji: '🌧️' },
  stormy: { word: 'Stormy', emoji: '⛈️' },
  snowy: { word: 'Snowy', emoji: '❄️' },
};

const CODE_TO_SKY = new Map();
for (const [sky, codes] of Object.entries(SKY_CODES)) {
  for (const code of codes) CODE_TO_SKY.set(code, sky);
}

/** Returns the sky key (e.g. "hazy"). Code 1000 is "sunny" by day, "clear" at night. */
export function skyFromCode(code, isDay) {
  if (code === 1000) return isDay ? 'sunny' : 'clear';
  // Unknown codes fall back to "cloudy": neutral, and never claims sunshine.
  return CODE_TO_SKY.get(code) ?? 'cloudy';
}

// Short rewrite list (owned by design) for the few technical provider labels.
export const LABEL_REWRITES = {
  'thundery outbreaks possible': 'Storms possible',
  'thundery outbreaks in nearby': 'Storms nearby',
  'patchy rain possible': 'Chance of rain',
  'patchy rain nearby': 'Rain nearby',
  'patchy snow possible': 'Chance of snow',
  'patchy snow nearby': 'Snow nearby',
  'patchy sleet possible': 'Chance of sleet',
  'patchy sleet nearby': 'Sleet nearby',
  'patchy freezing drizzle possible': 'Chance of icy drizzle',
  'patchy freezing drizzle nearby': 'Icy drizzle nearby',
  'freezing drizzle': 'Icy drizzle',
  'heavy freezing drizzle': 'Heavy icy drizzle',
  'light freezing rain': 'Light icy rain',
  'moderate or heavy freezing rain': 'Heavy icy rain',
  'ice pellets': 'Hail-like ice',
  'light showers of ice pellets': 'Light icy showers',
  'moderate or heavy showers of ice pellets': 'Heavy icy showers',
  overcast: 'Overcast skies',
};

export function plainLabel(providerText) {
  const text = String(providerText ?? '').trim().replace(/\s+/g, ' ');
  return LABEL_REWRITES[text.toLowerCase()] ?? text;
}

// ---------------------------------------------------------------------------
// Rule 2: the feels-like line
// ---------------------------------------------------------------------------
export const FEELS_GAP_C = 3;
export const WIND_REASON_KPH = 15;
export const HUMIDITY_REASON_PERCENT = 60;

/** Inputs are the rounded numbers shown on the card. */
export function feelsLine({ actualC, feelsC, windKph, humidity }) {
  const diff = feelsC - actualC;
  if (diff <= -FEELS_GAP_C) {
    return {
      gap: 'colder',
      reason: windKph >= WIND_REASON_KPH ? 'because of the wind' : null,
    };
  }
  if (diff >= FEELS_GAP_C) {
    return {
      gap: 'hotter',
      reason: humidity >= HUMIDITY_REASON_PERCENT ? 'because of the humidity' : null,
    };
  }
  return { gap: 'same', reason: null };
}

// ---------------------------------------------------------------------------
// Rule 3: a plain word for each stat (first match wins, top to bottom)
// ---------------------------------------------------------------------------
export function humidityLabel(percent) {
  if (percent < 30) return 'Dry';
  if (percent < 60) return 'Comfortable';
  if (percent < 80) return 'Humid';
  return 'Very humid';
}

export function windLabel(kph) {
  if (kph < 6) return 'Calm';
  if (kph < 20) return 'Light breeze';
  if (kph < 39) return 'Breezy';
  if (kph < 62) return 'Strong wind';
  return 'Gale';
}

export function uvLevel(index) {
  if (index <= 2) return 'Low';
  if (index <= 5) return 'Moderate';
  if (index <= 7) return 'High';
  if (index <= 10) return 'Very high';
  return 'Extreme';
}

// ---------------------------------------------------------------------------
// Rule 4: what-to-wear advice
// ---------------------------------------------------------------------------
// Step A: temperature band from the (rounded) feels-like temperature.
export const BANDS = [
  { band: 'scorching', name: 'Scorching', min: 36, tip: 'Blazing hot: stay indoors at midday and drink plenty of water.' },
  { band: 'warm', name: 'Warm', min: 28, tip: 'Pleasant warmth, light layers work.' },
  { band: 'pleasant', name: 'Pleasant', min: 20, tip: 'Comfortable weather: wear what you like, with a light layer for later.' },
  { band: 'cool', name: 'Cool', min: 12, tip: 'A light jacket will serve you well.' },
  { band: 'chilly', name: 'Chilly', min: 3, tip: 'Wear a warm jacket and layers.' },
  { band: 'freezing', name: 'Freezing', min: -Infinity, tip: 'Bundle up tight: coat, scarf and gloves.' },
];

export function temperatureBand(feelsC) {
  return BANDS.find((b) => feelsC >= b.min);
}

// Step C: one extra tip (first match wins).
export const STRONG_UV = 6;
export const STRONG_WIND_KPH = 39;

export const EXTRA_TIPS = [
  { when: ({ sky }) => sky === 'stormy', tip: 'Storms around: stay indoors if you can.' },
  { when: ({ sky }) => sky === 'dusty', tip: 'Dusty air: cover your nose and mouth outdoors.' },
  { when: ({ sky }) => sky === 'rainy', tip: 'Carry an umbrella.' },
  { when: ({ sky }) => sky === 'snowy', tip: 'Wear waterproof shoes.' },
  { when: ({ sky }) => sky === 'hazy', tip: 'Hazy air: consider a mask outdoors.' },
  { when: ({ uv }) => uv >= STRONG_UV, tip: 'Strong sun: use sunscreen and a hat.' },
  { when: ({ windKph }) => windKph >= STRONG_WIND_KPH, tip: 'Strong winds: hold onto your hat.' },
];

export function extraTip(ctx) {
  return EXTRA_TIPS.find((r) => r.when(ctx))?.tip ?? null;
}

/** Steps A + B + C. Inputs are the rounded numbers shown on the card. */
export function advice({ feelsC, sky, uv, windKph }) {
  const b = temperatureBand(feelsC);
  const s = SKY[sky];
  return {
    band: b.band,
    emoji: s.emoji,
    title: `${b.name} & ${s.word}`,
    tip: b.tip,
    extra_tip: extraTip({ sky, uv, windKph }),
  };
}

// ---------------------------------------------------------------------------
// Putting it together: provider "current.json" payload -> Sky Cred card
// ---------------------------------------------------------------------------
const pad = (n) => String(Math.abs(n)).padStart(2, '0');

/** Offset in minutes between the place's wall clock and UTC, rounded to 15 min. */
export function utcOffsetMinutes(localtime, localtimeEpoch) {
  const asUtc = Date.parse(localtime.replace(' ', 'T') + ':00Z');
  const raw = (asUtc / 1000 - localtimeEpoch) / 60;
  return Math.round(raw / 15) * 15;
}

/** Epoch seconds -> "YYYY-MM-DDTHH:MM:00+05:30" in the place's own offset. */
export function isoWithOffset(epochSeconds, offsetMin) {
  const d = new Date((epochSeconds + offsetMin * 60) * 1000);
  const sign = offsetMin < 0 ? '-' : '+';
  const oh = pad(Math.trunc(Math.abs(offsetMin) / 60));
  const om = pad(Math.abs(offsetMin) % 60);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00${sign}${oh}:${om}`
  );
}

// Math.round rounds -2.5 to -2; that is fine for display and matches the card.
const whole = (n) => {
  const r = Math.round(Number(n));
  return Object.is(r, -0) ? 0 : r;
};

export function buildCard(provider) {
  const { location: loc, current: cur } = provider;

  // Round first, so the words always match the numbers on screen.
  const actualC = whole(cur.temp_c);
  const feelsC = whole(cur.feelslike_c);
  const windKph = whole(cur.wind_kph);
  const uv = whole(cur.uv);
  const humidity = whole(cur.humidity);
  const isDay = cur.is_day === 1 || cur.is_day === true;
  const code = Number(cur.condition?.code);
  const sky = skyFromCode(code, isDay);
  const feels = feelsLine({ actualC, feelsC, windKph, humidity });
  const offset = utcOffsetMinutes(loc.localtime, loc.localtime_epoch);
  const icon = cur.condition?.icon ? String(cur.condition.icon).replace(/^\/\//, 'https://') : null;

  return {
    location: {
      name: loc.name,
      region: loc.region || '',
      country: loc.country || '',
      lat: loc.lat,
      lon: loc.lon,
      tz: loc.tz_id,
      local_time: isoWithOffset(loc.localtime_epoch, offset),
    },
    observed_at: isoWithOffset(cur.last_updated_epoch, offset),
    temperature: { actual_c: actualC, feels_like_c: feelsC, feels_gap: feels.gap, feels_reason: feels.reason },
    condition: { code, label: plainLabel(cur.condition?.text), sky, is_day: isDay, icon },
    humidity: { percent: humidity, label: humidityLabel(humidity) },
    wind: { kph: windKph, label: windLabel(windKph) },
    uv: { index: uv, level: uvLevel(uv) },
    advice: advice({ feelsC, sky, uv, windKph }),
    meta: { source: 'WeatherAPI.com', stale: false, rules_version: RULES_VERSION },
  };
}
