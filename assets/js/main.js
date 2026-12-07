/* main.js — orchestration.

   Every panel loads independently. A source going down degrades its own panel
   and nothing else. Nothing here blocks on anything else. */

import * as S from './sources.js';
import * as U from './ui.js';
import { health } from './net.js';
import { axisFromSeries, offlineAxis, regime, silenceWindows, percentile } from './state.js';
import { analyse } from './promises.js';
import { PROJECTS, COMING_UP, TERAFAB, LOUISIANA, CHECKED, GLOSSARY } from './briefs.js';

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
    const snap = rows.filter((r) => r.status === 'snapshot').length;

    dot.className = 'healthdot ' + (down ? 'bad' : stale || pending || snap ? 'warn' : 'ok');
    U.qs('#healthlabel').textContent = down
      ? `${down} source${down > 1 ? 's' : ''} down`
      : snap
      ? `${snap} from snapshot`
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
                  : r.status === 'stale' || r.status === 'pending' || r.status === 'snapshot'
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

  const [tone, vol, views, posts, series] = await Promise.all([
    S.gdeltSeries('tone'),
    S.gdeltSeries('volume'),
    S.pageviews('Elon_Musk', 365),
    S.harvested('posts'),
    S.harvested('series'),
  ]);

  const axes = [];

  /* A press series that stopped months ago must not be ranked as "this week".
     GDELT throttles hard, so a harvest can fail and leave an old file behind. */
  const lastOf = (r) => (r.ok && r.data?.length ? new Date(r.data[r.data.length - 1].date).getTime() : 0);
  for (const r of [tone, vol]) {
    const last = lastOf(r);
    if (r.ok && (!last || Date.now() - last > 10 * 864e5)) {
      r.ok = false;
      r.staleNote = last ? 'last reading ' + new Date(last).toISOString().slice(0, 10) : 'no readings';
    }
  }

  /* Behavioural axes read the derived daily series rather than the archive
     itself. A year of his posting is 5.5 MB with the text attached; the counts
     are 91 KB. The harvester does the arithmetic once instead of every visitor
     downloading the raw archive to do it themselves. */
  const daily = Array.isArray(series.data?.series) ? series.data.series : null;

  if (daily && daily.length >= 8) {
    const toSeries = (key) => daily.map((d) => ({ date: new Date(d.d + 'T00:00:00Z'), value: d[key] }));
    axes.push(
      axisFromSeries('velocity', 'VELOCITY', toSeries('n'), {
        describe: (c) => `${c.toFixed(1)} posts/day, 7-day average`,
      })
    );
    axes.push(
      axisFromSeries('nocturnal', 'NOCTURNAL', toSeries('night'), {
        describe: (c) => `${c.toFixed(1)} posts/night between midnight and 05:00 local`,
      })
    );
  } else {
    const why = series.ok
      ? `The derived series holds ${daily ? daily.length : 0} days; 8 are needed. It rebuilds on ` +
        `the next harvest.`
      : 'The harvester has not run yet. These two axes are the only ones that need it; everything ' +
        'else on this page is fetched directly by your browser.';
    const short = series.ok ? `series ${daily ? daily.length : 0}/8 days` : 'needs harvester';
    axes.push(offlineAxis('velocity', 'VELOCITY', short, why));
    axes.push(offlineAxis('nocturnal', 'NOCTURNAL', short, why));
  }

  axes.push(
    tone.ok
      ? axisFromSeries('valence', 'VALENCE', tone.data, {
          invertLow: true,
          describe: (c, p) => `Average news tone ${c.toFixed(2)}; higher is more positive coverage`,
        })
      : offlineAxis('valence', 'VALENCE', tone.staleNote || 'GDELT throttled', tone.staleNote ? 'The news-tone feed has not updated since then, so no current reading is shown.' : GDELT_NOTE)
  );

  axes.push(
    vol.ok
      ? axisFromSeries('coverage', 'COVERAGE', vol.data, {
          describe: (c) => `${c.toFixed(3)}% of all monitored world coverage mentions him`,
        })
      : offlineAxis('coverage', 'COVERAGE', vol.staleNote || 'GDELT throttled', vol.staleNote ? 'The news-volume feed has not updated since then, so no current reading is shown.' : GDELT_NOTE)
  );

  axes.push(
    views.ok
      ? axisFromSeries('attention', 'ATTENTION', views.data, {
          describe: (c) => `${Math.round(c).toLocaleString()} Wikipedia views/day, 7-day average`,
        })
      : offlineAxis('attention', 'ATTENTION', 'Wikimedia unreachable')
  );

  /* Plain names. The old labels (VELOCITY, VALENCE) needed the method page to
     decode; each gauge now carries the question it answers and a reading in
     ordinary words, with the raw figure underneath. */
  const MORE = ['far more than usual', 'more than usual', 'about his normal', 'less than usual', 'far less than usual'];
  const PLAIN = {
    velocity: ['Posting', 'How much is he posting?', MORE],
    nocturnal: ['Late nights', 'Is he posting between midnight and 5am?', MORE],
    valence: ['Press tone', 'Is the news about him friendly or hostile?',
      ['far friendlier than usual', 'friendlier than usual', 'about normal', 'more hostile than usual', 'far more hostile than usual']],
    coverage: ['In the news', 'How much of the world\u2019s news is about him?', MORE],
    attention: ['Public curiosity', 'How many people are looking him up?', MORE],
  };
  for (const a of axes) {
    const P = PLAIN[a.key];
    if (!P) continue;
    a.label = P[0];
    a.q = P[1];
    if (a.live && a.pct != null && !a.building) {
      a.plain = P[2][a.pct >= 85 ? 0 : a.pct >= 60 ? 1 : a.pct > 40 ? 2 : a.pct > 15 ? 3 : 4];
    }
  }

  U.mount('#gauges', axes.map(U.gauge));

  const r = regime(axes);
  U.mount('#regime', [
    el('div', {}, [
      el('div', { class: 'eyebrow', text: 'This week in one word' }),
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

  return { tone, views };
}



/* ---------------- shared launch helpers ---------------- */

const PRECISE = new Set(['Second', 'Minute', 'Hour']);

function splitName(name) {
  const [veh, ...rest] = String(name || '').split('|');
  return [veh.trim().replace(' Block 5', ''), rest.join('|').trim() || veh.trim()];
}

/** Launches still ahead of us, or lifted off within the last two hours. */
function upcoming(list) {
  return (list || []).filter((l) => l.net && new Date(l.net).getTime() > Date.now() - 2 * 3600e3);
}

/** A clock only when the source gives a real time. "Sometime in December" is
    shown as a month, because a countdown to the last day of it would be fiction. */
function whenText(l) {
  const t = new Date(l.net);
  const tbd = l.status === 'TBD';
  if (PRECISE.has(l.precision) && !tbd) {
    return {
      clock: true,
      text: t.toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }),
    };
  }
  if (l.precision === 'Day' || l.precision === 'Morning' || l.precision === 'Afternoon') {
    return { clock: false, text: t.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) };
  }
  if (/^Quarter/.test(l.precision || '')) {
    return { clock: false, text: 'Q' + (Math.floor(t.getUTCMonth() / 3) + 1) + ' ' + t.getUTCFullYear() };
  }
  return { clock: false, text: t.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

function plainStatus(l) {
  return (
    { Go: 'confirmed, go for launch', TBC: 'date awaiting confirmation', TBD: 'no firm date yet', Hold: 'on hold', 'In Flight': 'in flight now', Success: 'launched' }[l.status] ||
    (l.statusName || '').toLowerCase()
  );
}

const dayStr = (d) => new Date(d).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const daysUntil = (d) => Math.ceil((new Date(d).getTime() - Date.now()) / 864e5);
const clip = (t, n) => (t && t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t || '');
const srcLink = (src, pre = 'source: ') =>
  src ? el('a', { class: 'src', href: src[1], target: '_blank', rel: 'noopener noreferrer', text: pre + src[0] }) : null;

/* ---------------- context for a post ----------------
   Three kinds, in the order a reader needs them: what he was answering, what
   the jargon means, and how far the post travelled. */

let CTX = {};
async function loadCtx() {
  const r = await S.harvested('context');
  if (r.ok && r.data?.ctx) CTX = r.data.ctx;
}

function ctxBlock(p, max = 300) {
  const c = CTX[p.id];
  if (!c || !c.to || c.kind === 'own') return null;
  const who = c.to.name ? `${c.to.name} (@${c.to.handle})` : '@' + c.to.handle;
  const lead = c.kind === 'reply' ? 'He was replying to ' : 'He was quoting ';
  return el('div', { class: 'ctx' }, [
    el('span', { class: 'cl' }, [
      document.createTextNode(lead + who + (c.to.text ? ', who wrote:' : '')),
      c.to.url ? el('a', { href: c.to.url, target: '_blank', rel: 'noopener noreferrer', text: 'original' }) : null,
    ]),
    c.to.text ? el('span', { class: 'ct', text: clip(c.to.text, max) }) : null,
  ]);
}

function glossBlock(p, limit = 2) {
  const hay = (p.text || '') + ' ' + (CTX[p.id]?.to?.text || '');
  const notes = GLOSSARY.filter(([re]) => re.test(hay)).slice(0, limit).map(([, note]) => note);
  if (!notes.length) return null;
  return el('div', { class: 'gloss' }, [el('b', { text: 'For context: ' }), document.createTextNode(notes.join(' '))]);
}

function reachText(p) {
  const c = CTX[p.id];
  if (!c || c.likes == null) return null;
  return `${U.compact(c.likes)} likes` + (c.replies != null ? ` · ${U.compact(c.replies)} replies` : '');
}

function postNode(p, max = 600) {
  const reach = reachText(p);
  const c = CTX[p.id];
  return el('div', { class: 'post' }, [
    ctxBlock(p),
    el('div', { class: 'pt', text: clip(p.text, max) || '(no text, media only)' }),
    glossBlock(p),
    el('div', { class: 'pm' }, [
      el('span', { 'data-ago': p.t, text: U.ago(new Date(p.t)) }),
      el('span', { text: new Date(p.t).toLocaleString('en-US', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }),
      c && c.kind === 'own' ? el('span', { text: 'his own post, not a reply' }) : null,
      reach ? el('span', { text: reach }) : null,
      p.url ? el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', text: 'open on X' }) : null,
    ]),
  ]);
}

function stageStrip(stages) {
  return el('ol', { class: 'stages' }, stages.map((st) =>
    el('li', { class: st.done ? 'done' : st.now ? 'now' : '' }, [
      el('span', { class: 'dot' }),
      el('span', { class: 'st', text: st.t }),
      el('span', { class: 'sd', text: st.d }),
    ])
  ));
}

/* ---------------- right now ---------------- */

let dataAt = null;

async function loadNow() {
  const [board, posts, series, mk, sl] = await Promise.all([
    S.launchBoard(),
    S.harvested('posts'),
    S.harvested('series'),
    S.markets(),
    S.harvested('starlink'),
    loadCtx(),
  ]);

  /* hero: the next launch */
  const next = board.ok ? upcoming(board.data.spacex)[0] : null;
  if (next) {
    const w = whenText(next);
    const [veh, mission] = splitName(next.name);
    U.mount('#now-launch', [
      el('div', { class: 'eyebrow', text: 'Next SpaceX launch' }),
      el('div', { class: 'big' + (w.clock ? ' tick' : ''), 'data-t0': w.clock ? next.net : null, 'data-plain': '1', text: w.clock ? countdownPlain(new Date(next.net)) : w.text }),
      el('div', { class: 'hl', text: mission + ' on ' + veh }),
      el('div', { class: 'hs', text: [w.clock ? w.text : null, next.location, plainStatus(next)].filter(Boolean).join(' · ') }),
      next.mission ? el('p', { class: 'hd', text: clip(next.mission, 230) }) : null,
      el('div', { class: 'stamp', text: board.tier + (board.stale ? ' · schedule may have moved' : '') }),
    ]);
  } else {
    U.mount('#now-launch', [
      el('div', { class: 'eyebrow', text: 'Next SpaceX launch' }),
      el('div', { class: 'hl', text: 'Launch schedule unreachable' }),
      el('div', { class: 'hs', text: 'Launch Library 2 did not answer and there is no saved copy yet.' }),
    ]);
  }

  /* hero: his latest post */
  const list = posts.ok ? posts.data?.posts || [] : [];
  /* A one-word reply to someone else says nothing on its own, so the hero
     shows his latest standalone post and counts the replies sent since. */
  const isReply = (p) => /^\s*@\w/.test(p.text || '');
  const withText = list.find((p) => p.text && p.text.trim().length > 12 && !isReply(p)) || list.find((p) => p.text && p.text.trim());
  const since = withText ? list.filter((p) => new Date(p.t) > new Date(withText.t)).length : 0;
  if (withText) {
    const stamps = series.ok ? series.data?.stamps || [] : [];
    const cut = Date.now() / 1000 - 86400;
    const last24 = stamps.filter((t) => t >= cut).length;
    const daily = (series.data?.series || []).slice(-365).map((d) => d.n).sort((a, b) => a - b);
    const typical = daily.length ? daily[Math.floor(daily.length / 2)] : null;
    U.mount('#now-post', [
      el('div', { class: 'eyebrow', text: 'His latest post' }),
      ctxBlock(withText, 240),
      el('div', { class: 'quote', text: clip(withText.text, 420) }),
      glossBlock(withText),
      el('div', { class: 'pm' }, [
        reachText(withText) ? el('span', { text: reachText(withText) }) : null,
        el('span', { 'data-ago': withText.t, text: U.ago(new Date(withText.t)) }),
        el('a', { href: withText.url, target: '_blank', rel: 'noopener noreferrer', text: 'open on X' }),
        el('a', { href: '#band-words', text: 'more of his posts' }),
      ]),
      typical != null
        ? el('div', { class: 'hs', style: 'margin-top:auto', text:
            (since ? `He has replied to other people ${since} time${since === 1 ? '' : 's'} since, most recently ${U.ago(new Date(list[0].t))}. ` : '') +
            `${last24} posts and replies in the last 24 hours. A normal day for him is about ${typical}.` })
        : null,
    ]);
  } else {
    U.mount('#now-post', [
      el('div', { class: 'eyebrow', text: 'The last thing he posted' }),
      el('div', { class: 'hs', text: 'His timeline needs the harvester, which has not run yet.' }),
    ]);
  }

  /* tiles */
  const tiles = [];
  if (board.ok) {
    const sn = upcoming(board.data.starshipNext)[0];
    const sp = (board.data.starshipPrev || [])[0];
    if (sn) {
      const w = whenText(sn);
      const flight = (sn.name.match(/Flight \d+/) || [splitName(sn.name)[1]])[0];
      const rep = COMING_UP.find((c) => /Flight/.test(c.what) && new Date(c.when).getTime() > Date.now() - 864e5);
      tiles.push(U.tile('Next Starship flight', flight, w.clock ? w.text : `${w.text}, ${plainStatus(sn)}` + (rep ? `. Notices point to ${dayStr(rep.when).replace(/,? \d{4}$/, '')} at the earliest` : ''), 'a'));
    }
    if (sp) {
      const flight = (sp.name.match(/Flight \d+/) || ['Starship'])[0];
      const d = Math.floor((Date.now() - new Date(sp.net).getTime()) / 864e5);
      tiles.push(U.tile('Last Starship flight', `${d} days ago`, `${flight} · ${dayStr(sp.net)} · ${(sp.statusName || sp.status || '').replace('Launch ', '').toLowerCase()}`));
    }
    if (board.data.spacexLaunchesThisYear) {
      const doy = Math.max(1, Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 1)) / 864e5));
      tiles.push(U.tile(`SpaceX launches in ${new Date().getUTCFullYear()}`, String(board.data.spacexLaunchesThisYear), `one every ${(doy / board.data.spacexLaunchesThisYear).toFixed(1)} days on average`));
    }
  }
  if (sl.ok && sl.data?.objects) {
    tiles.push(U.tile('Starlink satellites in orbit', U.nf(sl.data.objects), 'tracked objects, counted ' + U.ago(new Date(sl.data.at))));
  }
  if (mk.ok) {
    for (const sym of ['TSLA', 'SPCX']) {
      const v = mk.data.quotes?.[sym];
      if (!v?.price) continue;
      const up = v.changePct > 0, dn = v.changePct < 0;
      tiles.push(U.tile(`${TICKER_NAME[sym]} share price`, '$' + U.nf(v.price, 2), (v.changePct != null ? `${up ? 'up' : dn ? 'down' : 'flat'} ${Math.abs(v.changePct).toFixed(1)}% on the day` : '') + ' · delayed', up ? 'up' : dn ? 'dn' : ''));
    }
  }
  U.mount('#now-tiles', tiles);

  /* coming up: the schedule plus the dated events no API carries */
  const ev = [];
  if (board.ok) {
    for (const l of upcoming(board.data.spacex).slice(1, 4)) {
      const w = whenText(l);
      if (!w.clock) continue;
      const [veh, mission] = splitName(l.name);
      ev.push({ t: new Date(l.net), what: `${mission} launches on ${veh}`, why: [l.location, plainStatus(l)].filter(Boolean).join(' · '), tier: l.status === 'Go' ? 'confirmed' : 'scheduled' });
    }
  }
  for (const c of COMING_UP) {
    const t = new Date(c.when + 'T23:59:00Z');
    if (t.getTime() > Date.now()) ev.push({ t, what: c.what, why: c.why, tier: c.tier, src: c.src });
  }
  ev.sort((a, b) => a.t - b.t);
  U.mount('#now-upnext', ev.length ? [
    el('div', { class: 'eyebrow', style: 'margin:16px 0 4px', text: 'Coming up' }),
    el('div', { class: 'rows' }, ev.slice(0, 6).map((e) =>
      el('div', { class: 'row' }, [
        el('span', { class: 'd', text: e.t.toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + (daysUntil(e.t) <= 1 ? ' · soon' : ` · ${daysUntil(e.t)}d`) }),
        el('span', { class: 't' }, [document.createTextNode(e.what), el('small', {}, [document.createTextNode(e.why + ' '), srcLink(e.src, '')].filter(Boolean))]),
        el('span', { class: 'tag ' + (e.tier === 'confirmed' ? 't-ok' : e.tier === 'reported' ? 't-warn' : 't-neu'), text: e.tier }),
      ])
    )),
  ] : []);

  const ats = [posts.data?.at, board.data?.at, mk.data?.at].filter(Boolean).map((x) => +new Date(x));
  dataAt = ats.length ? Math.max(...ats) : null;
  tickLive();
}

