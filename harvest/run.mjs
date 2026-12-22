/* run.mjs — the harvester.

   Fetches everything the browser cannot reach, either because the source sends
   no CORS headers, blocks browsers outright, or is too large to pull into a
   page. Writes small derived JSON into data/.

   No API keys. If a keyed source is ever added it must satisfy the four rules
   in SOURCES.md section 0, including having a keyless fallback beneath it.

   Every task is independent. One dead source never fails the run. */

import { get, setDeadline, writeJSON, readJSON, snowflakeToDate, looksFresh, sleep, UA, BROWSER_UA, nowISO } from './lib.mjs';

const OUT = 'data';
const results = [];

/* ONLY=posts:elonmusk,markets runs just those tasks, for a quick refresh. */
const ONLY = (process.env.ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);

/* Each task gets a time limit (three minutes unless it says otherwise). The
   workflow stops the harvest at 14 minutes. Before this limit, a quote source that
   hung used 8 of them on every run, and whatever came after it never updated. */
async function task(name, fn, { maxMs = 180000 } = {}) {
  if (ONLY.length && !ONLY.includes(name)) return;
  process.stdout.write(`\n[${name}]\n`);
  const t0 = Date.now();
  setDeadline(maxMs);
  try {
    const r = await fn();
    results.push({ name, ok: r !== false, ms: Date.now() - t0 });
  } catch (e) {
    console.warn(`  FAILED: ${e.message}`);
    results.push({ name, ok: false, ms: Date.now() - t0, error: e.message });
  } finally {
    setDeadline(null);
  }
  /* Written after every task, so a run that is cut short still says how far it got. */
  if (!ONLY.length) await writeJSON(`${OUT}/health.json`, { at: nowISO(), tasks: results });
}

/* ---------------- Starlink ----------------
   CelesTrak sends CORS but 403s browsers, and the element set is 4.6 MB. Fetch
   it here and commit only the count and a small shell breakdown. */

