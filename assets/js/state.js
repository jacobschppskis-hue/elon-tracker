/* state.js — the state engine.

   Design rules, from the plan:
   1. Never characterise him. Report measured quantities against his own history.
   2. Rank empirically, not by z-score. Posting and news behaviour is bursty and
      heavy-tailed, so a z-score calls ordinary big days extraordinary. A
      percentile against his actual history says what we mean and needs no
      statistics background to read.
   3. An axis with no feed reads OFFLINE. It never silently contributes zero. */

/** Percentile rank of `v` within `arr`, 0..100. */
export function percentile(arr, v) {
  const xs = arr.filter((x) => Number.isFinite(x));
  if (xs.length < 8) return null;
  let below = 0;
  for (const x of xs) if (x < v) below++;
  return Math.round((below / xs.length) * 100);
}

/** Exponentially weighted moving average, for the trend arrow. */
export function ewma(values, alpha = 0.25) {
  let acc = null;
  for (const v of values) acc = acc === null ? v : alpha * v + (1 - alpha) * acc;
  return acc;
}

/** Plain-language label for a percentile. Nothing here needs a stats background. */
export function readPct(p, { invertLow = false } = {}) {
  if (p == null) return { text: 'No baseline', tone: 'off' };
  if (p >= 99) return { text: 'Top 1%', tone: 'high' };
  if (p >= 95) return { text: 'Top ' + (100 - p) + '%', tone: 'high' };
  if (p >= 85) return { text: 'Top ' + (100 - p) + '%', tone: 'high' };
  if (p >= 60) return { text: 'Top ' + (100 - p) + '%', tone: 'mid' };
  if (p > 40) return { text: 'Typical', tone: 'mid' };
  if (p > 15) return { text: 'Low ' + p + '%', tone: invertLow ? 'high' : 'mid' };
  return { text: 'Low ' + p + '%', tone: invertLow ? 'high' : 'low' };
}

/**
 * Build one axis from a daily series.
 * series: [{date, value}] oldest first. Returns an axis descriptor.
 */
export function axisFromSeries(key, label, series, opts = {}) {
  const { unit = '', window = 7, invertLow = false, describe = () => '' } = opts;
  if (!series || series.length < 8) {
    return { key, label, live: false, note: 'Awaiting feed' };
  }
  const values = series.map((p) => p.value);
  const recent = values.slice(-window);
  const current = ewma(recent);
  const pct = percentile(values, current);
  const prev = ewma(values.slice(-window * 2, -window));
  const dir = prev == null ? 0 : Math.sign(current - prev);
  return {
    key,
    label,
    live: true,
    pct,
    current,
    dir,
    unit,
    n: values.length,
    read: readPct(pct, { invertLow }),
    detail: describe(current, pct, values),
  };
}

/** An axis we cannot compute yet because its feed needs the harvester. */
export function offlineAxis(key, label, why) {
  return { key, label, live: false, note: why };
}

/**
 * Composite regime from whatever axes are live.
 * Deliberately conservative: it names the axes that are unusual and says
 * nothing more. It never uses a clinical word.
 */
export function regime(axes) {
  const live = axes.filter((a) => a.live && a.pct != null);
  if (!live.length) {
    return {
      label: 'NO SIGNAL',
      confidence: 'none',
      rationale: 'No axis has enough history to rank yet.',
    };
  }

  const high = live.filter((a) => a.pct >= 85);
  const low = live.filter((a) => a.pct <= 15);
  const coverage = live.length / axes.length;
  const confidence = coverage >= 0.8 ? 'high' : coverage >= 0.5 ? 'partial' : 'low';

  let label = 'NOMINAL';
  const names = (xs) => xs.map((a) => a.label.toLowerCase()).join(' and ');

  if (high.length >= 3) label = 'SUSTAINED BURN';
  else if (high.some((a) => a.key === 'nocturnal')) label = 'NOCTURNAL';
  else if (high.some((a) => a.key === 'combat')) label = 'COMBAT';
  else if (high.length >= 1) label = 'ELEVATED';
  else if (low.length >= Math.max(2, Math.ceil(live.length / 2))) label = 'QUIET';

  const parts = [];
  if (high.length) parts.push(`${names(high)} unusually high for him`);
  if (low.length) parts.push(`${names(low)} unusually low`);
  const rationale = parts.length
    ? parts.join('; ') + '.'
    : 'Every measured axis sits inside his normal range.';

  return {
    label,
    confidence,
    rationale,
    liveCount: live.length,
    totalCount: axes.length,
  };
}

/**
 * Infer nightly silence windows from post timestamps.
 * The longest gap in each local day is a serviceable proxy for a sleep window.
 * Pure observable behaviour: no claim is made about what he was doing.
 */
export function silenceWindows(timestamps, tzOffsetHours = -5) {
  if (!timestamps || timestamps.length < 2) return [];
  const ts = [...timestamps].sort((a, b) => a - b);
  const byDay = new Map();
  for (const t of ts) {
    const local = new Date(t.getTime() + tzOffsetHours * 3600e3);
    const key = local.toISOString().slice(0, 10);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(local);
  }
  const out = [];
  for (const [day, list] of byDay) {
    list.sort((a, b) => a - b);
    let best = null;
    for (let i = 1; i < list.length; i++) {
      const gap = list[i] - list[i - 1];
      if (!best || gap > best.gap) {
        best = { gap, from: list[i - 1], to: list[i] };
      }
    }
    if (best && best.gap > 2 * 3600e3) {
      out.push({
        day,
        hours: best.gap / 3600e3,
        startHour: best.from.getUTCHours() + best.from.getUTCMinutes() / 60,
        endHour: best.to.getUTCHours() + best.to.getUTCMinutes() / 60,
        posts: list.length,
      });
    } else if (best) {
      out.push({ day, hours: best.gap / 3600e3, startHour: null, endHour: null, posts: list.length });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}
