/* ui.js — rendering helpers. No framework, no build step. */

export const qs = (sel, root = document) => root.querySelector(sel);

export function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c == null || c === false) continue;
    n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return n;
}

export function mount(slot, node) {
  const host = typeof slot === 'string' ? qs(slot) : slot;
  if (!host) return;
  host.replaceChildren(...[].concat(node));
}

export function loading(slot, what = 'acquiring') {
  mount(slot, el('div', { class: 'loading', text: what }));
}

export function failed(slot, why, source) {
  mount(
    slot,
    el('div', { class: 'err' }, [
      el('div', { text: `SOURCE OFFLINE${source ? ' · ' + source : ''}` }),
      el('div', { text: String(why || 'unreachable'), style: 'color:var(--dim);margin-top:4px' }),
    ])
  );
}

/* ---------------- formatting ---------------- */

export const nf = (n, d = 0) =>
  n == null || !Number.isFinite(n)
    ? '—'
    : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

export function compact(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(Math.round(n));
}

export function ago(d) {
  if (!d) return '—';
  const t = d instanceof Date ? d.getTime() : new Date(d).getTime();
  if (!Number.isFinite(t)) return '—';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return Math.round(s) + 's ago';
  if (s < 5400) return Math.round(s / 60) + 'm ago';
  if (s < 172800) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}

export function isoDay(d) {
  if (!d) return '—';
  const x = d instanceof Date ? d : new Date(d);
  return Number.isFinite(x.getTime()) ? x.toISOString().slice(0, 10) : '—';
}

/** T-minus / T-plus, always signed, always monospaced. */
export function tminus(target) {
  if (!target) return '—';
  const ms = target.getTime() - Date.now();
  const sign = ms >= 0 ? 'T-' : 'T+';
  let s = Math.abs(ms) / 1000;
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s = Math.floor(s - m * 60);
  const p = (n) => String(n).padStart(2, '0');
  return d > 0 ? `${sign}${d}d ${p(h)}:${p(m)}` : `${sign}${p(h)}:${p(m)}:${p(s)}`;
}

/* ---------------- components ---------------- */

export function tile(k, v, s, cls = '') {
  return el('div', { class: 'tile' }, [
    el('span', { class: 'k', text: k }),
    el('span', { class: 'v ' + cls, text: v }),
    s ? el('span', { class: 's', text: s }) : null,
  ]);
}

export function gauge(axis) {
  const bar = el('div', { class: 'bar' + (axis.live && !axis.building ? '' : ' off') });
  if (axis.building) {
    /* No ranking yet, so show progress toward a usable baseline rather than a
       value that would imply one. */
    const pctDone = Math.min(100, Math.round((axis.n / axis.needed) * 100));
    bar.appendChild(el('div', { class: 'fill low', style: `height:${pctDone}%` }));
  }
  if (axis.live && axis.pct != null) {
    bar.appendChild(el('div', { class: 'base', style: 'bottom:50%' }));
    const quiet = axis.pct < 40 ? ' low' : '';
    const fill = el('div', { class: 'fill' + quiet, style: 'height:0%' });
    bar.appendChild(fill);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        fill.style.height = Math.max(2, Math.min(100, axis.pct)) + '%';
      })
    );
  }

  const arrow = axis.dir > 0 ? '▲' : axis.dir < 0 ? '▼' : '';
  const value = axis.live
    ? el('span', { class: 'gv' + (axis.plain ? ' plain' : ''), text: (axis.plain || axis.read.text) + (arrow ? ' ' + arrow : '') })
    : el('span', { class: 'gv off', text: 'NO DATA' });

  const sub = axis.building
    ? `baseline ${axis.n}/${axis.needed} days`
    : axis.live
    ? `higher than ${axis.pct}% of his last ${axis.n} days`
    : axis.note || 'no feed';

  const node = el('div', { class: 'g' }, [
    el('span', { class: 'gn', text: axis.label }),
    axis.q ? el('span', { class: 'gq', text: axis.q }) : null,
    bar,
    value,
    el('span', { class: 'gs', text: sub }),
    axis.live && axis.detail ? el('span', { class: 'gd', text: axis.detail }) : null,
  ]);
  if (axis.detail) node.title = axis.detail;
  else if (!axis.live) node.title = axis.note || '';
  return node;
}

export function rowList(items, empty = 'nothing to show') {
  if (!items || !items.length) return el('div', { class: 'empty', text: empty });
  return el(
    'div',
    { class: 'rows' },
    items.map((it) =>
      el('div', { class: 'row' }, [
        el('span', { class: 'd', text: it.left || '' }),
        el(
          'span',
          { class: 't' },
          [
            it.href
              ? el('a', { href: it.href, target: '_blank', rel: 'noopener noreferrer', text: it.title })
              : document.createTextNode(it.title || ''),
            it.sub ? el('small', { text: it.sub }) : null,
          ].filter(Boolean)
        ),
        it.tag ? el('span', { class: 'tag ' + (it.tagClass || 't-neu'), text: it.tag }) : el('span'),
      ])
    )
  );
}

/** A sparkline drawn on canvas, with the endpoint emphasised. */
export function sparkline(values, w = 260, h = 42, color = null) {
  const c = el('canvas', { width: w * 2, height: h * 2, style: `width:${w}px;height:${h}px;display:block` });
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);
  const xs = values.filter(Number.isFinite);
  if (xs.length < 2) return c;
  const min = Math.min(...xs), max = Math.max(...xs);
  const span = max - min || 1;
  const px = (i) => (i / (xs.length - 1)) * (w - 2) + 1;
  const py = (v) => h - 3 - ((v - min) / span) * (h - 8);
  const stroke = color || getComputedStyle(document.documentElement).getPropertyValue('--amber').trim();

  ctx.beginPath();
  ctx.moveTo(px(0), py(xs[0]));
  for (let i = 1; i < xs.length; i++) ctx.lineTo(px(i), py(xs[i]));
  ctx.lineTo(px(xs.length - 1), h);
  ctx.lineTo(px(0), h);
  ctx.closePath();
  ctx.fillStyle = stroke + '22';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(px(0), py(xs[0]));
  for (let i = 1; i < xs.length; i++) ctx.lineTo(px(i), py(xs[i]));
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(px(xs.length - 1), py(xs[xs.length - 1]), 2.2, 0, Math.PI * 2);
  ctx.fillStyle = stroke;
  ctx.fill();
  return c;
}
