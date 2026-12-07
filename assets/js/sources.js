/* sources.js — one function per data source.
   Every endpoint here was verified by direct request. See SOURCES.md for the
   full reference including the ones that are dead and why.

   All of these send usable CORS headers, so they run from the visitor's
   browser with no backend and no API key. Sources that need a server (stock
   quotes, his own timeline) are handled by the harvester and read from
   data/*.json instead. */

import { getJSON, getText, recordStatus } from './net.js';

export const CIK = {
  musk: '0001494730',
  tesla: '0001318605',
  spacex: '0001181412',
  intel: '0000050863',
};

/* ---------------- SEC ---------------- */

export async function secSubmissions(who) {
  const cik = CIK[who];
  return getJSON('sec:' + who, `https://data.sec.gov/submissions/CIK${cik}.json`, {
    cacheMs: 30 * 60 * 1000,
  });
}

/** Musk's own filings, newest first, decoded into readable rows. */
export async function muskFilings(limit = 8) {
  const r = await secSubmissions('musk');
  if (!r.ok) return r;
  const f = r.data?.filings?.recent;
  if (!f) return { ok: false, error: 'unexpected shape' };
  const out = [];
  for (let i = 0; i < f.form.length && out.length < limit; i++) {
    out.push({
      form: f.form[i],
      filed: f.filingDate[i],
      accession: f.accessionNumber[i],
      doc: f.primaryDocument[i],
      url: `https://www.sec.gov/Archives/edgar/data/${Number(CIK.musk)}/${String(
        f.accessionNumber[i]
      ).replace(/-/g, '')}/${f.primaryDocument[i]}`,
    });
  }
  return { ...r, data: out };
}

/** A single XBRL concept as a clean time series. */
export async function xbrlConcept(who, tag, taxonomy = 'us-gaap') {
  const cik = CIK[who];
  const r = await getJSON(
    `xbrl:${who}:${tag}`,
    `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${taxonomy}/${tag}.json`,
    { cacheMs: 6 * 60 * 60 * 1000 }
  );
  if (!r.ok) return r;
  const units = r.data?.units || {};
  const key = Object.keys(units)[0];
  const rows = (units[key] || [])
    .filter((x) => x.form && x.val != null)
    .sort((a, b) => String(a.end).localeCompare(String(b.end)));
  return { ...r, data: rows };
}

/* ---------------- CourtListener ---------------- */

export async function litigation(query, limit = 8) {
  const url =
    'https://www.courtlistener.com/api/rest/v4/search/?q=' +
    encodeURIComponent(query) +
    '&type=r&order_by=dateFiled%20desc';
  const r = await getJSON('courtlistener:' + query, url, { cacheMs: 60 * 60 * 1000 });
  if (!r.ok) return r;
  const res = (r.data?.results || []).slice(0, limit).map((x) => ({
    name: x.caseName,
    court: x.court_id || x.court,
    docket: x.docketNumber,
    filed: x.dateFiled,
    url: x.absolute_url ? 'https://www.courtlistener.com' + x.absolute_url : null,
  }));
  return { ...r, data: res, total: r.data?.count };
}

/* ---------------- NHTSA ---------------- */

export async function teslaRecalls(model, year) {
  const url = `https://api.nhtsa.gov/recalls/recallsByVehicle?make=tesla&model=${encodeURIComponent(
    model
  )}&modelYear=${year}`;
  const r = await getJSON(`nhtsa:recalls:${model}:${year}`, url, { cacheMs: 12 * 60 * 60 * 1000 });
  if (!r.ok) return r;
  return { ...r, data: r.data?.results || [] };
}

export async function teslaComplaints(model, year) {
  const url = `https://api.nhtsa.gov/complaints/complaintsByVehicle?make=tesla&model=${encodeURIComponent(
    model
  )}&modelYear=${year}`;
  const r = await getJSON(`nhtsa:cmpl:${model}:${year}`, url, { cacheMs: 6 * 60 * 60 * 1000 });
  if (!r.ok) return r;
  return { ...r, data: r.data?.results || [] };
}

/* ---------------- Texas Comptroller JETI ---------------- */

/** The Terafab incentive filings. Watching for a phase change here is the
    highest-signal cheap alert on the whole site. */
