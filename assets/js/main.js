/* main.js — orchestration.

   Every panel loads independently. A source going down degrades its own panel
   and nothing else. Nothing here blocks on anything else. */

import * as S from './sources.js';
import * as U from './ui.js';
import { health } from './net.js';
import { axisFromSeries, offlineAxis, regime, silenceWindows, percentile } from './state.js';
import { analyse } from './promises.js';

const el = U.el;

/* ---------------- masthead ---------------- */

function startClock() {
  const n = U.qs('#clock');
  const tick = () => {
    const d = new Date();
    n.textContent =
      d.toISOString().slice(0, 10) +
      ' ' +
      d.toISOString().slice(11, 19) +
      'Z';
  };
  tick();
  setInterval(tick, 1000);
}

function wireHealth() {
  const dot = U.qs('#healthdot');
  const wrap = U.qs('#healthwrap');
  dot.addEventListener('click', () => {
    wrap.classList.toggle('open');
    dot.setAttribute('aria-expanded', wrap.classList.contains('open'));
  });

  window.addEventListener('health', () => {
    const rows = [...health.values()].sort((a, b) => a.id.localeCompare(b.id));
    const down = rows.filter((r) => r.status === 'down').length;
    const stale = rows.filter((r) => r.status === 'stale').length;
    const pending = rows.filter((r) => r.status === 'pending').length;

    dot.className = 'healthdot ' + (down ? 'bad' : stale || pending ? 'warn' : 'ok');
    U.qs('#healthlabel').textContent = down
      ? `${down} source${down > 1 ? 's' : ''} down`
      : stale
      ? `${stale} stale`
      : pending
      ? `${pending} awaiting harvester`
      : `${rows.length} sources nominal`;

    U.mount(
      '#healthbody',
      rows.map((r) =>
        el('tr', {}, [
          el('td', { text: r.id }),
          el('td', {}, [
            el('span', {
              class:
                'tag ' +
                (r.status === 'ok'
                  ? 't-ok'
                  : r.status === 'stale' || r.status === 'pending'
                  ? 't-warn'
                  : 't-drop'),
              text: r.status,
            }),
          ]),
          el('td', { text: r.detail || '' }),
          el('td', { text: r.ms != null ? r.ms + ' ms' : '' }),
          el('td', { text: U.ago(r.at) }),
        ])
      )
    );
  });
}

const GDELT_NOTE =
  'GDELT allows one request every 5 seconds per IP and its throttled reply carries no CORS ' +
  'header, so the browser reports a rate limit as unreachable. Normally this comes from the ' +
  'harvested file instead; seeing this means the harvester has not run and another tab beat ' +
  'this one to the live endpoint.';

/* ---------------- state panel ---------------- */

async function loadState() {
  U.loading('#gauges', 'ranking against his own history');

  const [tone, vol, views, posts] = await Promise.all([
    S.gdeltSeries('tone'),
    S.gdeltSeries('volume'),
    S.pageviews('Elon_Musk', 365),
    S.harvested('posts'),
  ]);

  const axes = [];

  /* Behavioural axes need his post timestamps, which need the harvester. */
  const stamps =
    posts.ok && Array.isArray(posts.data?.posts)
      ? posts.data.posts
          .filter((p) => p.handle === 'elonmusk' && !p.retweet)
          .map((p) => new Date(p.t))
          .filter((d) => Number.isFinite(d.getTime()))
      : null;

  /* The archive accumulates forward only (xcancel blocks pagination), so on a
     new deployment these axes are genuinely not rankable yet.

     The gate below is deliberately derived from the SAME window the series is
     built over. Checking one span here and building the series over a different
     one is how these gauges ended up showing the generic "Awaiting feed"
     instead of the specific reason: the gate measured to today while the
     bucketer stopped at the last post. */
  const win = stamps && stamps.length ? observedWindow(stamps, posts.data?.at) : null;
  const MIN_DAYS = 8;

  const staleDays = win?.lastRun
    ? Math.floor((Date.now() - win.lastRun.getTime()) / 864e5)
    : null;

  if (win && stamps.length >= MIN_DAYS && win.days >= MIN_DAYS) {
    const daily = bucketByDay(stamps, win);
    axes.push(
      axisFromSeries('velocity', 'VELOCITY', daily, {
        describe: (c) => `${c.toFixed(1)} posts/day, 7-day average`,
      })
    );
    const night = bucketByDay(
      stamps.filter((d) => {
        const h = new Date(d.getTime() - 5 * 3600e3).getUTCHours();
        return h >= 0 && h < 5;
      }),
      win
    );
    axes.push(
      axisFromSeries('nocturnal', 'NOCTURNAL', night, {
        describe: (c) => `${c.toFixed(1)} posts/night between midnight and 05:00`,
      })
    );
  } else {
    const short = posts.data?.collectionFailedAt
      ? 'collection offline'
      : win
      ? `archive ${win.days}/${MIN_DAYS} days`
      : posts.ok
      ? 'archive empty'
      : 'needs harvester';

    /* Collection failing and him being quiet produce the same shaped data and
       must never produce the same message. */
    const failedAt = posts.data?.collectionFailedAt;
    const failedDays = failedAt ? Math.floor((Date.now() - new Date(failedAt).getTime()) / 864e5) : null;

    let why;
    if (failedAt) {
      why =
        `Collection is offline. Every timeline mirror failed on the last run` +
        (failedDays ? `, ${failedDays} day${failedDays === 1 ? '' : 's'} ago` : '') +
        `: ${posts.data.collectionError || 'no mirror returned a timeline'}. ` +
        `The archive is intact and the window ends at the last successful collection, so the ` +
        `days since are not counted as silence. He may well have been posting the whole time; ` +
        `nothing was watching.`;
    } else if (!posts.ok) {
      why =
        'The post harvester has not run yet. These two axes are the only ones that need it; ' +
        'everything else on this page is fetched directly by your browser.';
    } else if (!win) {
      why = 'The archive loaded but holds no posts of his yet.';
    } else {
      why =
        `The archive covers ${win.days} day${win.days === 1 ? '' : 's'} of collection ` +
        `(${win.from.toISOString().slice(0, 10)} to ${win.to.toISOString().slice(0, 10)}). ` +
        `It needs ${MIN_DAYS} to show a value and 30 to rank. No backfill is possible: xcancel ` +
        `serves the first profile page but blocks cursor pagination with an anti-bot challenge, ` +
        `so the record can only grow forward.`;
    }
    if (staleDays != null && staleDays >= 1) {
      why +=
        ` The last successful harvest was ${staleDays} day${staleDays === 1 ? '' : 's'} ago, so ` +
        `the window stops there. Days since then are not counted as silence, because the ` +
        `collector was not running to observe them.`;
    }

    axes.push(offlineAxis('velocity', 'VELOCITY', short, why));
    axes.push(offlineAxis('nocturnal', 'NOCTURNAL', short, why));
  }

  axes.push(
    tone.ok
      ? axisFromSeries('valence', 'VALENCE', tone.data, {
          invertLow: true,
          describe: (c, p) => `Average news tone ${c.toFixed(2)}; higher is more positive coverage`,
        })
      : offlineAxis('valence', 'VALENCE', 'GDELT throttled', GDELT_NOTE)
  );

  axes.push(
    vol.ok
      ? axisFromSeries('coverage', 'COVERAGE', vol.data, {
          describe: (c) => `${c.toFixed(3)}% of all monitored world coverage mentions him`,
        })
      : offlineAxis('coverage', 'COVERAGE', 'GDELT throttled', GDELT_NOTE)
  );

  axes.push(
    views.ok
      ? axisFromSeries('attention', 'ATTENTION', views.data, {
          describe: (c) => `${Math.round(c).toLocaleString()} Wikipedia views/day, 7-day average`,
        })
      : offlineAxis('attention', 'ATTENTION', 'Wikimedia unreachable')
  );

  U.mount('#gauges', axes.map(U.gauge));

  const r = regime(axes);
  U.mount('#regime', [
    el('div', {}, [
      el('div', { class: 'eyebrow', text: 'Current regime' }),
      el('div', { class: 'rl', text: r.label }),
    ]),
    el('div', { class: 'rr', text: r.rationale }),
    el('div', { class: 'conf' }, [
      el('span', {
        class: 'tag ' + (r.confidence === 'high' ? 't-ok' : r.confidence === 'partial' ? 't-warn' : 't-drop'),
        text: r.confidence + ' confidence',
      }),
      el('span', {
        text: ` ${r.liveCount}/${r.totalCount} axes live`,
        style: 'margin-left:8px',
      }),
    ]),
  ]);

  if (views.ok && views.data.length > 30) {
    U.mount('#attention-spark', U.sparkline(views.data.slice(-180).map((p) => p.value), 300, 44));
  }
  return { tone, views };
}

