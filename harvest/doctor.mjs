/* doctor.mjs — source diagnostics.
 *
 *   node harvest/doctor.mjs            probe everything
 *   node harvest/doctor.mjs starlink   probe one source
 *
 * For each source this reports the real status code, whether CORS headers are
 * present, and, when a source fails, it retries with different request shapes to
 * work out WHY. A source that is "not done" should always resolve to a specific
 * reason: blocked by user agent, needs a referer, rate limited, geo blocked,
 * or genuinely gone.
 */

import { BROWSER_UA, UA, sleep } from './lib.mjs';

const only = process.argv[2];

const C = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  bad: (s) => `\x1b[31m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
};

/** Request shapes to try, in order, when the default fails. */
const SHAPES = [
  { name: 'browser UA', headers: { 'User-Agent': BROWSER_UA } },
  { name: 'contact UA', headers: { 'User-Agent': UA } },
  { name: 'no UA', headers: {} },
  {
    name: 'browser UA + referer',
    headers: { 'User-Agent': BROWSER_UA, Referer: 'https://example.com/', Origin: 'https://example.com' },
  },
  {
    name: 'browser UA + full accept',
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/plain,application/json,*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      Connection: 'keep-alive',
    },
  },
];

const SOURCES = [
  { id: 'starlink', url: 'https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json', want: 'Starlink element set' },
  { id: 'satcat', url: 'https://celestrak.org/pub/satcat.csv', want: 'launch and decay dates' },
  { id: 'archive', url: 'https://elonmuskarchive.org/agents/latest?type=posts&limit=3', want: 'his timeline (PRIMARY)' },
  { id: 'archive-index', url: 'https://elonmuskarchive.org/agents/index?type=posts&year=2026&month=08&list=1&fields=id,date', want: 'monthly backfill' },
  { id: 'xcancel', url: 'https://xcancel.com/elonmusk', want: 'timeline mirror 1 (supplementary)' },
  { id: 'nitter-tiekoetter', url: 'https://nitter.tiekoetter.com/elonmusk', want: 'timeline mirror 2' },
  { id: 'nitter-poast', url: 'https://nitter.poast.org/elonmusk', want: 'timeline mirror 3' },
  { id: 'lightbrd', url: 'https://lightbrd.com/elonmusk', want: 'timeline mirror 4' },
  { id: 'syndication', url: 'https://syndication.twitter.com/srv/timeline-profile/screen-name/SpaceX', want: 'venture timelines' },
  { id: 'yahoo-spark', url: 'https://query1.finance.yahoo.com/v7/finance/spark?symbols=TSLA,SPCX&range=1d&interval=5m', want: 'batch quotes' },
  { id: 'nasdaq', url: 'https://api.nasdaq.com/api/quote/TSLA/info?assetclass=stocks', want: 'quote fallback' },
  { id: 'sec-musk', url: 'https://data.sec.gov/submissions/CIK0001494730.json', want: 'his filings' },
  { id: 'courtlistener', url: 'https://www.courtlistener.com/api/rest/v4/search/?q=%22Elon+Musk%22&type=r', want: 'dockets' },
  { id: 'jeti', url: 'https://api.comptroller.texas.gov/open-data/v1/tables/jeti', want: 'Terafab filings' },
  { id: 'greenhouse', url: 'https://api.greenhouse.io/v1/boards/spacex/jobs', want: 'hiring' },
  { id: 'nhtsa', url: 'https://api.nhtsa.gov/recalls/recallsByVehicle?make=tesla&model=model%203&modelYear=2025', want: 'recalls' },
  { id: 'gdelt', url: 'https://api.gdeltproject.org/api/v2/doc/doc?query=%22elon+musk%22&mode=timelinetone&format=json&timespan=1m', want: 'news tone' },
  { id: 'wikimedia', url: 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/Elon_Musk/daily/20260701/20260801', want: 'attention' },
  { id: 'launchlibrary', url: 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=3', want: 'launch schedule' },
  { id: 'starbase', url: 'https://www.starbase.texas.gov/beach-road-access', want: 'closure status' },
  { id: 'clinicaltrials', url: 'https://clinicaltrials.gov/api/v2/studies?query.term=Neuralink&pageSize=5', want: 'Neuralink trials' },
  { id: 'usaspending', url: 'https://api.usaspending.gov/api/v2/references/agency/456/', want: 'federal awards' },
  { id: 'faa-tfr', url: 'https://tfr.faa.gov/tfrapi/exportTfrList', want: 'launch airspace' },
];

async function probe(url, headers, timeoutMs = 25000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctl.signal, redirect: 'follow' });
    clearTimeout(timer);
    const body = await res.text();
    return {
      status: res.status,
      ok: res.ok,
      cors: res.headers.get('access-control-allow-origin'),
      type: res.headers.get('content-type') || '',
      bytes: body.length,
      head: body.slice(0, 160).replace(/\s+/g, ' '),
      retryAfter: res.headers.get('retry-after'),
    };
  } catch (e) {
    clearTimeout(timer);
    return { status: 0, ok: false, error: e.name === 'AbortError' ? 'timeout' : e.message };
  }
}

/** A 200 that is really a failure: JS challenge, login wall, or an app shell. */
function contentLooksWrong(r) {
  if (!r.ok) return null;
  const h = (r.head || '').toLowerCase();
  if (/enable javascript|checking your browser|verifying your browser|antibot-ref-id|proof of work|captcha|making sure you.?re not a bot|anubis|just a moment/.test(h))
    return 'JS/bot challenge';
  if (/<!doctype html/.test(h) && /json/.test(r.type)) return 'HTML served as JSON';
  if (r.bytes < 200 && !/json/.test(r.type)) return 'suspiciously empty';
  if (/rss reader not yet whitelisted/.test(h)) return 'whitelist required';
  if (/please limit requests/.test(h)) return 'rate limited (200 body)';
  return null;
}

function diagnose(id, results) {
  const codes = results.map((x) => x.r.status);
  const anyOk = results.find((x) => x.r.ok && !contentLooksWrong(x.r));

  if (anyOk) {
    const dflt = results[0];
    if (dflt.r.ok && !contentLooksWrong(dflt.r)) return { verdict: 'WORKING', fix: null };
    return {
      verdict: 'WORKING WITH A SPECIFIC SHAPE',
      fix: `use the "${anyOk.shape}" request shape`,
    };
  }

  if (codes.every((c) => c === 403)) {
    const varied = new Set(results.map((x) => x.r.bytes)).size > 1;
    return {
      verdict: 'BLOCKED',
      fix: varied
        ? 'server distinguishes the shapes but rejects all of them; likely IP or ASN level'
        : 'identical 403 for every shape; not a header problem, this IP or datacenter range is blocked',
    };
  }
  if (codes.some((c) => c === 429)) return { verdict: 'RATE LIMITED', fix: 'back off and retry later; not broken' };
  if (codes.some((c) => c === 451)) return { verdict: 'GEO BLOCKED', fix: 'use a regional alternative' };
  if (codes.every((c) => c === 404)) return { verdict: 'GONE', fix: 'endpoint removed, find a replacement' };
  if (codes.every((c) => c === 0)) return { verdict: 'UNREACHABLE', fix: 'DNS or TLS failure, host may be dead' };
  const wrong = results.map((x) => contentLooksWrong(x.r)).find(Boolean);
  if (wrong) return { verdict: 'DEGRADED', fix: wrong };
  return { verdict: 'FAILING', fix: `status codes: ${[...new Set(codes)].join(', ')}` };
}

const list = only ? SOURCES.filter((s) => s.id === only) : SOURCES;
if (!list.length) {
  console.log(`no source named "${only}". known: ${SOURCES.map((s) => s.id).join(', ')}`);
  process.exit(1);
}

console.log(`\nprobing ${list.length} source${list.length > 1 ? 's' : ''}\n`);
const summary = [];

for (const s of list) {
  process.stdout.write(`${s.id.padEnd(15)} ${C.dim(s.want)}\n`);

  const results = [];
  for (const shape of SHAPES) {
    const r = await probe(s.url, shape.headers);
    results.push({ shape: shape.name, r });

    const bad = contentLooksWrong(r);
    const mark = r.ok && !bad ? C.ok('  ok  ') : C.bad(' fail ');
    const detail = r.error
      ? r.error
      : `HTTP ${r.status}  ${String(r.bytes).padStart(7)}B  cors=${r.cors || 'none'}${bad ? '  ' + C.warn(bad) : ''}`;
    console.log(`  ${mark} ${shape.name.padEnd(24)} ${detail}`);

    // Stop early on a clean success with the first (default) shape.
    if (r.ok && !bad && shape === SHAPES[0]) break;
    await sleep(900);
  }

  const d = diagnose(s.id, results);
  const colour = d.verdict.startsWith('WORKING') ? C.ok : d.verdict === 'RATE LIMITED' ? C.warn : C.bad;
  console.log(`  ${colour('→ ' + d.verdict)}${d.fix ? C.dim('  ' + d.fix) : ''}\n`);
  summary.push({ id: s.id, verdict: d.verdict, fix: d.fix });
  await sleep(600);
}

console.log('summary');
for (const s of summary) {
  const colour = s.verdict.startsWith('WORKING') ? C.ok : s.verdict === 'RATE LIMITED' ? C.warn : C.bad;
  console.log(`  ${s.id.padEnd(15)} ${colour(s.verdict)}`);
}
const broken = summary.filter((s) => !s.verdict.startsWith('WORKING'));
console.log(`\n${summary.length - broken.length}/${summary.length} working`);
