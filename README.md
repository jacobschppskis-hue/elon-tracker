# Elon Tracker

A measured, sourced instrument for tracking Elon Musk and every company and program he runs.
Public data only, linked at point of use.

Runs for **$0**. No API keys, no server, no build step.

```bash
python3 -m http.server 8080     # then open http://localhost:8080
```

## What it does

The front page answers one question: what is he doing right now.

| Band | Source |
|---|---|
| Right now: next launch, his latest post, Starship, prices, what is coming up | Launch Library 2, harvester |
| What he is working on: eight projects, each with the latest from his own feed | `assets/js/briefs.js`, harvester topic index |
| In his own words: his posts by subject | harvester |
| Terafab, explained: why, the chips, NVIDIA, where it stands | `assets/js/briefs.js`, sourced and dated |
| Terafab paper trail | Texas Comptroller, Greenhouse |
| Launch schedule, Starbase Texas and Starbase Louisiana | Launch Library 2, harvester, briefs |
| His week against his own normal, five gauges | GDELT, Wikimedia, harvester |
| When he goes quiet, 90 days | harvester |
| What the market thinks, with six months of closes | harvester, delayed |
| Every company, one card each | composite |
| Promises against delivery: 28 dated commitments | committed dataset |
| Money, filings and lawsuits | SEC, CourtListener, Wikimedia, Coinbase |
| Data health | generated from the page load itself |

Written explanations live in `assets/js/briefs.js`, each with a source link and the date it was
checked. Numbers are fetched; that file is the only place prose facts are kept, so it is the one
file to edit when a project's status changes.

```bash
ONLY=posts:elonmusk node harvest/run.mjs    # refresh one task
SWEEP_MONTHS=5 node harvest/run.mjs         # force a deeper post sweep
```

## How it runs for nothing

Two planes, deliberately independent.

**The browser plane.** Government and science endpoints are unusually generous with CORS, so SEC
EDGAR, CourtListener, NHTSA, the Texas Comptroller, Greenhouse, GDELT, Wikimedia, Launch Library 2,
NWS and Coinbase are all fetched directly from the visitor with no backend at all. This half keeps
working even if everything else is dead.

**The harvester plane.** Stock quotes, his posts, the Starlink catalogue and the Starbase closure
page either send no CORS headers, block browsers outright, or are too large to pull into a page.
A GitHub Action fetches those server-side every 15 minutes and commits small derived JSON.

Because fetching is shared rather than per-visitor, rate limits cannot scale with traffic. That is
usually what kills projects like this.

## Setup

1. Push to a **public** GitHub repo. Actions minutes are free on public repos.
2. Settings → Pages → Source: **GitHub Actions**. Not "deploy from a branch".
   This matters. The site reads `data/*.json` relative to the page, so serving from `main` would
   serve whatever data was committed to `main` and never show a single harvest.
3. Settings → Secrets and variables → Actions → Variables → add `HARVEST_CONTACT` with your email.
   Not a credential. SEC policy requires a contact address in the User-Agent and blocks generic ones.
4. Actions → harvest → Run workflow.

The workflow harvests, persists the archive to a `data` branch (single force-pushed commit, so
history stays at depth 1), then deploys the site with the fresh data baked into the Pages artifact.
No data is ever committed to `main`.

The site works immediately without step 4. Panels that need the harvester say so.

```bash
node harvest/run.mjs      # run the harvester locally
node build.mjs            # single-file copy at dist/index.html
```

## Rules this codebase follows

**Cite or omit.** Every figure links to the filing, docket or dataset it came from. No estimated
progress bars. Where sources disagree, both are shown with their dates. The Terafab capital figure
has been reported as $20B, $25B, $55B, $16.8B and $119.4B; all five are displayed.

**Degrade honestly.** Every tile carries its own age and provenance tier. A dead source renders as
OFFLINE, never as a blank or a stale number presented as current. The data health table is generated
from the requests that actually happened on that page load, so it cannot drift out of date.

**Measure, do not diagnose.** No clinical vocabulary anywhere in the interface. Axes are ranked
against his own history, because "a lot" only means something relative to him. See
[method.html](method.html).

**Handle censored data properly.** The ledger's typical-slip figure uses Kaplan-Meier, not an
average over delivered promises. The worst slips are still outstanding, so averaging only what
shipped is survivorship bias: it gives 1.73× where the censoring-aware estimate gives 2.50×.
Forecasts for open commitments condition on how far they have already slipped.

**Zero spend, structurally.** Every source is key-free. If a keyed source is ever added it must have
a free tier with no payment method on file, a documented quota, a hard request budget, and a keyless
fallback beneath it. See `SOURCES.md` section 0. No ADS-B or aircraft position data, by decision.

## Things that cost a day each

Full list in `SOURCES.md` section 5. The three worst:

- **X's syndication endpoint lies about @elonmusk.** HTTP 200, 100 tweets, most of them years old.
  Fresh for the company accounts. Every entry is validated against wall clock before it is stored.
- **The Nitter network closed.** All ten instances on the official tracker are dead or behind an
  Anubis proof-of-work wall. His timeline now comes from elonmuskarchive.org, which is keyless,
  CORS-open, and carries 86,000 posts back to 2010.
- **GDELT's rate-limit response carries no CORS headers**, so a 429 surfaces in the browser as a
  CORS error. Calls are queued 6.5 seconds apart with one retry.
- **CelesTrak sends `Access-Control-Allow-Origin: *` and still 403s browsers.** It has to go through
  the harvester.

## Layout

```
index.html          front page
method.html         how every number is computed
assets/css/         design system
assets/js/          net, sources, state, ui, main
harvest/            the server-side half
.github/workflows/  the 15-minute cron
data/               harvester output
PLAN.md SOURCES.md  the plan and the verified endpoint reference
```

---

Not affiliated with, endorsed by, or connected to Tesla, SpaceX, xAI, X, Neuralink, The Boring
Company or Elon Musk.