export async function jetiTerafab() {
  const r = await getJSON(
    'jeti',
    'https://api.comptroller.texas.gov/open-data/v1/tables/jeti',
    { cacheMs: 6 * 60 * 60 * 1000 }
  );
  if (!r.ok) return r;
  const rows = Array.isArray(r.data) ? r.data : r.data?.data || [];
  const tf = rows.filter((x) => JSON.stringify(x).toLowerCase().includes('terafab'));
  const phases = new Set();
  let docs = 0;
  let newest = null;
  for (const row of tf) {
    for (const group of row.files || []) {
      for (const [phase, list] of Object.entries(group || {})) {
        phases.add(phase);
        for (const d of list || []) {
          docs++;
          const p = parsePostedDate(d.posted_date);
          if (p && (!newest || p > newest)) newest = p;
        }
      }
    }
  }
  return {
    ...r,
    data: {
      applications: tf.length,
      ids: tf.map((x) => x.id).sort(),
      phases: [...phases].sort(),
      docs,
      newestDoc: newest,
      totalRows: rows.length,
      districts: [...new Set(tf.map((x) => x.school_district))],
    },
  };
}

function parsePostedDate(s) {
  if (!s) return null;
  const m = String(s).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? new Date(`${m[3]}-${m[1]}-${m[2]}T00:00:00Z`) : null;
}

/* ---------------- Greenhouse (hiring as a leading indicator) ---------------- */

export async function spacexJobs() {
  const r = await getJSON('greenhouse:spacex', 'https://api.greenhouse.io/v1/boards/spacex/jobs', {
    cacheMs: 12 * 60 * 60 * 1000,
  });
  if (!r.ok) return r;
  const jobs = r.data?.jobs || [];
  const re = /terafab|grimes|navasota|anderson\b|iola/i;
  const matched = jobs.filter((j) =>
    re.test((j.title || '') + ' ' + (j.location?.name || ''))
  );
  return {
    ...r,
    data: {
      total: jobs.length,
      terafab: matched.length,
      matched: matched.slice(0, 6).map((j) => ({
        title: j.title,
        loc: j.location?.name,
        url: j.absolute_url,
      })),
    },
  };
}

/* ---------------- Promise ledger ---------------- */

/** Hand-built and committed, so this panel has no upstream that can die.
    Routed through the same snapshot fallback as the harvester output so the
    ledger still works in the single-file build. */
export async function promises() {
  const r = await getJSON('promises', 'data/promises.json', { cacheMs: 60 * 60 * 1000 });
  if (r.ok) return r;
  const snap = globalThis.__YR_SNAPSHOT?.promises;
  if (!snap) return r;
  recordStatus('promises', 'snapshot', 'served from the build-time snapshot');
  return { ok: true, data: snap, stale: true, snapshot: true };
}

/* ---------------- Launches ---------------- */

/**
 * Launch schedule, with a fallback ladder.
 *
 * Both providers advertise CORS, but rocketlaunch.live's free tier caps at five
 * results and its throttled responses come back without CORS headers, which
 * fails in the browser even though curl succeeds. So Launch Library 2 leads and
 * rocketlaunch.live catches. The tier that answered is reported back so the UI
 * can show which one is in use.
 */
export async function nextLaunches() {
  const ll = await getJSON(
    'launchlibrary2',
    'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=10&hide_recent_previous=true',
    { cacheMs: 30 * 60 * 1000, timeoutMs: 20000 }
  );
  if (ll.ok && ll.data?.results?.length) {
    return {
      ...ll,
      tier: 'Launch Library 2',
      data: ll.data.results.map((l) => ({
        name: l.name,
        provider: l.launch_service_provider?.name,
        vehicle: l.rocket?.configuration?.name,
        pad: l.pad?.location?.name,
        t0: l.net ? new Date(l.net) : null,
        precision: l.net_precision?.name,
      })),
    };
  }

  const rl = await getJSON(
    'rocketlaunch.live',
    'https://fdo.rocketlaunch.live/json/launches/next/5',
    { cacheMs: 30 * 60 * 1000 }
  );
  if (!rl.ok) return { ok: false, error: 'both launch sources unreachable' };
  return {
    ...rl,
    tier: 'rocketlaunch.live (fallback)',
    data: (rl.data?.result || []).map((l) => ({
      name: l.name,
      provider: l.provider?.name,
      vehicle: l.vehicle?.name,
      pad: l.pad?.location?.name,
      t0: l.sort_date ? new Date(Number(l.sort_date) * 1000) : null,
      precision: l.date_str,
    })),
  };
}

