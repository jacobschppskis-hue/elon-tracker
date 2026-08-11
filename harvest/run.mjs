/* run.mjs — the harvester.

   Fetches everything the browser cannot reach, either because the source sends
   no CORS headers, blocks browsers outright, or is too large to pull into a
   page. Writes small derived JSON into data/.

   No API keys. If a keyed source is ever added it must satisfy the four rules
   in SOURCES.md section 0, including having a keyless fallback beneath it.

   Every task is independent. One dead source never fails the run. */

import { get, writeJSON, readJSON, snowflakeToDate, looksFresh, sleep, UA, BROWSER_UA, nowISO } from './lib.mjs';

const OUT = 'data';
const results = [];

async function task(name, fn) {
  process.stdout.write(`\n[${name}]\n`);
  const t0 = Date.now();
  try {
    const r = await fn();
    results.push({ name, ok: r !== false, ms: Date.now() - t0 });
  } catch (e) {
    console.warn(`  FAILED: ${e.message}`);
    results.push({ name, ok: false, ms: Date.now() - t0, error: e.message });
  }
}

/* ---------------- Starlink ----------------
   CelesTrak sends CORS but 403s browsers, and the element set is 4.6 MB. Fetch
   it here and commit only the count and a small shell breakdown. */

await task('starlink', async () => {
  const txt = await get('https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json', {
    ua: BROWSER_UA,
    timeoutMs: 60000,
  });
  if (!txt) return false;
  const sats = Array.isArray(txt) ? txt : [];
  const shells = {};
  for (const s of sats) {
    const inc = Math.round(Number(s.INCLINATION) || 0);
    shells[inc] = (shells[inc] || 0) + 1;
  }
  await writeJSON(`${OUT}/starlink.json`, {
    at: nowISO(),
    objects: sats.length,
    shells: Object.fromEntries(Object.entries(shells).sort((a, b) => b[1] - a[1]).slice(0, 8)),
    source: 'celestrak.org GP element set',
  });
});

/* ---------------- Markets ----------------
   No keyless equity source sends CORS, so quotes must come from here.
   Yahoo's batch spark endpoint covers every ticker in one request; Nasdaq is
   the fallback. Both are delayed, and the UI labels them as such. */

const TICKERS = ['TSLA', 'SPCX', 'INTC', 'TSM', 'NVDA', 'AMAT', 'ASML', 'SPY', 'QQQ'];

await task('markets', async () => {
  let quotes = null;

  const spark = await get(
    `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${TICKERS.join(',')}&range=1d&interval=5m`,
    { ua: BROWSER_UA }
  );
  if (spark && typeof spark === 'object') {
    quotes = {};
    for (const [sym, v] of Object.entries(spark)) {
      const c = v?.close?.filter?.((x) => x != null) || [];
      const prev = v?.previousClose ?? v?.chartPreviousClose;
      const last = c.length ? c[c.length - 1] : null;
      if (last == null) continue;
      quotes[sym] = {
        price: last,
        prevClose: prev ?? null,
        changePct: prev ? ((last - prev) / prev) * 100 : null,
        spark: c.filter((_, i) => i % 3 === 0).slice(-40),
      };
    }
    if (!Object.keys(quotes).length) quotes = null;
  }

  if (!quotes) {
    console.warn('  Yahoo unavailable, falling back to Nasdaq per-symbol');
    quotes = {};
    for (const t of TICKERS.slice(0, 4)) {
      const j = await get(`https://api.nasdaq.com/api/quote/${t}/info?assetclass=stocks`, {
        ua: BROWSER_UA,
      });
      const d = j?.data;
      if (!d) continue;
      const num = (s) => Number(String(s || '').replace(/[$,%]/g, '')) || null;
      quotes[t] = {
        price: num(d.primaryData?.lastSalePrice),
        changePct: num(d.primaryData?.percentageChange),
        prevClose: null,
        spark: [],
      };
      await sleep(1200);
    }
  }

  if (!Object.keys(quotes).length) return false;
  await writeJSON(`${OUT}/markets.json`, {
    at: nowISO(),
    delayed: true,
    note: 'Delayed quotes. Not real time. Never presented as real time.',
    quotes,
  });
});

