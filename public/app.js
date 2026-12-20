// Sky Cred front end. It only displays what the Sky Cred API sends:
// no weather logic, thresholds or keys live here.

const CITIES = ['Mumbai', 'Delhi', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Pune', 'Ahmedabad', 'New York', 'London'];
const DEFAULT_CITY = 'Mumbai';
const REFRESH_AFTER_MS = 15 * 60 * 1000;
const CLIENT_TIMEOUT_MS = 10000;
const SUGGEST_MIN = 3;
const SUGGEST_DELAY_MS = 300;

const COPY = {
  loading: (city) => `Checking the sky over ${city}…`,
  not_found: "We couldn't find that city. Check the spelling or try a nearby city.",
  offline: "You're offline. Check your internet and tap Retry.",
  busy: "The sky's a bit busy right now. Try again in a minute.",
  stale: (time) => `Showing weather from ${time}; live data is delayed.`,
};

const $ = (id) => document.getElementById(id);
const els = {
  form: $('search-form'), input: $('q'), btn: $('search-btn'), list: $('suggestions'), chips: $('chips'),
  notice: $('notice'), noticeText: $('notice-text'), retry: $('retry-btn'), status: $('status'),
  skeleton: $('skeleton'), card: $('card'), loading: $('loading-text'), stale: $('stale-text'),
  city: $('city'), place: $('place'), localTime: $('local-time'), temp: $('temp'),
  icon: $('cond-icon'), label: $('cond-label'), feels: $('feels'),
  emoji: $('advice-emoji'), title: $('advice-title'), tip: $('advice-tip'), extra: $('advice-extra'),
  feedback: $('feedback'), thanks: $('fb-thanks'),
  humidity: $('humidity'), wind: $('wind'), uv: $('uv'), updated: $('updated'),
  humidityWord: $('humidity-word'), windWord: $('wind-word'), uvWord: $('uv-word'),
};

const state = {
  seq: 0,            // FE-7: only the newest request may render
  controller: null,
  loading: false,
  card: null,
  current: null,     // { q, label } of the card on screen
  lastRequest: null, // for Retry
  fetchedAt: 0,
  voted: false,
};

// ---------------------------------------------------------------- storage
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* private mode */ } },
};

