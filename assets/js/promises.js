/* promises.js — the ledger and the calibrated forecast.
 *
 * The question this answers: when he says a thing will happen on a date, what
 * does history say actually happens?
 *
 * The naive version of this is to average the slip on everything he has
 * delivered. That is wrong, and wrong in a direction that flatters him. The
 * commitments that slip worst are the ones still outstanding, so they are
 * missing from any average over delivered items. Restricting to completed
 * promises is survivorship bias, and it can understate the true slip by a wide
 * margin.
 *
 * The correct treatment is survival analysis. A pending promise is not missing
 * data, it is right-censored: we know its slip is AT LEAST what has elapsed so
 * far. Kaplan-Meier uses exactly that information without inventing a
 * completion date, and the estimator stays unbiased under censoring.
 *
 * Everything is measured on a slip ratio rather than in months, so a two-year
 * promise and a ten-year promise are comparable:
 *
 *     r = (actual elapsed) / (originally promised elapsed), from the date said
 *
 * r = 1 means on time. r = 2 means it took twice as long as promised.
 */

const DAY = 86400e3;

/** Slip ratio for one promise. Censored when it has not happened yet. */
export function slip(p, now = new Date()) {
  const made = new Date(p.made);
  const promised = new Date(p.promised);
  const horizonMs = promised - made;
  if (!(horizonMs > 0)) return null;

  if (p.status === 'delivered' && p.delivered) {
    return {
      id: p.id,
      r: (new Date(p.delivered) - made) / horizonMs,
      censored: false,
      horizonDays: horizonMs / DAY,
      p,
    };
  }
  // Pending or abandoned: still not delivered, so r is at least this.
  return {
    id: p.id,
    r: Math.max((now - made) / horizonMs, 0),
    censored: true,
    horizonDays: horizonMs / DAY,
    p,
  };
}

/**
 * Kaplan-Meier estimator with Greenwood variance.
 * obs: [{r, censored}]. Returns steps of {r, s, lo, hi, atRisk, events}.
 */
export function kaplanMeier(obs) {
  const xs = obs.filter((o) => Number.isFinite(o.r)).sort((a, b) => a.r - b.r);
  if (!xs.length) return [];

  const steps = [{ r: 0, s: 1, lo: 1, hi: 1, atRisk: xs.length, events: 0 }];
  let s = 1;
  let greenwood = 0;
  let i = 0;

  while (i < xs.length) {
    const r = xs[i].r;
    let events = 0;
    let tied = 0;
    while (i + tied < xs.length && xs[i + tied].r === r) {
      if (!xs[i + tied].censored) events++;
      tied++;
    }
    const atRisk = xs.length - i;
    if (events > 0) {
      s *= 1 - events / atRisk;
      greenwood += events / (atRisk * (atRisk - events) || 1);
      // Log-log confidence interval: stays inside [0,1], unlike the plain one.
      let lo = s;
      let hi = s;
      if (s > 0 && s < 1) {
        const se = Math.sqrt(greenwood) / Math.abs(Math.log(s));
        const z = 1.96;
        lo = Math.pow(s, Math.exp(z * se));
        hi = Math.pow(s, Math.exp(-z * se));
      }
      steps.push({ r, s, lo, hi, atRisk, events });
    }
    i += tied;
  }
  return steps;
}

/** Smallest r where survival drops to or below q. Null if never reached. */
export function quantile(steps, q) {
  for (const st of steps) if (st.s <= q) return st.r;
  return null;
}

/**
 * Forecast for a promise that is still outstanding.
 * Conditions on what we already know: it has survived to r0 without landing,
 * so the relevant distribution is S(r)/S(r0), not S(r).
 */