function countdownPlain(t) {
  const ms = t.getTime() - Date.now();
  if (ms <= 0) return 'Lifted off ' + U.ago(t);
  let s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const p = (n) => String(n).padStart(2, '0');
  return d > 0 ? `${d}d ${p(h)}h ${p(m)}m ${p(s)}s` : `${p(h)}h ${p(m)}m ${p(s)}s`;
}

function tickLive() {
  const n = U.qs('#live-stamp');
  if (!n) return;
  const old = dataAt == null || Date.now() - dataAt > 90 * 60 * 1000;
  n.classList.toggle('old', old);
  n.lastChild.textContent = dataAt == null
    ? 'waiting for data'
    : old
    ? `data last refreshed ${U.ago(new Date(dataAt))}; the harvester is not running`
    : `live · data refreshed ${U.ago(new Date(dataAt))} · this page re-checks every minute`;
}

/* One clock for every countdown and every "x minutes ago" on the page. */
setInterval(() => {
  document.querySelectorAll('.tick[data-t0]').forEach((n) => {
    const t = new Date(n.getAttribute('data-t0'));
    n.textContent = n.hasAttribute('data-plain') ? countdownPlain(t) : U.tminus(t);
  });
  document.querySelectorAll('[data-ago]').forEach((n) => {
    n.textContent = U.ago(new Date(n.getAttribute('data-ago')));
  });
  tickLive();
}, 1000);