// -------------------------------------------------------------- analytics
function track(event, props = {}) {
  const payload = JSON.stringify({ event, props });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon('/api/v1/events', new Blob([payload], { type: 'text/plain' }))) return;
  } catch { /* fall through */ }
  fetch('/api/v1/events', { method: 'POST', body: payload, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
}

// ---------------------------------------------------------------- helpers
const normalize = (q) => (/^id:\d+$/i.test(q) ? q.toLowerCase() : q.trim().replace(/\s+/g, ' ').toLowerCase());

/** "2026-12-20T15:04:00+05:30" -> "3:04 PM", read from the place's own clock. */
function time12(iso) {
  const m = /T(\d{2}):(\d{2})/.exec(iso || '');
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

function setChip(name) {
  for (const b of els.chips.querySelectorAll('.chip')) {
    b.setAttribute('aria-pressed', String(b.dataset.city === name));
  }
}

function updateButton() {
  els.btn.disabled = els.input.value.trim().length < 2;
}

// ---------------------------------------------------------------- notices
function showNotice(reason) {
  els.noticeText.textContent = COPY[reason];
  els.retry.hidden = reason === 'not_found'; // next step for not found is a new search
  els.retry.dataset.reason = reason;
  els.notice.hidden = false;
  els.notice.setAttribute('role', 'alert');
}

function hideNotice() {
  els.notice.hidden = true;
  els.notice.removeAttribute('role');
}

// ---------------------------------------------------------------- loading
function showLoading(label) {
  state.loading = true;
  els.status.textContent = COPY.loading(label);
  if (state.card) {
    els.card.classList.add('is-loading');
    els.card.setAttribute('aria-busy', 'true');
    els.loading.textContent = COPY.loading(label);
    els.loading.hidden = false;
  } else {
    els.skeleton.hidden = false;
  }
}

function stopLoading() {
  state.loading = false;
  els.card.classList.remove('is-loading');
  els.card.removeAttribute('aria-busy');
  els.loading.hidden = true;
  els.skeleton.hidden = true;
}

// ----------------------------------------------------------------- render
function render(card) {
  const { location: loc, temperature: t, condition: c, advice: a } = card;
  els.city.textContent = loc.name;
  els.place.textContent = [loc.region, loc.country].filter(Boolean).join(', ');
  els.place.hidden = !els.place.textContent;
  els.localTime.textContent = `Local time ${time12(loc.local_time)}`;

  els.temp.textContent = `${t.actual_c}°C`;
  if (c.icon) { els.icon.src = c.icon; els.icon.hidden = false; } else { els.icon.hidden = true; }
  els.icon.alt = c.label;
  els.label.textContent = c.label;

  els.feels.textContent = '';
  els.feels.append(`Feels like ${t.feels_like_c}°C`);
  if (t.feels_gap === 'colder' || t.feels_gap === 'hotter') {
    const strong = document.createElement('strong');
    strong.textContent = t.feels_gap === 'colder' ? 'Feels colder' : 'Feels hotter';
    els.feels.append(' · ', strong, t.feels_reason ? ` ${t.feels_reason}` : '');
  }

  els.emoji.textContent = a.emoji;
  els.emoji.setAttribute('aria-label', `${cap(c.sky)} sky`);
  els.title.textContent = a.title;
  els.tip.textContent = a.tip;
  els.extra.textContent = a.extra_tip || '';
  els.extra.hidden = !a.extra_tip;

  els.humidity.textContent = `${card.humidity.percent}%`;
  els.humidityWord.textContent = card.humidity.label;
  els.wind.textContent = `${card.wind.kph} km/h`;
  els.windWord.textContent = card.wind.label;
  els.uv.textContent = `UV ${card.uv.index}`;
  els.uvWord.textContent = card.uv.level;
  els.updated.textContent = `Updated ${time12(card.observed_at)}`;

  els.stale.hidden = !card.meta?.stale;
  els.stale.textContent = card.meta?.stale ? COPY.stale(time12(card.observed_at)) : '';

  // FE-14: one vote per card view
  state.voted = false;
  els.thanks.hidden = true;
  for (const b of els.feedback.querySelectorAll('button')) { b.disabled = false; b.removeAttribute('aria-pressed'); }

  els.skeleton.hidden = true;
  els.card.hidden = false;
  state.card = card;
}

// ----------------------------------------------------------------- search
async function search({ q, label, source }) {
  const seq = ++state.seq;
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, CLIENT_TIMEOUT_MS);

  state.lastRequest = { q, label, source };
  closeSuggestions();
  if (['typed', 'suggestion', 'chip'].includes(source)) track('search_submitted', { source });
  showLoading(label);
  const t0 = performance.now();

  try {
    const res = await fetch(`/api/v1/weather?q=${encodeURIComponent(normalize(q))}`, { signal: controller.signal });
    const body = await res.json().catch(() => null);
    if (seq !== state.seq) return; // a newer search has started: ignore this reply
    stopLoading();

    if (!res.ok || !body || body.error) {
      const code = body?.error?.code;
      fail(code === 'CITY_NOT_FOUND' || code === 'INVALID_QUERY' ? 'not_found' : 'busy');
      return;
    }

    hideNotice();
    render(body);
    state.current = { q, label: body.location.name };
    state.fetchedAt = Date.now();
    store.set('skycred:lastCity', { q, label: body.location.name, chip: CITIES.includes(label) ? label : null });
    store.set('skycred:lastCard', body);
    const cacheHit = Boolean(body.meta?.cache_hit) || res.headers.get('x-vercel-cache') === 'HIT';
    track('card_shown', { ms_from_submit: Math.round(performance.now() - t0), cache_hit: cacheHit, stale: Boolean(body.meta?.stale) });
    els.status.textContent = `${body.location.name}: ${body.temperature.actual_c}°C, ${body.advice.title}.`;
  } catch {
    if (seq !== state.seq) return;
    stopLoading();
    fail(timedOut ? 'busy' : 'offline');
  } finally {
    clearTimeout(timer);
  }
}

function fail(reason) {
  showNotice(reason);
  track('search_failed', { reason });
  // FE-17: if nothing is on screen, show the last card saved on this device.
  if (reason === 'offline' && !state.card) {
    const saved = store.get('skycred:lastCard');
    if (saved?.location) render(saved);
  }
}

// ------------------------------------------------------------ suggestions
let suggestTimer = 0;
let suggestSeq = 0;
let options = [];
let active = -1;

function closeSuggestions() {
  clearTimeout(suggestTimer);
  suggestSeq++;
  options = [];
  active = -1;
  els.list.hidden = true;
  els.list.textContent = '';
  els.input.setAttribute('aria-expanded', 'false');
  els.input.removeAttribute('aria-activedescendant');
}

function showSuggestions(results) {
  options = results;
  active = -1;
  els.list.textContent = '';
  results.forEach((r, i) => {
    const li = document.createElement('li');
    li.id = `opt-${i}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', 'false');
    li.textContent = r.label;
    li.addEventListener('mousedown', (e) => e.preventDefault());
    li.addEventListener('click', () => pick(i));
    els.list.append(li);
  });
  const open = results.length > 0;
  els.list.hidden = !open;
  els.input.setAttribute('aria-expanded', String(open));
}

function highlight(i) {
  active = i;
  [...els.list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
  if (i >= 0) els.input.setAttribute('aria-activedescendant', `opt-${i}`);
  else els.input.removeAttribute('aria-activedescendant');
}

function pick(i) {
  const r = options[i];
  if (!r) return;
  els.input.value = r.label;
  updateButton();
  setChip(null);
  search({ q: `id:${r.id}`, label: r.name, source: 'suggestion' });
}

function queueSuggestions() {
  clearTimeout(suggestTimer);
  const text = els.input.value.trim();
  if (text.length < SUGGEST_MIN) { closeSuggestions(); return; }
  const mySeq = ++suggestSeq;
  suggestTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/v1/cities?q=${encodeURIComponent(text.toLowerCase())}`);
      const body = await res.json();
      if (mySeq !== suggestSeq || els.input.value.trim() !== text) return;
      showSuggestions(Array.isArray(body.results) ? body.results.slice(0, 5) : []);
    } catch { /* suggestions are optional */ }
  }, SUGGEST_DELAY_MS);
}