/**
 * Daily counts over a continuous date range.
 *
 * A day he posted nothing is a real observation worth zero, not a missing day.
 * Counting only the days that happen to contain posts both shortens the series
 * and biases every average upward, because the quiet days silently vanish.
 */
function bucketByDay(dates, { from, to }) {
  if (!from || !to) return [];
  const key = (d) => d.toISOString().slice(0, 10);
  const counts = new Map();
  for (const d of dates) counts.set(key(d), (counts.get(key(d)) || 0) + 1);

  const out = [];
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  for (let t = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
       t <= end;
       t += 864e5) {
    const d = new Date(t);
    out.push({ date: d, value: counts.get(key(d)) || 0 });
  }
  return out;
}

/**
 * The window the archive can actually speak for.
 *
 * A day with no posts is a real zero, but only if the harvester was running
 * that day. The range therefore ends at the last successful harvest, not at the
 * last post and not at today. Ending it at the last post silently deletes every
 * quiet day, which biases the averages upward. Running it to today does the
 * opposite and worse: it reports harvester downtime as him having gone silent,
 * which is a claim about him that the data does not support.
 */
function observedWindow(stamps, harvestedAt) {
  if (!stamps.length) return null;
  const from = new Date(Math.min(...stamps.map((d) => d.getTime())));
  const newest = new Date(Math.max(...stamps.map((d) => d.getTime())));
  const lastRun = harvestedAt ? new Date(harvestedAt) : null;
  const to = lastRun && Number.isFinite(lastRun.getTime()) && lastRun > newest ? lastRun : newest;
  return { from, to, days: Math.round((to - from) / 864e5) + 1, lastRun, newest };
}

/* ---------------- latest transmission ---------------- */

async function loadTransmission() {
  U.loading('#transmission', 'acquiring');

  const posts = await S.harvested('posts');
  if (posts.ok && posts.data?.posts?.length) {
    const p = posts.data.posts[0];
    return U.mount('#transmission', [
      el('div', { class: 'tx' }, [
        el('div', { class: 'txt', text: p.text || '(no text)' }),
        el('div', { class: 'meta' }, [
          el('span', { class: 'tag t-ok', text: 'DIRECT' }),
          el('span', { class: 'stamp', text: U.ago(new Date(p.t)) }),
          p.url
            ? el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', class: 'stamp', text: 'source' })
            : null,
        ]),
      ]),
    ]);
  }

  /* Tier 4: news-reported. Always available, lower resolution, labelled as such. */
  const arts = await S.gdeltRecent();
  if (!arts.ok || !arts.data.length) {
    return U.failed('#transmission', arts.error || 'no recent coverage', 'GDELT');
  }
  const a = arts.data[0];
  U.mount('#transmission', [
    el('div', { class: 'tx' }, [
      el('div', { class: 'txt' }, [
        el('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer', text: a.title }),
      ]),
      el('div', { class: 'meta' }, [
        el('span', { class: 'tag t-warn', text: 'REPORTED' }),
        el('span', { class: 'stamp', text: a.domain }),
        el('span', { class: 'stamp', text: U.ago(a.seen) }),
      ]),
      el('div', {
        class: 'stamp',
        style: 'margin-top:6px;line-height:1.6',
        text:
          'His own timeline needs the harvester. Until it runs this panel shows third-party ' +
          'coverage, which is not his words. Tier ladder is documented on the method page.',
      }),
    ]),
  ]);

  U.mount(
    '#newsrows',
    U.rowList(
      arts.data.slice(1, 7).map((x) => ({
        left: U.ago(x.seen),
        title: x.title,
        href: x.url,
        sub: x.domain,
      }))
    )
  );
}