/* ---------------- Starlink ---------------- */

/**
 * Starlink catalogue size.
 *
 * CelesTrak sends `Access-Control-Allow-Origin: *` but returns 403 to browser
 * requests, and the raw element set is 4.6 MB, which is the wrong thing to pull
 * into a page anyway. So the harvester fetches it server-side and commits a
 * small derived count. Reading it here is a same-origin request.
 */
export async function starlinkCount() {
  const h = await harvested('starlink');
  if (h.ok && h.data?.objects) {
    return { ok: true, data: { objects: h.data.objects, at: h.data.at }, stale: h.stale };
  }
  return { ok: false, error: 'needs harvester' };
}

/* ---------------- Weather at the launch sites ---------------- */

export async function forecast(id, office, gx, gy) {
  const r = await getJSON(
    'nws:' + id,
    `https://api.weather.gov/gridpoints/${office}/${gx},${gy}/forecast`,
    { cacheMs: 60 * 60 * 1000 }
  );
  if (!r.ok) return r;
  const p = r.data?.properties?.periods?.[0];
  if (!p) return { ok: false, error: 'no periods' };
  return {
    ...r,
    data: {
      name: p.name,
      temp: p.temperature,
      unit: p.temperatureUnit,
      wind: p.windSpeed,
      dir: p.windDirection,
      short: p.shortForecast,
      pop: p.probabilityOfPrecipitation?.value,
    },
  };
}

/* ---------------- GDELT: news tone and volume ---------------- */

/**
 * GDELT allows one request every five seconds per IP, so calls are queued.
 *
 * Its throttled response is an HTTP 429 carrying a plaintext scolding and, more
 * awkwardly, no CORS headers at all. The browser therefore reports a rate limit
 * as a CORS failure, which is a genuinely misleading error to debug. The queue
 * leaves a 6.5 second gap and retries once, because a reload landing inside the
 * window is otherwise enough to blank the whole state panel.
 */
const GDELT_GAP = 6500;
let gdeltChain = Promise.resolve();

function gdeltQueue(fn) {
  const run = gdeltChain.then(async () => {
    let r = await fn();
    if (!r.ok) {
      await new Promise((res) => setTimeout(res, GDELT_GAP));
      r = await fn();
    }
    return r;
  });
  gdeltChain = run.then(
    () => new Promise((r) => setTimeout(r, GDELT_GAP)),
    () => new Promise((r) => setTimeout(r, GDELT_GAP))
  );
  return run;
}

/**
 * News tone or volume series.
 *
 * Prefers the harvested file, because GDELT throttles per IP and its 429 has no
 * CORS header, so two open tabs are enough to knock an axis offline. Falls back
 * to calling GDELT directly so a fresh clone with no harvester still works.
 */
export async function gdeltSeries(kind) {
  const h = await harvested('gdelt');
  if (h.ok && Array.isArray(h.data?.[kind]) && h.data[kind].length) {
    return {
      ok: true,
      via: 'harvester',
      stale: h.stale,
      data: h.data[kind].map((p) => ({ date: new Date(p.date), value: p.value })),
    };
  }
  const mode = kind === 'tone' ? 'timelinetone' : 'timelinevol';
  const r = await gdeltTimeline('musk', '"elon musk"', mode, '12m');
  return { ...r, via: 'live' };
}

/** Recent coverage, harvested first for the same reason. */
export async function gdeltRecent() {
  const h = await harvested('gdelt');
  if (h.ok && h.data?.articles?.length) {
    return {
      ok: true,
      via: 'harvester',
      stale: h.stale,
      data: h.data.articles.map((a) => ({ ...a, seen: new Date(a.seen) })),
    };
  }
  const r = await gdeltArticles('musk', '"elon musk"', 8, '2d');
  return { ...r, via: 'live' };
}