/* ---------------- Posts ----------------
   The hard problem. See SOURCES.md section 5.

   Venture accounts come from X's syndication widget backend, which is fresh for
   them. His own timeline is NOT taken from that endpoint: it returns HTTP 200
   with years-old posts, which would silently ship a broken tracker. Every entry
   is validated against wall clock before it is kept. */

const VENTURES = ['SpaceX', 'Tesla', 'Starlink', 'boringcompany', 'neuralink'];

await task('posts', async () => {
  const existing = (await readJSON(`${OUT}/posts.json`, { posts: [] })).posts || [];
  const seen = new Set(existing.map((p) => p.id));
  const fresh = [];

  for (const handle of VENTURES) {
    const html = await get(
      `https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}`,
      { ua: BROWSER_UA, json: false, timeoutMs: 25000 }
    );
    if (!html) continue;

    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) {
      console.warn(`  ${handle}: no __NEXT_DATA__ block`);
      continue;
    }
    let entries = [];
    try {
      const data = JSON.parse(m[1]);
      entries = data?.props?.pageProps?.timeline?.entries || [];
    } catch {
      console.warn(`  ${handle}: could not parse payload`);
      continue;
    }

    let kept = 0;
    let stale = 0;
    for (const e of entries) {
      const t = e?.content?.tweet;
      if (!t?.id_str) continue;
      const when = t.created_at ? new Date(t.created_at) : snowflakeToDate(t.id_str);
      if (!looksFresh(when, 120)) { stale++; continue; }
      if (seen.has(t.id_str)) continue;
      seen.add(t.id_str);
      fresh.push({
        id: t.id_str,
        handle,
        t: when.toISOString(),
        text: (t.full_text || t.text || '').slice(0, 600),
        url: `https://x.com/${handle}/status/${t.id_str}`,
        tier: 'INTERNAL',
      });
      kept++;
    }
    console.log(`  ${handle}: ${kept} new, ${stale} rejected as stale`);
    await sleep(9000);
  }

  const all = [...existing, ...fresh]
    .filter((p) => p.t)
    .sort((a, b) => new Date(b.t) - new Date(a.t))
    .slice(0, 4000);

  await writeJSON(`${OUT}/posts.json`, {
    at: nowISO(),
    note:
      'Append-only archive. Venture accounts only. His personal timeline is not ' +
      'available from a key-free source that can be relied on; see SOURCES.md.',
    handles: VENTURES,
    count: all.length,
    posts: all,
  });
});

/* ---------------- Starbase closures ----------------
   The 2026 Starship launch predictor. No CORS, Webflow markup, so parse
   defensively and never assume a selector survives a redesign. */

await task('starbase', async () => {
  const html = await get('https://www.starbase.texas.gov/beach-road-access', {
    ua: BROWSER_UA,
    json: false,
  });
  if (!html) return false;
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const status = /Boca Chica Beach is (open|closed)/i.exec(text);
  const orders = [...html.matchAll(/MAYORAL[_\s-]*CLOSURE[_\s-]*ORDER[_\s-]*(\d{4})-(\d+)/gi)]
    .map((x) => `${x[1]}-${x[2]}`);
  await writeJSON(`${OUT}/starbase.json`, {
    at: nowISO(),
    beach: status ? status[1].toLowerCase() : 'unknown',
    latestOrder: orders.length ? orders.sort().at(-1) : null,
    orderCount: new Set(orders).size,
    source: 'starbase.texas.gov/beach-road-access',
  });
});

/* ---------------- run report ---------------- */

await writeJSON(`${OUT}/health.json`, { at: nowISO(), tasks: results });

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} tasks produced data`);
if (failed.length) console.log('degraded: ' + failed.map((f) => f.name).join(', '));

/* Exit 0 even when sources fail. A partial harvest is the normal case and must
   not turn the scheduled workflow red, because a red workflow gets ignored and
   then disabled. */
process.exit(0);