/* ---------------- circadian ---------------- */

async function loadCircadian() {
  const posts = await S.harvested('posts');
  const host = U.qs('#circadian-host');
  if (!posts.ok || !posts.data?.posts?.length) {
    return U.mount(host, [
      el('div', { class: 'err' }, [
        el('div', { text: 'CIRCADIAN CHART OFFLINE' }),
        el('div', {
          style: 'color:var(--dim);margin-top:6px;line-height:1.7;max-width:70ch',
          text:
            'This chart is built from post timestamps only, never post content. It needs the ' +
            'harvester to have run at least once. Snowflake IDs encode their own creation time, ' +
            'so once the archive exists this panel keeps working even if hydration breaks.',
        }),
      ]),
    ]);
  }
  const stamps = posts.data.posts
    .filter((p) => p.handle === 'elonmusk')
    .map((p) => new Date(p.t));
  const windows = silenceWindows(stamps);
  if (windows.length < 3) {
    return U.mount(host, [
      el('div', { class: 'err' }, [
        el('div', { text: `CIRCADIAN CHART BUILDING · ${windows.length} day(s) of history` }),
        el('div', {
          style: 'color:var(--dim);margin-top:6px;line-height:1.7;max-width:74ch',
          text:
            'Built from post timestamps only, never content. The archive grows forward at every ' +
            'harvest; no historical backfill is possible because xcancel serves the first profile ' +
            'page but blocks cursor pagination with an anti-bot challenge.',
        }),
      ]),
    ]);
  }
  drawCircadian(windows);
}

function drawCircadian(windows) {
  const c = U.qs('#circadian');
  if (!c || !windows.length) return;
  const days = windows.slice(-90);
  const W = 1100, rowH = 6, H = days.length * rowH + 26;
  c.width = W * 2; c.height = H * 2;
  c.style.height = H + 'px';
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);

  const cs = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const amber = cs('--amber'), hair = cs('--hairline'), dim = cs('--dim'), panel = cs('--panel-2');

  ctx.fillStyle = panel;
  ctx.fillRect(0, 0, W, H - 20);

  const x = (h) => (h / 24) * W;
  ctx.strokeStyle = hair; ctx.lineWidth = 1;
  for (let h = 0; h <= 24; h += 3) {
    ctx.beginPath(); ctx.moveTo(x(h), 0); ctx.lineTo(x(h), H - 20); ctx.stroke();
    ctx.fillStyle = dim; ctx.font = '9px ui-monospace,monospace';
    ctx.fillText(String(h).padStart(2, '0'), x(h) + 3, H - 8);
  }

  days.forEach((d, i) => {
    if (d.startHour == null) return;
    const y = i * rowH;
    ctx.fillStyle = amber;
    ctx.globalAlpha = 0.85;
    if (d.endHour >= d.startHour) {
      ctx.fillRect(x(d.startHour), y, x(d.endHour) - x(d.startHour), rowH - 1);
    } else {
      ctx.fillRect(x(d.startHour), y, W - x(d.startHour), rowH - 1);
      ctx.fillRect(0, y, x(d.endHour), rowH - 1);
    }
    ctx.globalAlpha = 1;
  });
}

/* ---------------- personal rail ---------------- */

async function loadPersonal() {
  U.loading('#personal', 'reading filings');

  const [filings, cases, views] = await Promise.all([
    S.muskFilings(6),
    S.litigation('"Elon Musk"', 6),
    S.pageviews('Elon_Musk', 365),
  ]);

  const tiles = [];

  if (filings.ok && filings.data.length) {
    const f4 = filings.data.find((x) => x.form === '4') || filings.data[0];
    tiles.push(
      U.tile(
        'Last SEC filing',
        f4.form,
        `${f4.filed} · ${U.ago(new Date(f4.filed + 'T21:00:00Z'))}`,
        'a'
      )
    );
  } else {
    tiles.push(U.tile('Last SEC filing', 'OFFLINE', filings.error || 'unreachable'));
  }

  if (cases.ok) {
    tiles.push(U.tile('Dockets naming him', U.compact(cases.total), 'CourtListener, all courts'));
  } else {
    tiles.push(U.tile('Dockets naming him', 'OFFLINE', cases.error || 'unreachable'));
  }

  if (views.ok && views.data.length) {
    const last = views.data[views.data.length - 1];
    const pct = percentile(views.data.map((v) => v.value), last.value);
    tiles.push(
      U.tile(
        'Wikipedia views',
        U.compact(last.value),
        `${U.isoDay(last.date)} · higher than ${pct}% of his year`
      )
    );
  } else {
    tiles.push(U.tile('Wikipedia views', 'OFFLINE', 'unreachable'));
  }

  const dg = await S.doge();
  tiles.push(
    dg.ok
      ? U.tile('DOGE', '$' + dg.data.price.toFixed(4), 'Coinbase, live')
      : U.tile('DOGE', 'OFFLINE', 'unreachable')
  );

  U.mount('#personal', tiles);

  U.mount(
    '#filingrows',
    filings.ok
      ? U.rowList(
          filings.data.map((f) => ({
            left: f.filed,
            title: describeForm(f.form),
            href: f.url,
            sub: 'Form ' + f.form,
            tag: f.form,
            tagClass: f.form === '4' ? 't-warn' : 't-neu',
          }))
        )
      : el('div', { class: 'err', text: 'EDGAR OFFLINE' })
  );

  U.mount(
    '#caserows',
    cases.ok
      ? U.rowList(
          cases.data.map((c) => ({
            left: c.filed || '',
            title: c.name,
            href: c.url,
            sub: `${(c.court || '').toUpperCase()} · ${c.docket || ''}`,
          })),
          'no dockets returned'
        )
      : el('div', { class: 'err', text: 'COURTLISTENER OFFLINE' })
  );
}