await task('starlink', async () => {
  const txt = await get('https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json', {
    ua: BROWSER_UA,
    timeoutMs: 60000,
    retryOn403: true,
    tries: 4,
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

/* ---------------- Posts ----------------
   The hard problem. See SOURCES.md section 5.

   Venture accounts come from X's syndication widget backend, which is fresh for
   them. His own timeline is NOT taken from that endpoint: it returns HTTP 200
   with years-old posts, which would silently ship a broken tracker. Every entry
   is validated against wall clock before it is kept. */

const VENTURES = ['SpaceX', 'Tesla', 'Starlink', 'boringcompany', 'neuralink'];

/** "Aug 6, 2026 · 2:50 PM UTC" */
function parseNitterDate(s) {
  if (!s) return null;
  const m = s.match(/([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})\s*·\s*(\d{1,2}):(\d{2})\s*(AM|PM)/);
  if (!m) return null;
  const months = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  let h = Number(m[4]) % 12;
  if (m[6] === 'PM') h += 12;
  const d = new Date(Date.UTC(Number(m[3]), months[m[1]], Number(m[2]), h, Number(m[5])));
  return Number.isFinite(d.getTime()) ? d : null;
}

function decodeEntities(s) {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .trim();
}

/* His own timeline. The syndication endpoint cannot be used for this: it
   answers HTTP 200 with years-old posts. xcancel is the only key-free source
   verified to return his current posts, and it is a single volunteer-run
   instance, so everything it yields is appended to a permanent archive. */
function parseTimeline(html, seen) {
  const out = [];
  const blocks = html.split('<div class="timeline-item');
  for (const b of blocks.slice(1)) {
    const isRetweet = /retweet-header/.test(b);
    const link = b.match(/href="\/([A-Za-z0-9_]+)\/status\/(\d+)/);
    if (!link) continue;
    const [, author, id] = link;

    const dateAttr = b.match(/title="([A-Z][a-z]{2} \d{1,2}, \d{4}[^"]*)"/);
    let when = parseNitterDate(dateAttr?.[1]);
    if (!when) when = snowflakeToDate(id);
    if (!looksFresh(when, 800)) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    const body = b.match(/<div class="tweet-content media-body"[^>]*>([\s\S]*?)<\/div>/);
    out.push({
      id,
      handle: 'elonmusk',
      author,
      t: when.toISOString(),
      text: decodeEntities(body?.[1] || '').slice(0, 600),
      url: `https://x.com/${author}/status/${id}`,
      retweet: isRetweet,
      tier: 'SCRAPE',
    });
  }
  return { posts: out, items: blocks.length - 1 };
}

/* Elon Musk Archive: the primary source for his own timeline.
 *
 * The Nitter network finally closed. All ten instances on the official tracker
 * are dead or behind an Anubis proof-of-work wall, and xcancel stopped
 * answering entirely (an external proxy gets a 522 to its origin, so it is down
 * rather than blocking us).
 *
 * This replaced it and is better in every way that matters here: no key, no
 * rate limit, `Access-Control-Allow-Origin: *`, and 86,000 posts going back to
 * 2010 instead of one page of recent ones. The entry id IS the Snowflake id, so
 * exact time-of-day comes free even though the API only exposes a date. That is
 * what makes NOCTURNAL and the circadian chart possible at all.
 *
 * Deep history also removes the "wait 30 days for a baseline" problem: the axes
 * can rank against a real trailing year from the first run.
 */
/** Newest-first, one entry per id. The archive and the mirror tier overlap by
    design, so merging without this duplicates every post they both saw. */
function mergePosts(...lists) {
  const byId = new Map();
  for (const list of lists) {
    for (const p of list || []) {
      if (!p?.id || !p.t) continue;
      const prev = byId.get(p.id);
      // Prefer the entry that actually carries text.
      if (!prev || (!prev.text && p.text)) byId.set(p.id, p);
    }
  }
  return [...byId.values()].sort((a, b) => new Date(b.t) - new Date(a.t));
}

const ARCHIVE = 'https://elonmuskarchive.org/agents';

/**
 * Derive everything the state axes and the circadian chart need, so the browser
 * never downloads the whole archive.
 *
 * Local time is fixed to UTC-5. He is not always in that zone, and the honest
 * alternative would be to infer it, but a fixed offset at least makes
 * "midnight to 05:00" mean one consistent thing across the whole series rather
 * than drifting with his travel.
 */
const TZ_OFFSET_HOURS = -5;

async function writeSeries(ids) {
  const mine = ids
    .map((id) => snowflakeToDate(id))
    .filter((t) => t && Number.isFinite(t.getTime()))
    .map((t) => ({ t: t.toISOString() }));
  if (!mine.length) return;

  const daily = new Map();
  const nightly = new Map();
  const hourHist = new Array(24).fill(0);

  for (const p of mine) {
    const t = new Date(p.t);
    const local = new Date(t.getTime() + TZ_OFFSET_HOURS * 3600e3);
    const day = local.toISOString().slice(0, 10);
    daily.set(day, (daily.get(day) || 0) + 1);
    const h = local.getUTCHours();
    hourHist[h]++;
    if (h < 5) nightly.set(day, (nightly.get(day) || 0) + 1);
  }

  // Fill every day in range: a day he posted nothing is a real zero.
  const days = [...daily.keys()].sort();
  const from = new Date(days[0] + 'T00:00:00Z');
  const to = new Date(days[days.length - 1] + 'T00:00:00Z');
  const series = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 864e5) {
    const k = new Date(t).toISOString().slice(0, 10);
    series.push({ d: k, n: daily.get(k) || 0, night: nightly.get(k) || 0 });
  }

  // Individual stamps for the circadian chart, recent window only.
  const cutoff = Date.now() - 120 * 864e5;
  const stamps = mine
    .filter((p) => +new Date(p.t) >= cutoff)
    .map((p) => Math.round(+new Date(p.t) / 1000))
    .sort((a, b) => a - b);

  await writeJSON(`${OUT}/series.json`, {
    at: nowISO(),
    tzOffsetHours: TZ_OFFSET_HOURS,
    note:
      'Daily post counts derived from the full archive so the browser does not have to download ' +
      'it. `night` counts posts between midnight and 05:00 local. `stamps` are epoch seconds for ' +
      'the last 120 days, for the circadian chart.',
    totalPosts: mine.length,
    days: series.length,
    from: series[0]?.d,
    to: series[series.length - 1]?.d,
    hourHistogram: hourHist,
    series,
    stamps,
  });
}

async function archiveMonth(year, month) {
  const out = [];
  let url =
    `${ARCHIVE}/index?type=posts&year=${year}&month=${String(month).padStart(2, '0')}` +
    `&list=1&fields=id,date,title`;
  let guard = 0;
  while (url && guard++ < 12) {
    const j = await get(url, { ua: UA, tries: 2, timeoutMs: 30000 });
    if (!j?.entries) break;
    out.push(...j.entries);
    url = j.pagination?.hasMore ? j.pagination.nextUrl : null;
    if (url) await sleep(700);
  }
  return out;
}

await task('posts:elonmusk', async () => {
  const prev = await readJSON(`${OUT}/posts.json`, { posts: [] });
  const existing = prev.posts || [];
  const found = [];

  /* The durable store is a bare list of post ids, and nothing else.
     posts.json holds only the 400 recent posts the page shows, so it cannot be
     the memory: rebuilding the daily series from it would collapse a year of
     history into whatever the display slice happens to hold. A Snowflake id
     encodes its own creation instant, so ids alone reconstruct every timestamp,
     and 18,500 of them cost ~370 KB against 5.5 MB for the posts themselves. */
  const idStore = await readJSON(`${OUT}/post-ids.json`, { ids: [] });
  const seen = new Set(idStore.ids || []);
  const before = seen.size;

  /* Only sweep the whole history when the archive is genuinely thin. After that
     the current and previous month are enough, which is two or three requests
     per run. The site's robots.txt notes one crawler making 185,000 requests in
     a day against 80 human visits; do not be that. */
  /* Measure depth from the derived series, which knows the true span. Reading
     it from posts.json would measure the 400-post display slice instead, see
     12 days, and re-run the full 14-month backfill on every single harvest. */
  const prevSeries = await readJSON(`${OUT}/series.json`, null);
  const haveDays = prevSeries?.days || 0;
  const backfill = haveDays < 300;

  /* A long outage leaves a hole that the two-month sweep never reaches: the
     harvester stopped in August, restarted in December, and would have recorded
     September and October as silence. So any of the last 14 months holding
     almost no ids is swept again, however deep the archive looks overall. */
  const perMonth = new Map();
  for (const id of seen) {
    const t = snowflakeToDate(id);
    if (!t) continue;
    const k = t.toISOString().slice(0, 7);
    perMonth.set(k, (perMonth.get(k) || 0) + 1);
  }

  const now = new Date();
  const months = [];
  const holes = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const k = d.toISOString().slice(0, 7);
    const thin = (perMonth.get(k) || 0) < 30;
    if (i < Math.max(2, Number(process.env.SWEEP_MONTHS) || 0) || backfill || thin) {
      months.push([d.getUTCFullYear(), d.getUTCMonth() + 1]);
      if (i >= 2 && thin) holes.push(k);
    }
  }
  if (backfill) console.log(`  archive thin (${haveDays.toFixed(0)}d), backfilling 14 months`);
  if (holes.length) console.log(`  holes in the archive, refilling: ${holes.join(', ')}`);

  let fetched = 0;
  /* Rebuilt from the freshest months every run, not appended to. The display
     slice can only ever grow from newly-discovered ids, so appending leaves it
     frozen at whatever it happened to hold once the backfill has seen
     everything. These are the posts the page shows, so they must be re-derived
     from what the archive currently reports as most recent. */
  const display = [];

  for (const [y, m] of months) {
    const entries = await archiveMonth(y, m);
    fetched += entries.length;
    for (const e of entries) {
      const id = String(e.id || '').replace(/^x-/, '');
      if (!/^\d{15,}$/.test(id)) continue;
      const t = snowflakeToDate(id);
      if (!t || !looksFresh(t, 6000)) continue;

      const post = {
        id,
        handle: 'elonmusk',
        author: 'elonmusk',
        t: t.toISOString(),
        text: (e.title || '').slice(0, 600),
        url: `https://x.com/elonmusk/status/${id}`,
        retweet: false,
        tier: 'ARCHIVE',
      };
      display.push(post);
      if (seen.has(id)) continue;
      seen.add(id);
      found.push(post);
    }
    await sleep(500);
  }
  console.log(`  archive: ${fetched} entries seen, ${found.length} new`);

  /* Topic index: the last few things he posted about each project. The display
     slice holds about nine days, so a subject he raises once a month would
     otherwise never show. Merged with the previous index, so it only deepens. */
  const TOPICS = {
    starship: /starship|super heavy|starbase|raptor|mechazilla|booster catch/i,
    louisiana: /louisiana|pecan island|vermilion/i,
    terafab: /terafab|tera fab|\bfabs?\b|\bchips?\b|\bAI[5678]\b|semiconductor|wafer|lithograph/i,
    tesla: /\btesla\b|cybercab|robotaxi|\bFSD\b|cybertruck|model [3ysx]\b|giga ?(texas|shanghai|berlin|nevada)/i,
    optimus: /optimus/i,
    xai: /\bgrok|\bxai\b|colossus|macrohard/i,
    starlink: /starlink/i,
    neuralink: /neuralink|blindsight|telepathy/i,
  };
  const prevTopics = (await readJSON(`${OUT}/topics.json`, {})).topics || {};
  const topics = {};
  for (const [k, re] of Object.entries(TOPICS)) {
    const hits = display.filter((p) => p.text && re.test(p.text));
    const byId = new Map();
    for (const p of [...(prevTopics[k] || []), ...hits]) byId.set(p.id, { id: p.id, t: p.t, text: p.text, url: p.url });
    topics[k] = [...byId.values()].sort((a, b) => new Date(b.t) - new Date(a.t)).slice(0, 12);
  }
  await writeJSON(`${OUT}/topics.json`, {
    at: nowISO(),
    note: 'Latest posts per project, matched by keyword on the post text. A match is a mention, not an endorsement.',
    topics,
  });

  console.log(`  id store: ${before} -> ${seen.size}`);
  await writeJSON(`${OUT}/post-ids.json`, {
    at: nowISO(),
    note:
      'Durable memory for the timeline. Ids only: a Snowflake id encodes its own creation ' +
      'instant, so the full daily series is reconstructed from these without storing any text.',
    count: seen.size,
    ids: [...seen].sort(),
  });

  if (found.length || existing.length) {
    const all = mergePosts(display, existing, found);

    /* A full year of his posting is 5.5 MB with the text attached, which is far
       too much to send to every visitor or to bake into the shareable build.
       The axes only ever need counts, so derive them here and ship a file that
       is three orders of magnitude smaller. Text is kept only for the handful
       of recent posts the page actually displays. */
    await writeSeries([...seen]);
    const recent = all.slice(0, 400);

    await writeJSON(`${OUT}/posts.json`, {
      at: nowISO(),
      collectedVia: 'elonmuskarchive.org',
      collectionFailedAt: null,
      note:
        'Append-only archive of his own posts, primary source elonmuskarchive.org (no key, no ' +
        'rate limit, open CORS). Exact times are decoded from the Snowflake id, since the API ' +
        'exposes only a date. Nitter mirrors are kept as a supplementary tier but the whole ' +
        'network is currently walled.',
      count: seen.size,
      shown: recent.length,
      firstSeen: all.length ? all[all.length - 1].t : null,
      posts: recent,
    });
    return true;
  }
  return false;
});

/* Supplementary tier, kept because it can be fresher by minutes than the
   archive's sync. Every instance is currently walled, which is why it is no
   longer the primary. */
/* ---------------- Post context ----------------
   A post that reads "True" or "double that number" means nothing without the
   post it answers. X's single-post endpoint is keyless and, unlike the timeline
   one, accurate: it returns the post he replied to or quoted, with its text.
   Each id is asked once and remembered, so a run only fetches what is new. */

await task('posts:context', async () => {
  const posts = (await readJSON(`${OUT}/posts.json`, { posts: [] })).posts || [];
  const topics = (await readJSON(`${OUT}/topics.json`, { topics: {} })).topics || {};
  const prev = (await readJSON(`${OUT}/context.json`, { ctx: {} })).ctx || {};

  const wanted = [];
  const seenIds = new Set();
  const want = (id) => { if (id && !seenIds.has(id)) { seenIds.add(id); wanted.push(id); } };
  posts.slice(0, 60).forEach((x) => want(x.id));
  Object.values(topics).forEach((list) => list.forEach((x) => want(x.id)));
  posts.slice(60, 400).forEach((x) => want(x.id));

  const token = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const person = (t) => ({
    handle: t?.user?.screen_name || null,
    name: t?.user?.name || null,
    text: String(t?.text || '').replace(/https:\/\/t\.co\/\w+/g, '').trim().slice(0, 420),
    url: t?.user?.screen_name && t?.id_str ? `https://x.com/${t.user.screen_name}/status/${t.id_str}` : null,
  });

  const ctx = {};
  for (const id of wanted) if (prev[id]) ctx[id] = prev[id];

  const max = Number(process.env.CONTEXT_MAX) || 60;
  let asked = 0, got = 0, misses = 0;
  for (const id of wanted) {
    if (ctx[id]) continue;
    if (asked >= max || misses >= 8) break;
    asked++;
    const j = await get(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token(id)}&lang=en`, {
      ua: BROWSER_UA,
      tries: 1,
      timeoutMs: 12000,
    });
    if (!j || typeof j !== 'object' || !j.id_str) { misses++; await sleep(400); continue; }
    misses = 0;
    got++;
    const to = j.quoted_tweet ? person(j.quoted_tweet) : j.parent ? person(j.parent) : null;
    ctx[id] = {
      kind: j.quoted_tweet ? 'quote' : j.in_reply_to_screen_name ? 'reply' : 'own',
      to: to || (j.in_reply_to_screen_name ? { handle: j.in_reply_to_screen_name, name: null, text: '', url: null } : null),
      likes: j.favorite_count ?? null,
      replies: j.conversation_count ?? null,
      media: (j.mediaDetails || []).length || 0,
    };
    await sleep(300);
  }
  console.log(`  context: ${got}/${asked} fetched, ${Object.keys(ctx).length} of ${wanted.length} posts covered`);
  if (!Object.keys(ctx).length) return false;
  await writeJSON(`${OUT}/context.json`, {
    at: nowISO(),
    note: 'What each of his posts was answering or quoting, from X\'s public single-post endpoint. Other people\'s text is clipped.',
    ctx,
  });
});

await task('posts:mirrors', async () => {
  const existing = (await readJSON(`${OUT}/posts.json`, { posts: [] })).posts || [];
  const seen = new Set(existing.map((p) => p.id));
  const found = [];

  /* No historical backfill is possible here, and this is worth knowing before
     you try. xcancel serves the first profile page freely, but every ?cursor=
     pagination request returns an anti-bot interstitial ("Verifying your
     browser") instead of a timeline. Diagnosed by fetching a cursor URL
     directly: HTTP 200, 11 KB, zero timeline items.

     So the archive accumulates forward only. At a 15 minute cadence nothing is
     missed going forward, but the behavioural axes genuinely cannot rank until
     enough days have passed, and the UI says so rather than pretending. */
  /* One mirror is not a source, it is a coin flip. xcancel began resetting
     connections outright, and the fallbacks fail in three different ways, so
     the harvester walks a ladder and takes the first that returns a real
     timeline. Mirrors come and go; add to this list rather than editing logic. */
  const MIRRORS = [
    'https://xcancel.com',
    'https://nitter.tiekoetter.com',
    'https://nitter.poast.org',
    'https://lightbrd.com',
    'https://nitter.privacydev.net',
  ];

  /* A mirror that is up is not a mirror that works. Anubis and Cloudflare both
     answer HTTP 200 with a proof-of-work page, and a parser pointed at one
     finds zero posts and reports it as him having gone quiet. Silence and
     failure must never produce the same output, so a page only counts if it
     actually contains timeline markup. */
  const isChallenge = (h) =>
    /making sure you'?re not a bot|anubis|verifying your browser|antibot-ref-id|just a moment|enable javascript/i.test(
      h.slice(0, 4000)
    );

  let html = null;
  let usedMirror = null;
  const attempts = [];

  for (const base of MIRRORS) {
    const body = await get(`${base}/elonmusk`, { ua: BROWSER_UA, json: false, timeoutMs: 25000, tries: 1 });
    if (!body) {
      attempts.push(`${base}: unreachable`);
      continue;
    }
    if (isChallenge(body)) {
      attempts.push(`${base}: anti-bot wall`);
      continue;
    }
    if (!body.includes('timeline-item')) {
      attempts.push(`${base}: no timeline markup (${(body.length / 1024).toFixed(0)} KB)`);
      continue;
    }
    html = body;
    usedMirror = base;
    attempts.push(`${base}: ok`);
    break;
  }

  for (const a of attempts) console.log(`  ${a}`);

  if (!html) {
    /* Not a collection failure any more: the archive above is the primary
       source and has already written. Record that the mirrors are walled and
       leave posts.json alone. */
    console.warn('  every mirror walled; archive tier already supplied the data');
    const prev = await readJSON(`${OUT}/posts.json`, null);
    if (prev) {
      await writeJSON(`${OUT}/posts.json`, { ...prev, mirrorsWalledAt: nowISO(), mirrorAttempts: attempts });
    }
    return false;
  }

  const { posts } = parseTimeline(html, seen);
  found.push(...posts);
  console.log(`  elonmusk: ${found.length} new via ${usedMirror}`);

  /* posts.json holds only the recent slice the page displays; the archive task
     owns the real totals. Merge into that slice without touching `count`, or
     the supplementary tier silently reports the whole archive as 400 posts. */
  const prevFile = await readJSON(`${OUT}/posts.json`, {});
  const all = mergePosts(existing, found).slice(0, 400);

  await writeJSON(`${OUT}/posts.json`, {
    ...prevFile,
    at: nowISO(),
    collectedVia: `${usedMirror} + archive`,
    mirrorAttempts: attempts,
    collectionFailedAt: null,
    note:
      'Append-only archive. His own posts come from Nitter-class mirrors, tried in order. ' +
      'A page counts only if it contains real timeline markup, so an anti-bot wall is recorded ' +
      'as a collection failure rather than as an absence of posts. Timestamps are validated ' +
      'against wall clock and cross-checked against the Snowflake ID.',
    shown: all.length,
    posts: all,
  });
  return true;
});

await task('posts:ventures', async () => {
  const existing = (await readJSON(`${OUT}/ventures.json`, { posts: [] })).posts || [];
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

  await writeJSON(`${OUT}/ventures.json`, {
    at: nowISO(),
    note: 'Company accounts, from the X syndication widget backend.',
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

/* ---------------- Neuralink clinical trials ----------------
   The only hard, dated, official record of Neuralink's progress. Everything
   else about it is a claim on a stage. */

await task('neuralink', async () => {
  const j = await get(
    'https://clinicaltrials.gov/api/v2/studies?query.term=Neuralink&pageSize=50&fields=NCTId,BriefTitle,OverallStatus,StartDate,EnrollmentCount,LocationCountry',
    { ua: BROWSER_UA }
  );
  if (!j?.studies) return false;
  const studies = j.studies.map((s) => {
    const p = s.protocolSection || {};
    return {
      id: p.identificationModule?.nctId,
      title: p.identificationModule?.briefTitle,
      status: p.statusModule?.overallStatus,
      start: p.statusModule?.startDateStruct?.date,
      enrollment: p.designModule?.enrollmentInfo?.count,
    };
  });
  const recruiting = studies.filter((s) => /RECRUIT/i.test(s.status || '')).length;
  await writeJSON(`${OUT}/neuralink.json`, {
    at: nowISO(),
    total: studies.length,
    recruiting,
    enrollmentTarget: studies.reduce((a, s) => a + (Number(s.enrollment) || 0), 0),
    studies: studies.slice(0, 12),
    source: 'ClinicalTrials.gov API v2',
  });
});

/* ---------------- SpaceX federal awards ----------------
   Answers "how much of this is taxpayer money" with real numbers. */

await task('usaspending', async () => {
  const body = {
    filters: {
      recipient_search_text: ['Space Exploration Technologies'],
      time_period: [{ start_date: '2015-01-01', end_date: new Date().toISOString().slice(0, 10) }],
      award_type_codes: ['A', 'B', 'C', 'D'],
    },
    fields: ['Award ID', 'Recipient Name', 'Award Amount', 'Awarding Agency', 'Start Date'],
    sort: 'Award Amount',
    order: 'desc',
    limit: 25,
    page: 1,
  };
  const j = await get('https://api.usaspending.gov/api/v2/search/spending_by_award/', {
    ua: BROWSER_UA,
    headers: { 'Content-Type': 'application/json' },
    timeoutMs: 45000,
  }).catch(() => null);

  // The search endpoint needs POST, which `get` does not do; issue it directly.
  let data = j;
  if (!data) {
    try {
      const res = await fetch('https://api.usaspending.gov/api/v2/search/spending_by_award/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
        body: JSON.stringify(body),
      });
      if (res.ok) data = await res.json();
    } catch (e) {
      console.warn('  ' + e.message);
    }
  }
  if (!data?.results) return false;

  const awards = data.results.map((r) => ({
    id: r['Award ID'],
    amount: Number(r['Award Amount']) || 0,
    agency: r['Awarding Agency'],
    start: r['Start Date'],
  }));
  await writeJSON(`${OUT}/usaspending.json`, {
    at: nowISO(),
    count: awards.length,
    total: awards.reduce((a, x) => a + x.amount, 0),
    byAgency: awards.reduce((acc, x) => {
      acc[x.agency] = (acc[x.agency] || 0) + x.amount;
      return acc;
    }, {}),
    top: awards.slice(0, 10),
    source: 'USAspending v2, prime awards, contracts only',
  });
});

/* ---------------- FAA temporary flight restrictions ----------------
   Starbase TFRs are typed HAZARDS rather than SPACE OPERATIONS, so filtering on
   type alone misses every Starship launch. Filter on location instead. */

await task('faa-tfr', async () => {
  const j = await get('https://tfr.faa.gov/tfrapi/exportTfrList', { ua: BROWSER_UA });
  if (!Array.isArray(j)) return false;
  const near = (t, states, facilities) =>
    states.includes(String(t.state || '').toUpperCase()) ||
    facilities.includes(String(t.facility || '').toUpperCase());

  const starbase = j.filter((t) => near(t, ['TX'], ['ZHU']));
  const cape = j.filter((t) => near(t, ['FL'], ['ZJX', 'ZMA']));
  const slim = (t) => ({
    id: t.notam_id,
    type: t.type,
    desc: t.description,
    facility: t.facility,
    state: t.state,
    created: t.creation_date,
  });
  await writeJSON(`${OUT}/tfr.json`, {
    at: nowISO(),
    activeTotal: j.length,
    starbase: starbase.map(slim),
    cape: cape.map(slim),
    note: 'Starbase restrictions are typed HAZARDS, not SPACE OPERATIONS.',
    source: 'tfr.faa.gov',
  });
});

/* ---------------- Launches ----------------
   Launch Library 2 is CORS-open, so the browser asks it directly, but the free
   tier allows 15 requests an hour per address. A room full of people opening
   the page at once would exhaust that. This copy is the floor underneath. */

await task('launches', async () => {
  const LL = 'https://ll.thespacedevs.com/2.3.0/launches';
  const slim = (l) => ({
    name: l.name,
    net: l.net,
    precision: l.net_precision?.name || null,
    status: l.status?.abbrev || null,
    statusName: l.status?.name || null,
    vehicle: l.rocket?.configuration?.name || (l.name || '').split('|')[0].trim(),
    pad: l.pad?.name || null,
    location: l.pad?.location?.name || l.location?.name || null,
    mission: l.mission?.description || null,
    image: l.image?.thumbnail_url || null,
  });
  const next = await get(`${LL}/upcoming/?limit=8&lsp__name=SpaceX&hide_recent_previous=true`, { ua: UA });
  await sleep(1500);
  const shipNext = await get(`${LL}/upcoming/?limit=3&search=Starship`, { ua: UA });
  await sleep(1500);
  const shipPrev = await get(`${LL}/previous/?limit=6&search=Starship`, { ua: UA });
  await sleep(1500);
  const year = new Date().getUTCFullYear();
  const ytd = await get(
    `${LL}/previous/?limit=1&lsp__name=SpaceX&net__gte=${year}-01-01T00:00:00Z&mode=list`,
    { ua: UA }
  );
  if (!next?.results && !shipNext?.results) return false;
  await writeJSON(`${OUT}/launches.json`, {
    at: nowISO(),
    spacex: (next?.results || []).map(slim),
    starshipNext: (shipNext?.results || []).map(slim),
    starshipPrev: (shipPrev?.results || []).map(slim),
    spacexLaunchesThisYear: ytd?.count ?? null,
    source: 'Launch Library 2, thespacedevs.com',
  });
});

/* The two sources most often throttled go last, so a bad day for them costs
   nothing else. */

/* ---------------- Markets ----------------
   No keyless equity source sends CORS, so quotes must come from here.
   Yahoo's batch spark endpoint covers every ticker in one request; Nasdaq is
   the fallback. Both are delayed, and the UI labels them as such. */

const TICKERS = ['TSLA', 'SPCX', 'INTC', 'TSM', 'NVDA', 'AMAT', 'ASML', 'SPY', 'QQQ'];

await task('markets', async () => {
  let quotes = null;

  /* Optional: a free Finnhub key, stored as the FINNHUB_KEY repository secret. It is
     the only quote source here that is meant to be called from a server. Without
     it, or when it fails, the keyless sources below are tried as before. */
  const key = process.env.FINNHUB_KEY;
  if (key) {
    const got = {};
    for (const t of TICKERS) {
      const q = await get(`https://finnhub.io/api/v1/quote?symbol=${t}`, { tries: 2, timeoutMs: 8000, headers: { 'X-Finnhub-Token': key } });
      if (q?.c > 0) got[t] = { price: q.c, prevClose: q.pc || null, changePct: q.dp ?? null, spark: [] };
    }
    if (Object.keys(got).length) quotes = got;
  }

  /* doctor.mjs found the browser UA gets throttled here while the contact UA
     succeeds, so try that first and fall back rather than assuming either. */
  const sparkUrl = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${TICKERS.join(',')}&range=1d&interval=5m`;
  let spark = quotes ? null : await get(sparkUrl, { ua: UA, tries: 2, timeoutMs: 10000 });
  if (!quotes && !spark) spark = await get(sparkUrl, { ua: BROWSER_UA, tries: 2, timeoutMs: 10000 });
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
    for (const t of TICKERS.slice(0, 5)) {
      const j = await get(`https://api.nasdaq.com/api/quote/${t}/info?assetclass=stocks`, {
        ua: BROWSER_UA,
        tries: 1,
        timeoutMs: 8000,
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

  /* Six months of daily closes, so each quote can be read as a line and as
     "up or down since June" rather than as one bare number. Nasdaq's history
     endpoint is keyless. Fetched at most once a day per ticker; the previous
     run's history is carried forward otherwise. */
  const prevM = await readJSON(`${OUT}/markets.json`, {});
  const today = nowISO().slice(0, 10);
  const from = new Date(Date.now() - 190 * 864e5).toISOString().slice(0, 10);
  for (const t of Object.keys(quotes)) {
    const old = prevM.quotes?.[t];
    if (old?.history?.length > 20 && old.historyAt === today) {
      quotes[t].history = old.history;
      quotes[t].historyAt = old.historyAt;
      continue;
    }
    const cls = t === 'SPY' || t === 'QQQ' ? 'etf' : 'stocks';
    const h = await get(
      `https://api.nasdaq.com/api/quote/${t}/historical?assetclass=${cls}&fromdate=${from}&todate=${today}&limit=200`,
      { ua: BROWSER_UA, tries: 1, timeoutMs: 8000 }
    );
    const rows = h?.data?.tradesTable?.rows || [];
    const hist = rows
      .map((r) => {
        const [mm, dd, yy] = String(r.date).split('/');
        return { d: `${yy}-${mm}-${dd}`, c: Number(String(r.close).replace(/[$,]/g, '')) };
      })
      .filter((r) => r.c > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.d))
      .sort((a, b) => a.d.localeCompare(b.d));
    if (hist.length > 20) {
      quotes[t].history = hist;
      quotes[t].historyAt = today;
      console.log(`  ${t}: ${hist.length} daily closes from ${hist[0].d}`);
    } else if (old?.history) {
      quotes[t].history = old.history;
      quotes[t].historyAt = old.historyAt;
    }
    await sleep(900);
  }

  await writeJSON(`${OUT}/markets.json`, {
    at: nowISO(),
    delayed: true,
    note: 'Delayed quotes. Not real time. Never presented as real time.',
    quotes,
  });
}, { maxMs: 60000 });