export function gdeltTimeline(id, query, mode = 'timelinetone', timespan = '6m') {
  return gdeltQueue(() =>
    getJSON(
      'gdelt:' + id + ':' + mode,
      `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(
        query
      )}&mode=${mode}&format=json&timespan=${timespan}`,
      { cacheMs: 60 * 60 * 1000, timeoutMs: 30000 }
    ).then((r) => {
      if (!r.ok) return r;
      const series = r.data?.timeline?.[0]?.data || [];
      return {
        ...r,
        data: series.map((p) => ({
          date: gdeltDate(p.date),
          value: Number(p.value),
        })),
      };
    })
  );
}

export function gdeltArticles(id, query, max = 10, timespan = '3d') {
  return gdeltQueue(() =>
    getJSON(
      'gdelt:' + id + ':artlist',
      `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(
        query
      )}&mode=artlist&maxrecords=${max}&sort=datedesc&format=json&timespan=${timespan}`,
      { cacheMs: 30 * 60 * 1000, timeoutMs: 30000 }
    ).then((r) => {
      if (!r.ok) return r;
      const seen = new Set();
      const arts = [];
      for (const a of r.data?.articles || []) {
        const t = (a.title || '').trim();
        const k = t.toLowerCase().slice(0, 60);
        if (!t || seen.has(k)) continue;
        seen.add(k);
        arts.push({ title: t, url: a.url, domain: a.domain, seen: gdeltDate(a.seendate) });
      }
      return { ...r, data: arts };
    })
  );
}

function gdeltDate(s) {
  const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?/);
  if (!m) return null;
  return new Date(
    Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0))
  );
}

/* ---------------- Wikipedia attention ---------------- */

export async function pageviews(article, days = 365) {
  const end = new Date(Date.now() - 36 * 60 * 60 * 1000);
  const start = new Date(end.getTime() - days * 864e5);
  const f = (d) =>
    d.getUTCFullYear() +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    String(d.getUTCDate()).padStart(2, '0');
  const r = await getJSON(
    'wiki:' + article,
    `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(
      article
    )}/daily/${f(start)}/${f(end)}`,
    { cacheMs: 6 * 60 * 60 * 1000 }
  );
  if (!r.ok) return r;
  const items = (r.data?.items || []).map((x) => ({
    date: new Date(
      `${x.timestamp.slice(0, 4)}-${x.timestamp.slice(4, 6)}-${x.timestamp.slice(6, 8)}T00:00:00Z`
    ),
    value: x.views,
  }));
  return { ...r, data: items };
}

/* ---------------- Crypto ---------------- */

export async function doge() {
  const r = await getJSON(
    'coinbase:doge',
    'https://api.exchange.coinbase.com/products/DOGE-USD/ticker',
    { cacheMs: 60 * 1000 }
  );
  if (!r.ok) return r;
  return { ...r, data: { price: Number(r.data.price), time: r.data.time } };
}

/* ---------------- Harvester output (optional) ---------------- */

/**
 * Written by the GitHub Action.
 *
 * Network first, so a real deployment always shows live data. If there is no
 * data/ directory to fetch, which is the case for the single-file build shared
 * as a link, fall back to the snapshot baked in at build time. The snapshot is
 * a floor, never a substitute: it carries its own timestamp so the age shown on
 * the panel is the age of the data, not the age of the page view.
 */
export async function harvested(name) {
  const r = await getJSON('harvest:' + name, `data/${name}.json`, {
    cacheMs: 60 * 1000,
    timeoutMs: 8000,
  });
  const snap = globalThis.__YR_SNAPSHOT?.[name];

  /* A fresh network read always wins. But a last-known-good from an earlier
     visit must NOT beat a newer baked-in snapshot: that shadowing is what made
     the transmission panel show a week-old post while the bundle carried one
     from two hours earlier. Compare the timestamps and take the newer. */
  if (r.ok && !r.stale) return r;
  if (r.ok && r.stale && snap) {
    const tOf = (o) => +new Date(o?.at || o?.updated || 0) || 0;
    if (tOf(r.data) >= tOf(snap)) return r;
  } else if (r.ok) {
    return r;
  }
  if (!snap) return r;

  const at = snap.at || snap.updated || globalThis.__YR_SNAPSHOT_AT;
  const ageMs = at ? Date.now() - new Date(at).getTime() : null;
  recordStatus('harvest:' + name, 'snapshot', 'served from the build-time snapshot');
  return {
    ok: true,
    data: snap,
    stale: true,
    snapshot: true,
    ageMs: Number.isFinite(ageMs) ? ageMs : null,
  };
}