/** Form 4 transaction codes are routinely misreported as "sales". */
function describeForm(form) {
  const map = {
    '4': 'Statement of changes in beneficial ownership',
    '3': 'Initial statement of beneficial ownership',
    '5': 'Annual statement of beneficial ownership',
    'SCHEDULE 13G': 'Passive ownership stake',
    'SCHEDULE 13G/A': 'Amended passive ownership stake',
    'SCHEDULE 13D': 'Activist ownership stake',
    'SCHEDULE 13D/A': 'Amended activist ownership stake',
    '144': 'Notice of proposed sale of restricted securities',
  };
  return map[form] || 'Filing';
}

/* ---------------- Terafab program ---------------- */

async function loadTerafab() {
  U.loading('#terafab', 'reading Texas Comptroller');

  const [jeti, jobs] = await Promise.all([S.jetiTerafab(), S.spacexJobs()]);
  const tiles = [];

  if (jeti.ok) {
    const d = jeti.data;
    const agreement = d.phases.some((p) => /agreement/i.test(p));
    tiles.push(U.tile('JETI applications', String(d.applications), d.districts.join(' · '), 'a'));
    tiles.push(
      U.tile(
        'Filing phase',
        agreement ? 'AGREEMENT' : 'APPLICATION',
        agreement ? 'Agreement documents have appeared' : 'No agreement documents yet',
        agreement ? 'up' : ''
      )
    );
    tiles.push(U.tile('Documents on file', String(d.docs), 'newest ' + U.isoDay(d.newestDoc)));
  } else {
    tiles.push(U.tile('JETI applications', 'OFFLINE', jeti.error || 'unreachable'));
  }

  if (jobs.ok) {
    tiles.push(
      U.tile(
        'Terafab job posts',
        String(jobs.data.terafab),
        `of ${jobs.data.total} open SpaceX roles`,
        jobs.data.terafab > 0 ? 'up' : ''
      )
    );
  } else {
    tiles.push(U.tile('Terafab job posts', 'OFFLINE', 'unreachable'));
  }

  U.mount('#terafab', tiles);

  if (jeti.ok) {
    const d = jeti.data;
    U.mount('#terafab-note', [
      el('p', {
        style: 'font-size:13.5px;color:var(--pewter);line-height:1.6',
        text:
          `${d.applications} applications from TeraFab AI, LLC (${d.ids.join(', ')}) sit in the ` +
          `Texas Comptroller's incentive table alongside ${d.totalRows - d.applications} others. ` +
          `They currently carry ${d.phases.length} phase` +
          `${d.phases.length === 1 ? '' : 's'}: ${d.phases.join(', ')}. ` +
          `An "Agreement Phase" entry appearing here is a hard, dated milestone, and this page ` +
          `checks for it on every load.`,
      }),
    ]);
  }
}

/* ---------------- catalysts ---------------- */

const SYNODIC_DAYS = 779.94;
const MARS_REF = Date.UTC(2020, 6, 22);

function nextMarsWindow() {
  let t = MARS_REF;
  while (t < Date.now()) t += SYNODIC_DAYS * 864e5;
  return new Date(t);
}

async function loadCatalysts() {
  U.loading('#catalysts', 'acquiring');

  const launches = await S.nextLaunches();
  const cds = [];

  if (launches.ok && launches.data.length) {
    const musk = launches.data.filter((l) => /spacex/i.test(l.provider || ''));
    const list = (musk.length ? musk : launches.data).slice(0, 3);
    for (const l of list) {
      cds.push(
        el('div', { class: 'cd' }, [
          el('span', { class: 'lb', text: l.vehicle || 'Launch' }),
          el('span', {
            class: 'tm',
            text: l.t0 ? U.tminus(l.t0) : 'TBD',
            'data-t0': l.t0 ? l.t0.toISOString() : '',
          }),
          el('span', { class: 'ds', text: (l.name || '') + (l.pad ? ' · ' + l.pad : '') }),
        ])
      );
    }
    U.qs('#launch-tier').textContent = launches.tier || '';
  } else {
    U.qs('#launch-tier').textContent = 'launch sources offline';
  }

  const mars = nextMarsWindow();
  cds.push(
    el('div', { class: 'cd' }, [
      el('span', { class: 'lb', text: 'Mars transfer window' }),
      el('span', { class: 'tm', text: U.tminus(mars), 'data-t0': mars.toISOString() }),
      el('span', { class: 'ds', text: 'Computed, never depends on an API' }),
    ])
  );

  U.mount('#catalysts', cds);

  setInterval(() => {
    document.querySelectorAll('.cd .tm[data-t0]').forEach((n) => {
      const iso = n.getAttribute('data-t0');
      if (iso) n.textContent = U.tminus(new Date(iso));
    });
  }, 1000);
}

/* ---------------- empire board ---------------- */

const ENTITIES = [
  { k: 'tesla', n: 'Tesla', s: 'Public · TSLA' },
  { k: 'spacex', n: 'SpaceX', s: 'Public · SPCX' },
  { k: 'starship', n: 'Starship', s: 'Program' },
  { k: 'starlink', n: 'Starlink', s: 'Program' },
  { k: 'xai', n: 'xAI · Grok', s: 'Inside SpaceX' },
  { k: 'x', n: 'X', s: 'Inside SpaceX' },
  { k: 'terafab', n: 'Terafab', s: 'Tesla + SpaceX + Intel' },
  { k: 'optimus', n: 'Optimus', s: 'Tesla program' },
  { k: 'energy', n: 'Tesla Energy', s: 'Tesla segment' },
  { k: 'neuralink', n: 'Neuralink', s: 'Private' },
  { k: 'boring', n: 'Boring Company', s: 'Private' },
  { k: 'musk', n: 'Musk, personally', s: 'CIK 1494730' },
];