/* ---------------- in his own words ---------------- */

const WORD_TOPICS = [
  ['all', 'His posts'],
  ['replies', 'Replies and one-liners'],
  ['starship', 'Starship'],
  ['terafab', 'Chips and Terafab'],
  ['tesla', 'Tesla'],
  ['optimus', 'Optimus'],
  ['xai', 'xAI and Grok'],
  ['starlink', 'Starlink'],
  ['neuralink', 'Neuralink'],
  ['louisiana', 'Louisiana'],
];
let wordTopic = 'all';
let wordLimit = 8;

async function loadWords() {
  const [posts, topics] = await Promise.all([S.harvested('posts'), S.topics(), loadCtx()]);
  const all = posts.ok ? (posts.data?.posts || []).filter((p) => p.text && p.text.trim()) : [];

  if (!all.length) {
    /* Fallback tier: third-party coverage, labelled as not his words. */
    U.mount('#words', el('div', { class: 'empty', text: 'His timeline needs the harvester. Showing press coverage below instead, which is not his words.' }));
    const arts = await S.gdeltRecent();
    if (arts.ok) U.mount('#newsrows', U.rowList(arts.data.slice(0, 7).map((x) => ({ left: U.ago(x.seen), title: x.title, href: x.url, sub: x.domain }))));
    return;
  }

  /* Most of what he sends is a reply or a one-word reaction to someone else.
     Those are kept, on their own tab, so the first tab reads as statements. */
  const minor = (p) => /^\s*@\w/.test(p.text || '') || p.text.trim().length < 25;
  const byTopic = (k) =>
    k === 'all' ? all.filter((p) => !minor(p)) : k === 'replies' ? all.filter(minor) : topics.ok ? topics.data?.topics?.[k] || [] : [];
  U.mount('#words-chips', WORD_TOPICS.map(([k, label]) => {
    const n = k === 'all' || k === 'replies' ? null : byTopic(k).length;
    return el('button', {
      class: 'chip' + (k === wordTopic ? ' on' : ''),
      'aria-pressed': k === wordTopic ? 'true' : 'false',
      onclick: () => { wordTopic = k; wordLimit = 8; loadWords(); },
      text: label + (n ? ` ${n}` : ''),
    });
  }));

  const list = byTopic(wordTopic);
  const shown = list.slice(0, wordLimit);
  U.mount('#words', shown.length ? [
    ...shown.map((p) => postNode(p)),
    list.length > wordLimit
      ? el('button', { class: 'chip more', onclick: () => { wordLimit += 12; loadWords(); }, text: `show more (${list.length - wordLimit} left)` })
      : null,
  ] : el('div', { class: 'empty', text: 'Nothing from him on this subject in the archive since August.' }));

  U.qs('#words-stamp').textContent = `archive checked ${U.ago(new Date(posts.data.at))} · ${U.nf(posts.data.count || 0)} posts on record`;
}

