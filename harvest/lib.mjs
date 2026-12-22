/* lib.mjs — shared helpers for the harvester.
   Runs on Node 20+ with no dependencies. Nothing here needs an API key. */

import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/* SEC requires a descriptive User-Agent containing contact details on every
   request and blocks generic ones. Set HARVEST_CONTACT in the workflow. */
export const CONTACT = process.env.HARVEST_CONTACT || 'elon-tracker (contact not set)';
export const UA = `ElonTracker/1.0 (${CONTACT})`;
export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';


/* A task's time limit, set by run.mjs. Past it, get() gives up at once instead of
   retrying, so one dead source cannot use up the whole run. */
let deadline = Infinity;
export const setDeadline = (ms) => { deadline = ms == null ? Infinity : Date.now() + ms; };

/* Waits, but never past the current task's time limit. */
export const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.min(ms, deadline - Date.now()))));

/**
 * Fetch with retries and backoff. Returns null rather than throwing, because a
 * single dead source must never fail the whole job.
 */
export async function get(
  url,
  { ua = UA, tries = 3, timeoutMs = 30000, json = true, headers = {}, retryOn403 = false } = {}
) {
  for (let i = 0; i < tries; i++) {
    const left = deadline - Date.now();
    if (left <= 0) {
      console.warn(`  out of time for this task, skipping ${new URL(url).host}`);
      return null;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.min(timeoutMs, left));
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        headers: { 'User-Agent': ua, 'Accept-Encoding': 'gzip, deflate', ...headers },
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
      /* CelesTrak returns a transient 403 under load rather than a 429, so for
         that host a 403 is worth one more try before giving up. Diagnosed with
         harvest/doctor.mjs, which got a clean 200 from the same request shape
         minutes after the harvester saw 403. */
      if (res.status === 403 && retryOn403) throw new Error('HTTP 403 (retryable)');
      if (!res.ok) {
        console.warn(`  ${url} -> HTTP ${res.status}`);
        return null;
      }
      return json ? await res.json() : await res.text();
    } catch (e) {
      clearTimeout(timer);
      const wait = 2000 * Math.pow(2, i);
      console.warn(`  attempt ${i + 1}/${tries} failed (${e.message}); waiting ${wait}ms`);
      if (i < tries - 1 && Date.now() + wait < deadline) await sleep(wait);
    }
  }
  return null;
}

export async function writeJSON(path, obj) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(obj, null, 1));
  console.log(`  wrote ${path}`);
}

export async function readJSON(path, fallback = null) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Snowflake IDs encode their own creation time. This is why the behavioural
    charts survive even when post hydration breaks. */
export function snowflakeToDate(id) {
  const TWITTER_EPOCH = 1288834974657n;
  try {
    const ms = (BigInt(id) >> 22n) + TWITTER_EPOCH;
    const d = new Date(Number(ms));
    return Number.isFinite(d.getTime()) ? d : null;
  } catch {
    return null;
  }
}

/** Guard against the syndication endpoint's stale-data trap. */
export function looksFresh(date, maxAgeDays = 30) {
  if (!date) return false;
  return Date.now() - date.getTime() < maxAgeDays * 864e5;
}

export const nowISO = () => new Date().toISOString();