const PLANNED = {
  starship: 'FAA TFR + Starbase closures',
  xai: 'EPA ECHO + CourtListener',
  x: 'CourtListener + news',
  optimus: 'Greenhouse + earnings calls',
  energy: 'SEC XBRL',
  neuralink: 'ClinicalTrials.gov',
  boring: 'local permits',
};

async function loadEmpire() {
  U.mount(
    '#empire',
    ENTITIES.map((e) =>
      el('div', { class: 'ent', id: 'ent-' + e.k }, [
        el('div', { class: 'top' }, [
          el('h3', { text: e.n }),
          el('span', { class: 'tag t-neu', text: 'loading' }),
        ]),
        el('div', { class: 'kv' }, [el('span', { text: e.s }), el('span', { text: '' })]),
      ])
    )
  );

  const [starlink, jeti, jobs, recalls, sx, filings, cases, nl, awards, tfrData, sb, xai, ventures] =
    await Promise.all([
      S.starlinkCount(),
      S.jetiTerafab(),
      S.spacexJobs(),
      S.teslaRecalls('Model 3', 2025),
      S.secSubmissions('spacex'),
      S.muskFilings(1),
      S.litigation('"Elon Musk"', 1),
      S.neuralink(),
      S.federalAwards(),
      S.tfr(),
      S.starbase(),
      S.litigation('"X.AI"', 5),
      S.venturePosts(),
    ]);

  setEnt('starlink', starlink.ok ? 'NOMINAL' : 'AWAITING HARVEST', starlink.ok ? 't-ok' : 't-warn', [
    ['Catalogued objects', starlink.ok ? U.nf(starlink.data.objects) : '—'],
    ['Source', starlink.ok ? 'CelesTrak via harvester' : 'CelesTrak blocks browsers'],
  ]);

  setEnt('musk', filings.ok ? 'TRACKED' : 'NO DATA', filings.ok ? 't-ok' : 't-neu', [
    ['Latest filing', filings.ok && filings.data[0] ? 'Form ' + filings.data[0].form : '—'],
    ['Filed', filings.ok && filings.data[0] ? filings.data[0].filed : '—'],
    ['Dockets naming him', cases.ok ? U.compact(cases.total) : '—'],
  ]);

  setEnt('terafab', jeti.ok ? (jeti.data.phases.some((p) => /agreement/i.test(p)) ? 'ADVANCING' : 'FILED') : 'NO DATA',
    jeti.ok ? 't-warn' : 't-neu', [
    ['JETI applications', jeti.ok ? String(jeti.data.applications) : '—'],
    ['Phase', jeti.ok ? jeti.data.phases.join(', ') : '—'],
    ['Job posts', jobs.ok ? String(jobs.data.terafab) : '—'],
  ]);

  setEnt('spacex', sx.ok ? 'FILING' : 'NO DATA', sx.ok ? 't-ok' : 't-neu', [
    ['Open SpaceX roles', jobs.ok ? U.nf(jobs.data.total) : '—'],
    ['Latest SEC form', sx.ok ? sx.data?.filings?.recent?.form?.[0] || '—' : '—'],
    ['Filed', sx.ok ? sx.data?.filings?.recent?.filingDate?.[0] || '—' : '—'],
  ]);

  setEnt('tesla', recalls.ok ? 'MONITORED' : 'NO DATA', recalls.ok ? 't-ok' : 't-neu', [
    ['Model 3 2025 recalls', recalls.ok ? String(recalls.data.length) : '—'],
    [
      'Fixed over the air',
      recalls.ok
        ? String(recalls.data.filter((r) => r.overTheAirUpdate === 'Y' || r.overTheAirUpdate === true).length)
        : '—',
    ],
    ['Source', 'NHTSA, live'],
  ]);

  /* Starship: an active hazard restriction over Brownsville plus a beach
     closure is the strongest free signal that a flight is near. */
  const starbaseTfrs = tfrData.ok ? tfrData.data.starbase.filter((t) => /HAZARD/i.test(t.type || '')) : [];
  const beachClosed = sb.ok && sb.data.beach === 'closed';
  const flightSoon = starbaseTfrs.length > 0 && beachClosed;
  setEnt(
    'starship',
    tfrData.ok ? (flightSoon ? 'FLIGHT LIKELY' : starbaseTfrs.length ? 'AIRSPACE ACTIVE' : 'QUIET') : 'NO DATA',
    flightSoon ? 't-warn' : tfrData.ok ? 't-ok' : 't-neu',
    [
      ['Hazard restrictions', tfrData.ok ? String(starbaseTfrs.length) : '—'],
      ['Boca Chica beach', sb.ok ? sb.data.beach : '—'],
      ['Latest closure order', sb.ok ? sb.data.latestOrder || '—' : '—'],
    ]
  );

  setEnt('neuralink', nl.ok ? 'RECRUITING' : 'NO DATA', nl.ok ? 't-ok' : 't-neu', [
    ['Registered trials', nl.ok ? String(nl.data.total) : '—'],
    ['Currently recruiting', nl.ok ? String(nl.data.recruiting) : '—'],
    ['Enrollment target', nl.ok ? String(nl.data.enrollmentTarget) : '—'],
  ]);

  setEnt('xai', xai.ok ? 'LITIGATION' : 'NO DATA', xai.ok ? 't-warn' : 't-neu', [
    ['Dockets naming X.AI', xai.ok ? U.compact(xai.total) : '—'],
    ['Newest', xai.ok && xai.data[0] ? xai.data[0].filed : '—'],
    ['Case', xai.ok && xai.data[0] ? String(xai.data[0].name).slice(0, 30) : '—'],
  ]);

  const vPosts = ventures.ok ? ventures.data.posts || [] : [];
  setEnt('x', vPosts.length ? 'MIRRORED' : 'AWAITING HARVEST', vPosts.length ? 't-ok' : 't-warn', [
    ['Company posts archived', vPosts.length ? String(vPosts.length) : '—'],
    ['Accounts followed', ventures.ok ? String((ventures.data.handles || []).length) : '—'],
  ]);

  setEnt('optimus', 'NOT INSTRUMENTED', 't-neu', [
    ['Status', 'no official metric exists'],
    ['Planned source', PLANNED.optimus],
  ]);

  setEnt('energy', 'NOT INSTRUMENTED', 't-neu', [
    ['Status', 'quarterly only'],
    ['Planned source', PLANNED.energy],
  ]);

  setEnt('boring', 'NOT INSTRUMENTED', 't-neu', [
    ['Status', 'no machine-readable source found'],
    ['Planned source', PLANNED.boring],
  ]);

  /* Federal awards belong on the SpaceX card. */
  if (awards.ok) {
    const node = U.qs('#ent-spacex .kv:last-child');
    if (node) {
      node.replaceChildren(
        el('span', { text: 'Federal awards' }),
        el('span', { text: '$' + U.compact(awards.data.total) })
      );
    }
  }
}