/* ---------------- what he is working on ---------------- */

async function loadProjects() {
  const [topics, board, sl, nl] = await Promise.all([S.topics(), S.launchBoard(), S.harvested('starlink'), S.neuralink(), loadCtx()]);

  const live = {};
  if (board.ok) {
    const sn = upcoming(board.data.starshipNext)[0];
    if (sn) {
      const flight = (sn.name.match(/Flight \d+/) || ['The next flight'])[0];
      live.starship = `${flight} is listed for ${whenText(sn).text} (${plainStatus(sn)}).`;
    }
  }
  if (sl.ok && sl.data?.objects) live.starlink = `${U.nf(sl.data.objects)} Starlink objects are being tracked in orbit, counted ${U.ago(new Date(sl.data.at))}.`;
  if (nl.ok) live.neuralink = `${nl.data.total} registered clinical studies, ${nl.data.recruiting} of them recruiting, aiming for ${nl.data.enrollmentTarget} participants in all.`;

  U.mount('#projects', PROJECTS.map((pr) => {
    const hits = topics.ok ? topics.data?.topics?.[pr.topic] || [] : [];
    const said = hits.find((p) => p.text.trim().length > 40) || hits[0] || null;
    const status = [pr.status, live[pr.key]].filter(Boolean).join(' ');
    return el('div', { class: 'proj' }, [
      el('h3', { text: pr.name }),
      el('p', { class: 'what', text: pr.what }),
      el('div', { class: 'eyebrow', text: 'Where it stands' }),
      el('p', { class: 'stat', text: status || 'No live reading available.' }),
      srcLink(pr.src),
      el('div', { class: 'eyebrow', style: 'margin-top:6px', text: 'Latest on this from his own feed' }),
      said
        ? el('div', { class: 'said' }, [
            ctxBlock(said, 150),
            el('span', { text: '“' + clip(said.text, 240) + '”' }),
            el('span', { class: 'pm' }, [
              el('span', { 'data-ago': said.t, text: U.ago(new Date(said.t)) }),
              el('a', { href: said.url, target: '_blank', rel: 'noopener noreferrer', text: 'open on X' }),
            ]),
          ])
        : el('p', { class: 'stat dim', text: 'Nothing found in his posts since August.' }),
    ]);
  }));
}