export function forecast(steps, r0, made, promised) {
  const sAt = (r) => {
    let cur = 1;
    for (const st of steps) {
      if (st.r > r) break;
      cur = st.s;
    }
    return cur;
  };
  const s0 = sAt(r0);
  if (!(s0 > 0)) {
    return { possible: false, reason: 'already past every observed slip in the record' };
  }

  const condQ = (q) => {
    for (const st of steps) {
      if (st.r < r0) continue;
      if (st.s / s0 <= q) return st.r;
    }
    return null;
  };

  const horizonMs = new Date(promised) - new Date(made);
  const toDate = (r) => (r == null ? null : new Date(new Date(made).getTime() + r * horizonMs));

  const med = condQ(0.5);
  return {
    possible: true,
    r0,
    survivedShare: s0,
    medianR: med,
    p25R: condQ(0.75),
    p75R: condQ(0.25),
    medianDate: toDate(med),
    p25Date: toDate(condQ(0.75)),
    p75Date: toDate(condQ(0.25)),
    beyondRecord: med == null,
  };
}

/** Everything the panel needs, computed once. */
export function analyse(dataset, now = new Date()) {
  const all = (dataset.promises || []).map((p) => slip(p, now)).filter(Boolean);

  const delivered = all.filter((o) => o.p.status === 'delivered');
  const pending = all.filter((o) => o.p.status === 'pending');
  const abandoned = all.filter((o) => o.p.status === 'abandoned');

  /* Abandoned commitments are censored here rather than dropped, because
     dropping them would flatter the record. Strictly they are a competing risk:
     they will never be delivered, so treating them as merely late is the
     optimistic reading. The abandonment rate is reported separately so the
     reader can apply their own discount. */
  const steps = kaplanMeier(all);

  const medianR = quantile(steps, 0.5);
  const p25R = quantile(steps, 0.75);
  const p75R = quantile(steps, 0.25);

  // Delivered-only median, kept solely to show how much the naive method flatters.
  const deliveredRs = delivered.map((o) => o.r).sort((a, b) => a - b);
  const naiveMedian = deliveredRs.length
    ? deliveredRs[Math.floor(deliveredRs.length / 2)]
    : null;

  const onTime = delivered.filter((o) => o.r <= 1).length;

  const byEntity = {};
  for (const o of all) {
    const k = o.p.entity;
    (byEntity[k] ||= []).push(o);
  }
  const entityStats = Object.entries(byEntity)
    .map(([entity, list]) => {
      const st = kaplanMeier(list);
      return {
        entity,
        n: list.length,
        delivered: list.filter((o) => !o.censored).length,
        medianR: quantile(st, 0.5),
      };
    })
    .filter((e) => e.n >= 3)
    .sort((a, b) => (a.medianR ?? 99) - (b.medianR ?? 99));

  /* Does he slip more on longer promises? Rank correlation between the length
     of the original promise and its slip, over delivered items only, since a
     censored r is a lower bound and would distort the ranking. */
  const horizonEffect = spearman(
    delivered.map((o) => o.horizonDays),
    delivered.map((o) => o.r)
  );

  const forecasts = pending
    .map((o) => ({
      ...o,
      f: forecast(steps, o.r, o.p.made, o.p.promised),
    }))
    .sort((a, b) => {
      const ad = a.f.medianDate ? +a.f.medianDate : Infinity;
      const bd = b.f.medianDate ? +b.f.medianDate : Infinity;
      return ad - bd;
    });

  return {
    steps,
    all,
    delivered,
    pending,
    abandoned,
    medianR,
    p25R,
    p75R,
    naiveMedian,
    onTime,
    entityStats,
    horizonEffect,
    forecasts,
    counts: {
      total: all.length,
      delivered: delivered.length,
      pending: pending.length,
      abandoned: abandoned.length,
    },
    abandonRate: all.length ? abandoned.length / all.length : 0,
  };
}

function spearman(xs, ys) {
  if (xs.length < 5) return null;
  const rank = (arr) => {
    const idx = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(arr.length);
    idx.forEach(([, i], k) => (r[i] = k + 1));
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  const d2 = rx.reduce((a, v, i) => a + (v - ry[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}
