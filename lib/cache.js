// Small in-memory TTL cache. On Vercel each warm function instance keeps its
// own copy; the CDN (s-maxage headers set by the handlers) is the shared layer.
// The interface is tiny so it can be swapped for Redis/KV without other changes.

export class TtlCache {
  constructor({ maxEntries = 500, now = () => Date.now() } = {}) {
    this.map = new Map();
    this.maxEntries = maxEntries;
    this.now = now;
  }

  /** Returns { value, ageMs } or undefined if missing or older than maxAgeMs. */
  get(key, maxAgeMs) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    const ageMs = this.now() - entry.storedAt;
    if (ageMs > maxAgeMs) return undefined;
    return { value: entry.value, ageMs, storedAt: entry.storedAt };
  }

  set(key, value) {
    this.map.delete(key);
    this.map.set(key, { value, storedAt: this.now() });
    while (this.map.size > this.maxEntries) {
      this.map.delete(this.map.keys().next().value); // drop oldest
    }
  }

  clear() {
    this.map.clear();
  }
}

/** Cleaned-up query: lower case, trimmed, inner spaces collapsed. */
export function normalizeQuery(q) {
  return String(q ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export const placeKey = (lat, lon) => `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