// ----------------------------------------------------------------- events
function buildChips() {
  for (const name of CITIES) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.city = name;
    b.textContent = name;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => {
      els.input.value = name;
      updateButton();
      setChip(name);
      search({ q: name, label: name, source: 'chip' });
    });
    li.append(b);
    els.chips.append(li);
  }
}

els.input.addEventListener('input', () => {
  updateButton();
  setChip(null); // typing a new search clears the highlight
  queueSuggestions();
});

els.input.addEventListener('keydown', (e) => {
  if (els.list.hidden || !options.length) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); highlight((active + 1) % options.length); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active <= 0 ? options.length - 1 : active - 1); }
  else if (e.key === 'Escape') { closeSuggestions(); }
});

els.input.addEventListener('blur', () => setTimeout(closeSuggestions, 150));

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (active >= 0 && options[active]) { pick(active); return; }
  const q = els.input.value.trim().replace(/\s+/g, ' ');
  if (q.length < 2) return;
  els.input.value = q;
  search({ q, label: q, source: 'typed' });
});

els.retry.addEventListener('click', () => {
  track('retry_tapped', { reason: els.retry.dataset.reason || 'unknown' });
  if (state.lastRequest) search({ ...state.lastRequest, source: 'retry' });
});

els.feedback.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-vote]');
  if (!b || state.voted || !state.card) return;
  state.voted = true;
  track('advice_feedback', { vote: b.dataset.vote, band: state.card.advice.band, sky: state.card.condition.sky });
  for (const x of els.feedback.querySelectorAll('button')) x.disabled = true;
  b.setAttribute('aria-pressed', 'true');
  els.thanks.hidden = false;
});

// FE-13: refresh when the app regains focus and the card is over 15 minutes old.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || state.loading || !state.current) return;
  if (Date.now() - state.fetchedAt > REFRESH_AFTER_MS) search({ ...state.current, source: 'refresh' });
});

// ------------------------------------------------------------------ start
buildChips();
const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
track('app_opened', { entry_point: standalone ? 'home_screen' : 'direct' });

const last = store.get('skycred:lastCity'); // FE-6
const start = last?.q ? last : { q: DEFAULT_CITY, label: DEFAULT_CITY, chip: DEFAULT_CITY };
els.input.value = /^id:/i.test(start.q) ? start.label : start.q;
updateButton();
setChip(start.chip || null);
search({ q: start.q, label: start.label, source: 'initial' });
