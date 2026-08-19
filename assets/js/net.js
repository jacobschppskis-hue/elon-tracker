/* net.js — fetching, caching, and the source health registry.
   Every request that reaches the network is recorded here, so the data health
   table in the footer is generated from what actually happened rather than
   from a hand-maintained list. */

export const health = new Map();

/** Let a caller correct a status after the fact, e.g. when a baked-in snapshot
    satisfies a request that the network could not. Without this the health
    table reports a source as DOWN while its panel is visibly rendering. */
export function recordStatus(id, status, detail) {
  const prev = health.get(id) || {};
  health.set(id, { ...prev, id, status, detail, at: Date.now() });
  window.dispatchEvent(new CustomEvent('health'));
}

function record(id, status, detail, ms) {
  health.set(id, { id, status, detail, ms, at: Date.now() });
  window.dispatchEvent(new CustomEvent('health'));
}

const MEM = new Map();

function cacheGet(key, maxAgeMs) {
  const m = MEM.get(key);
  if (m && Date.now() - m.at < maxAgeMs) return m.v;
  try {
    const raw = sessionStorage.getItem('yr:' + key);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (Date.now() - o.at >= maxAgeMs) return null;
    MEM.set(key, o);
    return o.v;
  } catch { return null; }
}

function cacheSet(key, v) {
  const o = { at: Date.now(), v };
  MEM.set(key, o);
  try { sessionStorage.setItem('yr:' + key, JSON.stringify(o)); } catch { /* quota, ignore */ }
}

/** Last-known-good store. Survives a source going down mid-session. */
function lkgSet(key, v) {
  try { localStorage.setItem('yr:lkg:' + key, JSON.stringify({ at: Date.now(), v })); } catch {}
}
function lkgGet(key) {
  try {
    const raw = localStorage.getItem('yr:lkg:' + key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/**
 * Fetch JSON with a timeout, session cache, and last-known-good fallback.
 * Never throws. Returns {ok, data, stale, ageMs, error}.
 */
export async function getJSON(id, url, opts = {}) {
  const {
    cacheMs = 5 * 60 * 1000,
    timeoutMs = 15000,
    init = {},
    parse = (r) => r.json(),
  } = opts;

  const key = id;
  const cached = cacheGet(key, cacheMs);
  if (cached !== null) {
    record(id, 'ok', 'cached', 0);
    return { ok: true, data: cached, stale: false, ageMs: 0 };
  }

  const t0 = performance.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...init, signal: ctl.signal, mode: 'cors' });
    clearTimeout(timer);
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await parse(res);
    cacheSet(key, data);
    lkgSet(key, data);
    record(id, 'ok', 'HTTP ' + res.status, ms);
    return { ok: true, data, stale: false, ageMs: 0 };
  } catch (e) {
    clearTimeout(timer);
    const ms = Math.round(performance.now() - t0);
    const reason = e.name === 'AbortError' ? 'timeout' : (e.message || 'failed');
    const lkg = lkgGet(key);
    if (lkg) {
      record(id, 'stale', reason + ', showing last known good', ms);
      return { ok: true, data: lkg.v, stale: true, ageMs: Date.now() - lkg.at, error: reason };
    }
    /* A harvester file that has never been written is an expected state on a
       fresh clone, not a broken source. Reporting it as DOWN would make the
       health dot cry wolf on day one. */
    const pending = id.startsWith('harvest:') && /404/.test(reason);
    record(id, pending ? 'pending' : 'down', pending ? 'harvester has not run yet' : reason, ms);
    return { ok: false, data: null, stale: false, error: reason, pending };
  }
}

export const getText = (id, url, opts = {}) =>
  getJSON(id, url, { ...opts, parse: (r) => r.text() });

/** Fetch several sources concurrently. One failure never blocks the others. */
export function all(tasks) {
  return Promise.all(tasks.map((t) => t.catch(() => ({ ok: false, data: null }))));
}