/** True when this build is running without a live harvester behind it. */
export function hasSnapshot() {
  return !!globalThis.__YR_SNAPSHOT && Object.keys(globalThis.__YR_SNAPSHOT).length > 0;
}

/** Delayed equity quotes. No keyless equity source sends CORS, so these can
    only come from the harvester. Always labelled delayed, never "live". */
export async function markets() {
  const h = await harvested('markets');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}

/** Boca Chica beach and road status: the best free Starship launch predictor. */
export async function starbase() {
  const h = await harvested('starbase');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}

/** Active flight restrictions. Starbase ones are typed HAZARDS, not SPACE
    OPERATIONS, so they are selected by location rather than by type. */
export async function tfr() {
  const h = await harvested('tfr');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}

/** Neuralink's only hard, dated, official record. */
export async function neuralink() {
  const h = await harvested('neuralink');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}

/** SpaceX federal awards: how much of it is taxpayer money. */
export async function federalAwards() {
  const h = await harvested('usaspending');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}

/** Company account posts, from the syndication widget backend. */
export async function venturePosts() {
  const h = await harvested('ventures');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}

/* ---------------- launch board ---------------- */

/**
 * SpaceX's next launches plus Starship's next and previous flights.
 *
 * Launch Library 2 allows 15 requests an hour per address on its free tier, and
 * this needs three. So a harvester copy under 45 minutes old is used as is, and
 * the live API is only asked when that copy is missing or old.
 */
export async function launchBoard() {
  const h = await harvested('launches');
  const age = h.ok && h.data?.at ? Date.now() - new Date(h.data.at).getTime() : Infinity;
  if (h.ok && age < 45 * 60 * 1000) {
    return { ok: true, data: h.data, tier: 'Launch Library 2 via harvester' };
  }

  const LL = 'https://ll.thespacedevs.com/2.3.0/launches';
  const slim = (l) => ({
    name: l.name,
    net: l.net,
    precision: l.net_precision?.name || null,
    status: l.status?.abbrev || null,
    statusName: l.status?.name || null,
    vehicle: l.rocket?.configuration?.name || (l.name || '').split('|')[0].trim(),
    pad: l.pad?.name || null,
    location: l.pad?.location?.name || null,
    mission: l.mission?.description || null,
  });
  const opt = { cacheMs: 20 * 60 * 1000, timeoutMs: 20000 };
  const [next, sn, sp] = await Promise.all([
    getJSON('ll2:spacex', `${LL}/upcoming/?limit=8&lsp__name=SpaceX&hide_recent_previous=true`, opt),
    getJSON('ll2:starship-next', `${LL}/upcoming/?limit=3&search=Starship`, opt),
    getJSON('ll2:starship-prev', `${LL}/previous/?limit=6&search=Starship`, opt),
  ]);
  if (next.ok && next.data?.results) {
    return {
      ok: true,
      tier: 'Launch Library 2, live',
      data: {
        at: new Date().toISOString(),
        spacex: next.data.results.map(slim),
        starshipNext: sn.ok ? (sn.data?.results || []).map(slim) : h.data?.starshipNext || [],
        starshipPrev: sp.ok ? (sp.data?.results || []).map(slim) : h.data?.starshipPrev || [],
        spacexLaunchesThisYear: h.data?.spacexLaunchesThisYear ?? null,
      },
    };
  }
  if (h.ok) return { ok: true, data: h.data, stale: true, tier: 'Launch Library 2 via harvester, stale' };
  return { ok: false, error: 'launch sources unreachable' };
}

/** Latest posts per project, built by the harvester from the post archive. */
export async function topics() {
  const h = await harvested('topics');
  if (!h.ok) return { ok: false, error: 'needs harvester' };
  return { ok: true, data: h.data, stale: h.stale };
}