function setEnt(k, badge, cls, kvs) {
  const node = U.qs('#ent-' + k);
  if (!node) return;
  const e = ENTITIES.find((x) => x.k === k);
  U.mount(node, [
    el('div', { class: 'top' }, [
      el('h3', { text: e.n }),
      el('span', { class: 'tag ' + cls, text: badge }),
    ]),
    ...kvs.map(([a, b]) => el('div', { class: 'kv' }, [el('span', { text: a }), el('span', { text: b })])),
  ]);
}

/* ---------------- markets ---------------- */

const TICKER_NAME = {
  TSLA: 'Tesla', SPCX: 'SpaceX', INTC: 'Intel', TSM: 'TSMC',
  NVDA: 'Nvidia', AMAT: 'Applied Materials', ASML: 'ASML',
  SPY: 'S&P 500', QQQ: 'Nasdaq 100',
};

async function loadMarkets() {
  const m = await S.markets();
  if (!m.ok) {
    return U.mount('#markets', [
      el('div', { class: 'err' }, [
        el('div', { text: 'QUOTES OFFLINE' }),
        el('div', {
          style: 'color:var(--dim);margin-top:6px;line-height:1.7;max-width:74ch',
          text:
            'No keyless equity source sends CORS headers, so quotes cannot come from the ' +
            'browser at all. They require the harvester. This is a structural limit, not a bug.',
        }),
      ]),
    ]);
  }

  const q = m.data.quotes || {};
  const cards = Object.entries(q).map(([sym, v]) => {
    const up = v.changePct > 0, dn = v.changePct < 0;
    const node = el('div', { class: 'tile' }, [
      el('span', { class: 'k', text: sym + ' · ' + (TICKER_NAME[sym] || '') }),
      el('span', {
        class: 'v ' + (up ? 'up' : dn ? 'dn' : ''),
        text: v.price != null ? '$' + U.nf(v.price, 2) : '—',
      }),
      el('span', {
        class: 's',
        text:
          (v.changePct != null ? (up ? '+' : '') + v.changePct.toFixed(2) + '%' : 'no change data') +
          ' · delayed',
      }),
    ]);
    if (v.spark?.length > 3) node.appendChild(U.sparkline(v.spark, 150, 30));
    return node;
  });

  U.mount('#markets', cards.length ? cards : [el('div', { class: 'empty', text: 'no quotes in feed' })]);
  U.qs('#markets-stamp').textContent =
    `delayed · harvested ${U.ago(new Date(m.data.at))}` + (m.stale ? ' · stale' : '');
}

/* ---------------- Starship launch predictor ---------------- */

async function loadStarbase() {
  const sb = await S.starbase();
  if (!sb.ok) {
    return U.mount('#starbase', [
      el('div', { class: 'empty', text: 'Beach status needs the harvester.' }),
    ]);
  }
  const closed = sb.data.beach === 'closed';
  U.mount('#starbase', [
    U.tile(
      'Boca Chica beach',
      closed ? 'CLOSED' : sb.data.beach === 'open' ? 'OPEN' : 'UNKNOWN',
      closed ? 'Closures precede a flight or static fire' : 'No closure in effect',
      closed ? 'a' : ''
    ),
    U.tile('Latest mayoral order', sb.data.latestOrder || '—', `${sb.data.orderCount} orders seen`),
    U.tile('Checked', U.ago(new Date(sb.data.at)), 'starbase.texas.gov'),
  ]);
}

/* ---------------- weather ---------------- */

async function loadWeather() {
  const [bro, mlb] = await Promise.all([
    S.forecast('starbase', 'BRO', 91, 9),
    S.forecast('cape', 'MLB', 58, 69),
  ]);
  const card = (name, r) =>
    r.ok
      ? U.tile(name, `${r.data.temp}°${r.data.unit}`, `${r.data.short} · wind ${r.data.wind} ${r.data.dir}`)
      : U.tile(name, 'OFFLINE', 'NWS unreachable');
  U.mount('#weather', [card('Starbase', bro), card('Cape Canaveral', mlb)]);
}

/* ---------------- boot ---------------- */

startClock();
wireHealth();

/* ---------------- ledger ---------------- */

function fmtDate(d) {
  if (!d) return null;
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', timeZone: 'UTC' });
}
const fmtX = (r, n = 2) => (r == null ? null : r.toFixed(n) + '×');

async function loadLedger() {
  const tiles = document.getElementById('ledger-tiles');
  const r = await S.promises();
  if (!r.ok) {
    tiles.innerHTML = '';
    tiles.appendChild(el('div', { class: 'err' }, 'Ledger unavailable: ' + (r.error || 'unknown')));
    return;
  }

  const a = analyse(r.data, new Date());
  ledgerTiles(tiles, a);
  drawKM(a);
  ledgerNote(a);
  ledgerPending(a);
  ledgerDone(a);
}