/* ---------------- Terafab, explained ---------------- */

async function loadTerafabExplained() {
  const T = TERAFAB;
  const card = (c) => el('div', { class: 'panel xp' }, [
    el('h3', { text: c.h }),
    c.who ? el('div', { class: 'eyebrow', text: 'For: ' + c.who }) : null,
    el('p', { text: c.p }),
    srcLink(c.src),
  ]);
  const head = (t) => el('h3', { class: 'sub', text: t });

  U.qs('#tfx-stamp').textContent = `written explanation · facts checked ${CHECKED} · every claim linked`;
  U.mount('#tfx', [
    el('div', { class: 'panel lead' }, [
      el('p', { class: 'one', text: T.oneLine }),
      el('blockquote', {}, [
        el('span', { text: '“' + T.quote.text + '”' }),
        el('cite', {}, [document.createTextNode(T.quote.who + ' · '), srcLink(T.quote.src, '')]),
      ]),
      stageStrip(T.stages),
    ]),

    head('Why he is doing it'),
    el('div', { class: 'grid g3' }, T.why.map(card)),

    head('What he hopes it becomes'),
    el('div', { class: 'grid g3' }, T.goal.map(([n, t, src]) => el('div', { class: 'panel xp' }, [
      el('div', { class: 'bignum', text: n }),
      el('p', { text: t }),
      srcLink(src),
    ]))),

    head('The chips it is meant to make'),
    el('div', { class: 'grid g3' }, T.chips.map(card)),
    el('p', { class: 'explain' }, [document.createTextNode(T.process + ' '), srcLink(T.processSrc)]),

    head('How it competes with NVIDIA'),
    el('div', { class: 'panel xp' }, [
      el('p', { class: 'one', text: T.nvidia.lead }),
      el('ul', {}, T.nvidia.points.map((x) => el('li', { text: x }))),
      el('div', { class: 'srcs' }, [srcLink(T.nvidia.src), srcLink(T.nvidia.src2)]),
    ]),

    head('Where it stands today'),
    el('div', { class: 'panel xp' }, [
      el('ul', {}, T.status.map((x) => el('li', { text: x }))),
      el('div', { class: 'srcs' }, [srcLink(T.statusSrc), srcLink(T.statusSrc2)]),
    ]),

    head('What he has posted about chips lately'),
    el('div', { class: 'panel', id: 'tfx-posts' }, el('div', { class: 'loading', text: 'reading his timeline' })),
  ]);

  const [topics] = await Promise.all([S.topics(), loadCtx()]);
  const list = topics.ok ? (topics.data?.topics?.terafab || []).slice(0, 5) : [];
  U.mount('#tfx-posts', list.length ? list.map((p) => postNode(p, 400)) : el('div', { class: 'empty', text: 'Nothing found in his posts since August.' }));
}