/* ---------------- GDELT news tone and volume ----------------
   Moved here from the browser deliberately.

   GDELT allows one request every 5 seconds PER IP, and its throttled reply is a
   429 with no CORS header, so a browser reports a rate limit as "unreachable".
   Two tabs open on one home connection are enough to knock an axis offline,
   which made the state panel look broken when it was not.

   Fetching once here and serving a static file removes the failure mode
   entirely: one request per 15 minutes regardless of how many people are
   looking. The browser keeps a direct GDELT path as a fallback for a fresh
   clone with no harvester. */

/* The documented limit is one request per 5 seconds, but a busy IP earns a
   longer penalty than that: after a burst of testing, a 6.5 second gap kept
   failing while a 45 second cooldown recovered immediately. The harvester runs
   every 15 minutes and has time to be patient, so back off generously rather
   than giving up and leaving an axis dark. */
const GDELT_GAP = 8000;

async function gdelt(mode, query, timespan) {
  const url =
    `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}` +
    `&mode=${mode}&format=json&timespan=${timespan}`;
  for (let i = 0; i < 4; i++) {
    const j = await get(url, { ua: BROWSER_UA, tries: 1, timeoutMs: 45000 });
    if (j && typeof j === 'object') return j;
    const wait = GDELT_GAP * Math.pow(2, i); // 8s, 16s, 32s, then give up
    console.warn(`  ${mode}: throttled, waiting ${wait / 1000}s`);
    await sleep(wait);
  }
  return null;
}