function ledgerTiles(mount, a) {
  mount.innerHTML = '';
  const naiveGap = a.medianR && a.naiveMedian ? a.medianR / a.naiveMedian : null;

  const t = (k, v, sub, cls, title) => {
    const node = U.tile(k, v, sub, cls || '');
    if (title) node.title = title;
    return node;
  };

  mount.appendChild(
    t(
      'Typical slip',
      fmtX(a.medianR) || '—',
      a.p25R && a.p75R ? `half land between ${fmtX(a.p25R, 1)} and ${fmtX(a.p75R, 1)}` : '',
      'a',
      'Kaplan-Meier median. A commitment typically takes this multiple of the time originally ' +
        'stated, measured from the day he said it.'
    )
  );
  mount.appendChild(
    t(
      'Counting only what shipped',
      fmtX(a.naiveMedian, 2) || '—',
      naiveGap ? `understates the real slip by ${naiveGap.toFixed(2)}×` : '',
      '',
      'The obvious way to compute this, and the wrong one. The commitments that slip worst are ' +
        'still outstanding, so averaging only delivered items quietly drops them.'
    )
  );
  mount.appendChild(
    t(
      'Delivered',
      `${a.counts.delivered}/${a.counts.total}`,
      `${a.onTime} on time or early · ${a.counts.pending} open · ${a.counts.abandoned} dropped`,
      '',
      'Status across the whole dataset.'
    )
  );
  mount.appendChild(
    t(
      'Slip vs promise length',
      a.horizonEffect == null ? '—' : a.horizonEffect.toFixed(2),
      a.horizonEffect != null && Math.abs(a.horizonEffect) < 0.3
        ? 'no relationship: slip is proportional'
        : 'rank correlation',
      '',
      'Spearman correlation between how long a promise was and how badly it slipped. Near zero ' +
        'means long and short promises slip by the same multiple, which is what makes a ratio the ' +
        'right unit.'
    )
  );
}

function ledgerNote(a) {
  const n = document.getElementById('ledger-note');
  n.innerHTML = '';
  n.appendChild(el('h3', { style: 'margin-bottom:10px' }, 'Why not just average'));
  n.appendChild(
    el(
      'p',
      { style: 'font-size:13.5px;color:var(--pewter);line-height:1.6' },
      'A promise that has not happened yet is not missing data. It carries real information: ' +
        'the slip is at least what has already elapsed. Dropping those rows and averaging the ' +
        'rest is survivorship bias, and it biases in his favour, because the worst offenders are ' +
        'exactly the ones still open.'
    )
  );
  n.appendChild(
    el(
      'p',
      { style: 'font-size:13.5px;color:var(--pewter);line-height:1.6;margin-top:9px' },
      'Kaplan-Meier uses the open commitments without inventing completion dates for them. On ' +
        'this dataset that is the difference between ' +
        (fmtX(a.naiveMedian) || '—') +
        ' and ' +
        (fmtX(a.medianR) || '—') +
        '.'
    )
  );

  if (a.entityStats.length >= 2) {
    const wrap = el('div', { style: 'margin-top:12px;display:flex;flex-direction:column;gap:6px' });
    wrap.appendChild(el('div', { class: 'eyebrow' }, 'By operation'));
    for (const e of a.entityStats) {
      wrap.appendChild(
        el('div', { class: 'kvrow' }, [
          el('span', {}, e.entity),
          el('span', { class: 'num' }, `${fmtX(e.medianR, 2) || 'n/a'}  ·  n=${e.n}`),
        ])
      );
    }
    n.appendChild(wrap);
  }

  n.appendChild(
    el(
      'p',
      { class: 'stamp', style: 'margin-top:12px;line-height:1.6' },
      `Abandoned commitments (${a.counts.abandoned}) are treated as merely late rather than never. ` +
        'That is the generous reading; they will not be delivered at all.'
    )
  );
}