/* ---------------- the two launch sites ---------------- */

async function loadSites() {
  const L = LOUISIANA;
  U.mount('#site-louisiana', [
    el('h3', { text: 'Starbase, Louisiana' }),
    el('p', { class: 'what', text: L.oneLine }),
    stageStrip(L.stages),
    el('div', { class: 'facts' }, L.facts.map(([k, v, sub]) => el('div', {}, [
      el('span', { class: 'k', text: k }), el('span', { class: 'v', text: v }), el('span', { class: 's', text: sub }),
    ]))),
    el('ul', {}, L.status.map((x) => el('li', { text: x }))),
    el('div', { class: 'srcs' }, [el('span', { class: 'stamp', text: `checked ${CHECKED}` }), ...L.sources.map((x) => srcLink(x, ''))]),
  ]);

  const [board, sb, tfr] = await Promise.all([S.launchBoard(), S.starbase(), S.tfr()]);
  const kv = [];
  if (board.ok) {
    const sp = (board.data.starshipPrev || [])[0];
    const sn = upcoming(board.data.starshipNext)[0];
    const done = (board.data.starshipPrev || []).length;
    if (sp) kv.push(['Last flight', `${(sp.name.match(/Flight \d+/) || [''])[0]} on ${dayStr(sp.net)}`]);
    if (sn) kv.push(['Next flight', `${(sn.name.match(/Flight \d+/) || [''])[0]}, ${whenText(sn).text}`]);
    if (done > 1) {
      const a = new Date(board.data.starshipPrev[0].net), b = new Date(board.data.starshipPrev[done - 1].net);
      kv.push(['Pace lately', `one flight every ${Math.round((a - b) / 864e5 / (done - 1))} days`]);
    }
  }
  if (sb.ok) kv.push(['Beach road today', sb.data.beach === 'closed' ? 'closed, which usually means a test or flight is near' : sb.data.beach === 'open' ? 'open, so nothing is imminent' : 'unknown']);
  if (tfr.ok) kv.push(['Airspace closures nearby', String((tfr.data.starbase || []).length)]);
  U.mount('#site-texas', [
    el('h3', { text: 'Starbase, Texas' }),
    el('p', { class: 'what', text: 'The working Starship site at Boca Chica, on the Gulf coast by the Mexican border. Every Starship flight so far has left from here.' }),
    el('div', { class: 'ent', style: 'border:0;padding:0;background:none' }, kv.map(([k, v]) => el('div', { class: 'kv' }, [el('span', { text: k }), el('span', { text: v })]))),
  ]);
}