await task('gdelt', async () => {
  const toDate = (s) => {
    const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?/);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0))).toISOString() : null;
  };
  const series = (j) =>
    (j?.timeline?.[0]?.data || []).map((p) => ({ date: toDate(p.date), value: Number(p.value) }));

  const tone = await gdelt('timelinetone', '"elon musk"', '12m');
  await sleep(GDELT_GAP);
  const vol = await gdelt('timelinevol', '"elon musk"', '12m');
  await sleep(GDELT_GAP);
  const arts = await gdelt('artlist&maxrecords=12&sort=datedesc', '"elon musk"', '2d');

  const seen = new Set();
  const articles = [];
  for (const a of arts?.articles || []) {
    const t = (a.title || '').trim();
    const k = t.toLowerCase().slice(0, 60);
    if (!t || seen.has(k)) continue;
    seen.add(k);
    articles.push({ title: t, url: a.url, domain: a.domain, seen: toDate(a.seendate) });
  }

  /* Never let a throttled run destroy a good one. A failed fetch used to write
     an empty array over a year of tone history, which is worse than not writing
     at all: the axis would go dark until a later run happened to succeed.
     Each series is kept only if the new fetch actually returned something. */
  const prev = await readJSON(`${OUT}/gdelt.json`, {});
  const keep = (fresh, old, name) => {
    const f = series(fresh);
    if (f.length) return { data: f, from: 'fresh' };
    if (old?.length) {
      console.warn(`  ${name}: throttled, keeping ${old.length} points from the last good run`);
      return { data: old, from: 'retained' };
    }
    return { data: [], from: 'none' };
  };

  const toneOut = keep(tone, prev.tone, 'timelinetone');
  const volOut = keep(vol, prev.volume, 'timelinevol');
  const artOut = articles.length ? articles : prev.articles || [];

  if (!toneOut.data.length && !volOut.data.length && !artOut.length) return false;

  await writeJSON(`${OUT}/gdelt.json`, {
    at: nowISO(),
    toneAt: toneOut.from === 'fresh' ? nowISO() : prev.toneAt || null,
    volumeAt: volOut.from === 'fresh' ? nowISO() : prev.volumeAt || null,
    retained: [toneOut, volOut].some((x) => x.from === 'retained'),
    tone: toneOut.data,
    volume: volOut.data,
    articles: artOut,
    source: 'GDELT DOC 2.0',
  });
  return toneOut.from !== 'none' || volOut.from !== 'none';
}, { maxMs: 240000 });

/* ---------------- run report ---------------- */

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} tasks produced data`);
if (failed.length) console.log('degraded: ' + failed.map((f) => f.name).join(', '));

/* Exit 0 even when sources fail. A partial harvest is the normal case and must
   not turn the scheduled workflow red, because a red workflow gets ignored and
   then disabled. */
process.exit(0);