function drawKM(a) {
  const c = document.getElementById('km');
  if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const amber = css('--amber') || '#FFB114';
  const hair = css('--hairline') || '#242A31';
  const dim = css('--dim') || '#5A626B';
  const bone = css('--bone') || '#E7E9EB';
  const pewter = css('--pewter') || '#8B939C';

  const L = 52;
  const R = 18;
  const T = 16;
  const B = 44;
  const maxR = Math.max(5, Math.ceil((a.steps[a.steps.length - 1]?.r || 5) + 0.5));
  const x = (r) => L + (r / maxR) * (W - L - R);
  const y = (s) => T + (1 - s) * (H - T - B);

  ctx.clearRect(0, 0, W, H);
  ctx.font = '11px ui-monospace, "SF Mono", Menlo, monospace';

  // grid
  ctx.strokeStyle = hair;
  ctx.lineWidth = 1;
  ctx.fillStyle = dim;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let s = 0; s <= 1.0001; s += 0.25) {
    const yy = Math.round(y(s)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(L, yy);
    ctx.lineTo(W - R, yy);
    ctx.stroke();
    ctx.fillText(Math.round(s * 100) + '%', L - 8, yy);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let r = 0; r <= maxR; r++) {
    const xx = Math.round(x(r)) + 0.5;
    ctx.strokeStyle = r === 1 ? dim : hair;
    ctx.beginPath();
    ctx.moveTo(xx, T);
    ctx.lineTo(xx, H - B);
    ctx.stroke();
    ctx.fillStyle = dim;
    ctx.fillText(r + '×', xx, H - B + 8);
  }

  // "on time" marker
  ctx.fillStyle = pewter;
  ctx.textAlign = 'left';
  ctx.fillText('on time', x(1) + 6, T + 4);

  const steps = a.steps;
  const path = (key) => {
    ctx.beginPath();
    let prev = 1;
    ctx.moveTo(x(0), y(1));
    for (const st of steps) {
      ctx.lineTo(x(st.r), y(prev));
      ctx.lineTo(x(st.r), y(st[key]));
      prev = st[key];
    }
    ctx.lineTo(x(maxR), y(prev));
  };

  // confidence band
  ctx.save();
  ctx.beginPath();
  let prevHi = 1;
  ctx.moveTo(x(0), y(1));
  for (const st of steps) {
    ctx.lineTo(x(st.r), y(prevHi));
    ctx.lineTo(x(st.r), y(st.hi));
    prevHi = st.hi;
  }
  ctx.lineTo(x(maxR), y(prevHi));
  let prevLo = 1;
  const rev = [...steps].reverse();
  ctx.lineTo(x(maxR), y(rev[0] ? rev[0].lo : 1));
  for (const st of rev) {
    ctx.lineTo(x(st.r), y(st.lo));
    prevLo = st.lo;
  }
  ctx.lineTo(x(0), y(1));
  ctx.closePath();
  ctx.fillStyle = amber;
  ctx.globalAlpha = 0.1;
  ctx.fill();
  ctx.restore();

  // survival curve
  ctx.strokeStyle = amber;
  ctx.lineWidth = 2;
  path('s');
  ctx.stroke();

  // censoring ticks
  ctx.strokeStyle = pewter;
  ctx.lineWidth = 1;
  const sAt = (r) => {
    let cur = 1;
    for (const st of steps) {
      if (st.r > r) break;
      cur = st.s;
    }
    return cur;
  };
  for (const o of a.all) {
    if (!o.censored || o.r > maxR) continue;
    const xx = x(o.r);
    const yy = y(sAt(o.r));
    ctx.beginPath();
    ctx.moveTo(xx, yy - 5);
    ctx.lineTo(xx, yy + 5);
    ctx.stroke();
  }

  // median crosshair
  if (a.medianR != null) {
    ctx.strokeStyle = bone;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L, y(0.5));
    ctx.lineTo(x(a.medianR), y(0.5));
    ctx.lineTo(x(a.medianR), H - B);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = bone;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('median ' + fmtX(a.medianR), x(a.medianR) + 7, y(0.5) - 5);
  }

  ctx.fillStyle = dim;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('slip ratio: elapsed ÷ promised', (L + W - R) / 2, H - 16);
  ctx.textAlign = 'left';
  ctx.fillText('| vertical ticks are commitments still open', L, H - 16);
}

function ledgerPending(a) {
  const t = document.getElementById('ledger-pending');
  t.innerHTML = '';
  t.appendChild(
    el('thead', {}, [
      el('tr', {}, [
        el('th', {}, 'Commitment'),
        el('th', {}, 'Said'),
        el('th', {}, 'Promised'),
        el('th', {}, 'Now at'),
        el('th', {}, 'Calibrated'),
        el('th', {}, '50% range'),
      ]),
    ])
  );
  const body = el('tbody');
  for (const o of a.forecasts) {
    const F = o.f;
    const late = o.r > 1;
    body.appendChild(
      el('tr', {}, [
        el('td', { class: 'key' }, [
          o.p.source
            ? el('a', { href: o.p.source, target: '_blank', rel: 'noopener' }, o.p.what)
            : document.createTextNode(o.p.what),
          el('small', {}, o.p.entity + (o.p.context ? ' · ' + o.p.context : '')),
        ]),
        el('td', { class: 'num' }, o.p.made.slice(0, 7)),
        el('td', { class: 'num' }, o.p.promised.slice(0, 7)),
        el('td', { class: 'num', style: late ? 'color:var(--drop)' : '' }, fmtX(o.r, 1)),
        el(
          'td',
          { class: 'num', style: 'color:var(--amber)' },
          F.medianDate ? fmtDate(F.medianDate) : 'beyond record'
        ),
        el(
          'td',
          { class: 'num', style: 'color:var(--dim)' },
          F.p25Date ? `${fmtDate(F.p25Date)} – ${F.p75Date ? fmtDate(F.p75Date) : '?'}` : '—'
        ),
      ])
    );
  }
  t.appendChild(body);
}

function ledgerDone(a) {
  const t = document.getElementById('ledger-done');
  t.innerHTML = '';
  t.appendChild(
    el('thead', {}, [
      el('tr', {}, [
        el('th', {}, 'Commitment'),
        el('th', {}, 'Said'),
        el('th', {}, 'Promised'),
        el('th', {}, 'Happened'),
        el('th', {}, 'Slip'),
      ]),
    ])
  );
  const body = el('tbody');
  const rows = [...a.delivered, ...a.abandoned].sort((x, y2) => y2.r - x.r);
  for (const o of rows) {
    const dropped = o.p.status === 'abandoned';
    const early = !dropped && o.r <= 1;
    body.appendChild(
      el('tr', {}, [
        el('td', { class: 'key' }, [
          o.p.source
            ? el('a', { href: o.p.source, target: '_blank', rel: 'noopener' }, o.p.what)
            : document.createTextNode(o.p.what),
          el('small', {}, o.p.entity + (o.p.context ? ' · ' + o.p.context : '')),
        ]),
        el('td', { class: 'num' }, o.p.made.slice(0, 7)),
        el('td', { class: 'num' }, o.p.promised.slice(0, 7)),
        el(
          'td',
          { class: 'num' },
          dropped ? el('span', { class: 'tag t-drop' }, 'dropped') : o.p.delivered.slice(0, 7)
        ),
        el(
          'td',
          {
            class: 'num',
            style: dropped ? 'color:var(--dim)' : early ? 'color:var(--surge)' : 'color:var(--amber)',
          },
          dropped ? '—' : fmtX(o.r, 2)
        ),
      ])
    );
  }
  t.appendChild(body);
}

loadState();
loadTransmission();
loadCircadian();
loadPersonal();
loadMarkets();
loadTerafab();
loadCatalysts();
loadStarbase();
loadEmpire();
loadWeather();
loadLedger();

const mq = window.matchMedia('(prefers-color-scheme: dark)');
if (mq.addEventListener) mq.addEventListener('change', () => { loadCircadian(); loadLedger(); });
new MutationObserver(() => { loadCircadian(); loadLedger(); }).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