/* ---------------- circadian ---------------- */

async function loadCircadian() {
  const series = await S.harvested('series');
  const host = U.qs('#circadian-host');
  if (!series.ok || !series.data?.stamps?.length) {
    return U.mount(host, [
      el('div', { class: 'err' }, [
        el('div', { text: 'CIRCADIAN CHART OFFLINE' }),
        el('div', {
          style: 'color:var(--dim);margin-top:6px;line-height:1.7;max-width:70ch',
          text:
            'This chart is built from post timestamps only, never post content. It needs the ' +
            'harvester to have run at least once. Times are decoded from Snowflake IDs, which ' +
            'encode their own creation instant, so this panel survives even when post text does not.',
        }),
      ]),
    ]);
  }
  /* Epoch seconds for the last 120 days, derived by the harvester. Sending the
     whole archive here would be 5.5 MB to draw a 90-day chart. */
  const stamps = series.data.stamps.map((s2) => new Date(s2 * 1000));
  const windows = silenceWindows(stamps, series.data.tzOffsetHours ?? -5);
  if (windows.length < 3) {
    return U.mount(host, [
      el('div', { class: 'err' }, [
        el('div', { text: `CIRCADIAN CHART BUILDING · ${windows.length} day(s) of history` }),
        el('div', {
          style: 'color:var(--dim);margin-top:6px;line-height:1.7;max-width:74ch',
          text:
            'Built from post timestamps only, never content. The archive backfills from ' +
            'elonmuskarchive.org, so this fills in on the next harvest.',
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
  const board = await S.launchBoard();
  const cds = [];

  if (board.ok) {
    for (const l of upcoming(board.data.spacex).slice(0, 4)) {
      const w = whenText(l);
      const [veh, mission] = splitName(l.name);
      cds.push(
        el('div', { class: 'cd' }, [
          el('span', { class: 'lb', text: veh }),
          el('span', { class: 'tm' + (w.clock ? ' tick' : ''), text: w.clock ? U.tminus(new Date(l.net)) : w.text, 'data-t0': w.clock ? l.net : null }),
          el('span', { class: 'ds', text: mission + (l.location ? ' \u00b7 ' + l.location : '') }),
          el('span', { class: 'ds', text: w.clock ? w.text + ' \u00b7 ' + plainStatus(l) : plainStatus(l) }),
        ])
      );
    }
    U.qs('#launch-tier').textContent = board.tier || '';
  } else {
    U.qs('#launch-tier').textContent = 'launch sources offline';
  }

  const mars = nextMarsWindow();
  cds.push(
    el('div', { class: 'cd' }, [
      el('span', { class: 'lb', text: 'Next Mars launch window' }),
      el('span', { class: 'tm tick', text: U.tminus(mars), 'data-t0': mars.toISOString() }),
      el('span', { class: 'ds', text: 'Earth and Mars line up for a cheap trip about every 26 months. Computed from orbits.' }),
    ])
  );

  U.mount('#catalysts', cds);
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

const TICKER_WHY = {
  TSLA: 'His car, battery and robot company',
  SPCX: 'Rockets, Starlink and xAI',
  INTC: 'Terafab\u2019s manufacturing partner',
  TSM: 'Makes most of the world\u2019s advanced chips',
  NVDA: 'Sells the AI chips his companies buy',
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
    const hist = (v.history || []).map((h) => h.c);
    if (hist.length > 20) {
      node.appendChild(U.sparkline(hist, 150, 34));
      const first = v.history[0];
      const chg = ((v.price - first.c) / first.c) * 100;
      node.appendChild(
        el('span', {
          class: 's',
          text:
            `${chg >= 0 ? 'up' : 'down'} ${Math.abs(chg).toFixed(0)}% since ` +
            new Date(first.d + 'T00:00:00Z').toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        })
      );
    } else if (v.spark?.length > 3) node.appendChild(U.sparkline(v.spark, 150, 30));
    if (TICKER_WHY[sym]) node.appendChild(el('span', { class: 's why', text: TICKER_WHY[sym] }));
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

loadNow();
loadWords();
loadProjects();
loadTerafabExplained();
loadSites();
loadState();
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

/* Live refresh. The harvested files are small and same-origin, so re-reading
   them every minute costs nothing; the launch API is cached separately and is
   not asked again inside its own window. Paused while the tab is hidden. */
setInterval(() => {
  if (document.hidden) return;
  loadNow();
  loadWords();
  loadProjects();
  loadMarkets();
  loadStarbase();
}, 60 * 1000);
