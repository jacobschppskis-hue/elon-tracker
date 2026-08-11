# ELON TRACKER

## Program Plan

Codename **YELLOW ROOM**. A zero-cost, statically published, live-data instrument covering Elon Musk
himself and every company and program he runs.

Status: PLANNING. Nothing built.
Rev B, 2026-08-11.

Companion files:
- `SOURCES.md`, the verified endpoint reference you actually code against
- `plan.html`, the same plan rendered in the proposed visual system

---

## 1. What this is

Not a news aggregator and not a fan page. An instrument.

The premise: Musk generates an enormous continuous public data exhaust (SEC filings, county permits,
court dockets, FAA notices, job boards, satellite passes, orbital elements, posts, prices) and almost
nobody assembles it in one place. Assembling it is the product.

Three principles, which drive every design decision below:

1. **Cite or omit.** Every figure links to the filing, docket or dataset it came from. No estimated
   progress bars. Where a number is contested, show both numbers and who said each.
2. **Degrade honestly.** Every tile carries its own age and provenance tier. When a source dies the
   tile says so. A tracker that admits uncertainty reads as engineering; one that pretends reads as
   broken.
3. **Measure, do not diagnose.** Behavioural readouts report observable quantities against his own
   baseline. The reader draws the conclusion.

---

## 2. The subject, as of August 2026

The org chart moved this year and most trackers have not caught up.

SpaceX absorbed xAI in an all-stock deal around 2026-02-02 at a combined valuation near $1.25T,
folding xAI, Grok and X into SpaceX on one cap table. Tesla was not part of it. SpaceX then listed on
Nasdaq as **SPCX** on 2026-06-12, raising about $75B.

There are now two public Musk tickers. SPCX as of 2026-08-10 sat at $133.11, roughly 41% below its
2026-06-16 high of $225.64, having bounced off an all-time low of $104.83 on 2026-08-03. That is a
live drawdown the regime detector would be calling on day one.

Twelve entities to track:

| Entity | Status | Headline metrics |
|---|---|---|
| Tesla | Public, TSLA, CIK 1318605 | Deliveries, energy storage, capex, margin, recalls, FSD complaints |
| SpaceX | Public, SPCX, CIK 1181412 | Launch cadence, revenue, federal backlog, Starship flight number |
| Starship | Program | Next window, vehicle roster, static fires, closures, schedule slip |
| Starlink | Program | On-orbit count, launched vs deorbited, spectrum proceedings |
| xAI / Grok / Colossus | Inside SpaceX | Model releases, GPU count, Memphis turbine permits, litigation |
| X | Inside SpaceX | Product changes, outages, advertiser and legal exposure |
| Terafab | JV: Tesla + SpaceX + Intel | See section 5 |
| Optimus | Tesla program | Production claims vs sightings, hiring, promise slip |
| Tesla Energy | Tesla segment | Megapack GWh deployed |
| Neuralink | Private | Trial registrations, implant claims, FDA status |
| The Boring Company | Private | Tunnel miles permitted vs built |
| Musk personally | CIK 1494730 | Share sales, net worth, litigation, statements, posting behaviour |

---

## 3. The constraint, solved

Requirement: live data, independently publishable, no spending on APIs. The naive reading, a static
page fetching live APIs from the visitor's browser, only half works. I tested rather than assumed.

A useful amount of the stack **is** browser callable. Government and science endpoints are unusually
generous with CORS: SEC `data.sec.gov`, CourtListener, NHTSA, Texas Comptroller JETI, Greenhouse,
CelesTrak, Earth Search, GDELT, Wikimedia, USAspending, EPA ECHO, NWS, FINRA, and the crypto
exchanges all send usable CORS headers.

What is not browser callable is, awkwardly, everything to do with stock prices and his posts.

So the design is a hybrid, and the hybrid is what makes it survivable. If the cron job dies entirely,
most of the site keeps working.

```
  PLANE 1 · HARVEST         PLANE 2 · STORE           PLANE 3 · SERVE
  GitHub Actions cron        `data` orphan branch      GitHub / Cloudflare Pages
  server side, no CORS       amended commit,           reads its own JSON
  free-tier keys stay        force pushed, depth 1     + direct browser calls to
  as repo secrets       ──►  + append-only history ──► the CORS-open sources
```

Why it survives:

- **Immune to traffic.** One fetch serves every visitor, so rate limits cannot scale with popularity.
  That is the usual killer of projects like this.
- **Two independent paths.** Cron dies, the CORS-open half still updates live.
- **Portable.** One public repo, forkable, movable to any static host.
- **The archive becomes the moat.** In a year you own a time series nobody else has, including copies
  of documents that governments quietly reorganise away.

### Refresh tiers

| Tier | Interval | Content |
|---|---|---|
| FAST | 10 min | quotes, posts, headlines, launch state |
| MEDIUM | 1 hr | markets, sentiment, weather, tone |
| SLOW | 6 hr | filings, permits, dockets, jobs |
| GLACIAL | daily | satellite, rollups, index recompute |

### Cron reality

Actions cron has a 5 minute floor, frequently runs 5 to 20 minutes late, and is sometimes skipped
under load. Scheduled workflows on public repos are **auto-disabled after 60 days without repository
activity**, which is exactly how an unattended tracker dies quietly.

Mitigation: a monthly keepalive commit, plus Cloudflare Workers cron triggers (1 minute floor,
100k requests/day free) as a second independent scheduler.

---

## 4. The state engine

You asked for a read on what mood he is in and on which companies are surging or dropping.

### Framing decision

**Do not ship a needle pointing at MANIC or DEPRESSED.** Publishing inferred clinical states about a
real and famously litigious person as apparent statements of fact is the highest-risk element on the
page. It is also the weaker product, because "manic" is a guess.

Ship instead a multi-axis behavioural telemetry readout where every axis is a measured quantity with
a published formula and a visible input trail. A reader can still conclude he is in a manic phase.
The instrument never says it for them.

### Five axes, ranked against his own trailing 12 months

| Axis | Measures |
|---|---|
| VELOCITY | posts/hr, burstiness (Goh–Barabási), inter-post interval entropy |
| NOCTURNALITY | share of posts 00:00–05:00 local, mean posting hour drift, longest daily silence |
| VALENCE | VADER and AFINN on posts, GDELT news tone, all-caps ratio, exclamation density |
| COMBAT | reply vs original ratio, named-entity targeting, quote-dunk rate |
| SCOPE | civilizational vocabulary (Mars, species, terawatt) vs operational (delivery, quarter, ship) |

Composite output is a regime label (NOMINAL, ELEVATED, SUSTAINED BURN, NOCTURNAL, COMBAT, QUIET)
plus one plain sentence naming which axes are unusual.

**Percentiles, not sigma.** An earlier draft expressed each axis as a z-score, meaning standard
deviations above his own average. That is the conventional choice and it is wrong here twice over.
It is unreadable, and a dry instrument nobody can parse is decoration: "Top 1% of his days" carries
the same information and needs no explanation. It also overstates rarity, because the familiar rule
that 3 sigma is a one-in-a-thousand event only holds for a bell curve, and human posting behaviour
is bursty and heavy-tailed. Under that shape a naive z-score calls ordinary big days extraordinary
and the site cries wolf. So rank each day empirically against his actual history. Keep sigma in the
tooltip, never on the face.

### Statistical honesty

- Everything is ranked against his own trailing history. "Higher than 99% of his days this year"
  is a fact; "manic" is not.
- EWMA smoothing plus changepoint detection marks genuine regime shifts instead of reacting to one
  loud day.
- When the post feed degrades, axes visibly de-rate to LOW CONFIDENCE rather than lying.
- Publish a `/method` page linked from every gauge, and open-source the scorer.

### The sleep model

Posting timestamps are public. The longest daily gap is a serviceable proxy for a sleep window. Plot
90 days as a hypnogram-style band chart, one 24-hour strip per day, dark where he is silent.
All-nighters, timezone shifts from travel and 3am runs become visible instantly. Zero inference about
his mind, pure observable behaviour, and nobody has built it.

### Company regimes

Same machinery per entity. Price regime from realized vol, drawdown and z-scored volume. Narrative
regime from GDELT article volume and tone against a 90-day baseline. Execution regime from
operational cadence: launches/month, deliveries, recalls, model releases.

Badge reads SURGE, NOMINAL, COOLING, DROP or ANOMALY, and always names the metric that triggered it.

---

## 5. Program file: Terafab

One program among twelve, but the flagship, because it has the richest public paper trail and because
the reporting is contradictory in ways that are easy to chart and hard to argue with.

**There are two Terafabs.** Project A is a Tesla-led pilot fab at the Giga Texas North Campus in
Austin, ground broken April 2026, whose output Musk revised down from 100,000 wafer starts a month to
"maybe a few thousand wafers per month, but it's really intended to try out ideas". Project B is the
SpaceX-led full-scale campus at the former Gibbons Creek Steam Electric Station in Grimes County
(30.6325, -96.0393), the 100M sq ft, $16.8B first phase announced 2026-08-06. Coverage routinely
conflates them.

**The capex contradiction.** The headline number moved five times in five months: $20B, $25B, $55B
(May filing and the 08-04 earnings call), $16.8B "first phase" (08-06), $119.4B across the JETI
filings. The $55B / $16.8B gap is publicly unreconciled. Every point is sourced, so charting it is
defensible and it becomes the most compelling single visual on the site.

**Promise against obligation.** Press says 3,000 jobs and $119.4B. The Chapter 312 agreement binds
1,800 FTE by 2035-12-31 (default floor 1,620) and $5B invested by 2030-12-31. Put them side by side.
Nobody else is doing this.

**The scoop mechanism.** See `SOURCES.md` section 4 for the verified structure. All eight TeraFab
JETI rows currently carry exactly one phase key, `"Application Phase"`. Poll daily, hash the phase
keys, and alert when a second key appears. An `"Agreement Phase"` entry is a hard dated milestone you
would likely publish before the press.

**The verified negative.** SpaceX's Q2 2026 10-Q and earnings release, both filed 2026-08-04, contain
zero mentions of Terafab. The only SEC disclosure is in the S-1 and 424B4, which call it a non-binding
"general framework" and state that "neither Tesla nor Intel are obligated to remain a part of the
project". A now-public company announcing a $119B program two days after filing a 10-Q that never
mentions it is a legitimate sourced observation. Display it.

**Hiring is an honest zero.** The SpaceX job board has 2,129 open roles and not one mentions Terafab
or Grimes. A dated zero is more credible than an estimate, and the first Navasota or Anderson posting
is a real event.

---

## 6. The hard problem: his posts

X's API starts around $200/month, so it is out. Twenty-plus free routes were tested. The results split
the problem in two, and the split is not what anyone expects.

**The trap.** X's unauthenticated widget backend at
`syndication.twitter.com/srv/timeline-profile/screen-name/{handle}` is alive, key-free and genuinely
fresh for @Tesla, @SpaceX, @Starlink, @boringcompany and @neuralink. For **@elonmusk specifically it
is crippled**: HTTP 200, 100 tweets, 77 of them from 2022 and 2024, one from 2026, and a
`latest_tweet_id` five days stale. A naive build ships a tracker presenting four-year-old posts as
breaking news. Always validate `created_at` against wall clock before rendering.

So the ventures are solved. The man is not. Of twelve Nitter instances probed, eleven are dead.
RSSHub's X routes are dead everywhere and self-hosting needs a logged-in auth cookie, which is a terms
violation with account suspension as the routine consequence. No Bluesky mirror, empty ActivityPub
bridge, three-year-stale Telegram mirrors.

### Tier ladder

| Tier | Route | Durability |
|---|---|---|
| 1 SANCTIONED | `publish.twitter.com/oembed`, SEC EDGAR, YouTube RSS | solid |
| 2 INTERNAL | syndication timeline-profile, `cdn.syndication` tweet-result, fxtwitter, vxtwitter | undocumented |
| 3 SCRAPE | `xcancel.com/elonmusk`, the last living Nitter | single point of failure |
| 4 REPORTED | Google and Bing News RSS, Teslarati, Electrek, SpaceNews, Ars, Reddit RSS | never breaks |

### Pipeline

1. Cron scrapes xcancel for post IDs and timestamps only.
2. Each new ID hydrated through fxtwitter, `cdn.syndication` as fallback.
3. Merged into an append-only `posts.json`. Never delete, so the archive outlives the source.
4. Ventures come straight from syndication, one handle per tick with sleeps.
5. Page reads same-origin JSON.

### Designed for xcancel dying

Its search route is already broken, so you can only pull whole profiles. Poll every 10 to 15 minutes
or you will miss posts on a heavy day.

The saving grace: **Snowflake IDs encode their own creation time.** The posting-rate and circadian
charts, the entire backbone of section 4, can be reconstructed from IDs alone with no text and no
hydration. The most important feature is also the most durable one.

**Legal note.** X's terms prohibit scraping without consent and X is widely understood to be why the
Nitter network collapsed. Practical risk to a small non-commercial site is IP blocking rather than
litigation, but it is not zero. Never represent the site as officially sourced, prefer oEmbed for
display, keep excerpts short, always link the canonical post.

---

## 7. Feature catalog

### The man
- **Musk sold.** Poll his EDGAR feed, parse Form 4 XML, decode the transaction code in plain English:
  S is an open-market sale, G a gift, M an option exercise, F shares withheld for taxes. Most trackers
  report every Form 4 as a sale. The index feed is CORS-open so this needs no backend.
- **Litigation wall.** CourtListener runs fully client-side. Live 2026 xAI dockets already flowing.
- **Sleep and circadian chart.** Survives on timestamps alone.
- **Net worth ticker.** Holdings times live prices from SEC share counts, a calculation you can show
  your work on.
- **Latest transmission.** Freshest statement, stamped with tier and age, degrading visibly.
- **Attention index.** Wikipedia pageviews, GDELT volume and forum rate as one line, a decade deep.
- **Deleted post detector.** Any ID seen once that later fails to hydrate is a probable deletion.
- **Appearance tracker.** YouTube RSS across the podcast circuit, filtered for his name.
- **Elon Time calculator.** Mine historical predictions against actual delivery, compute the empirical
  slip distribution, apply it to outstanding promises. "He said late 2027. Median slip on comparable
  promises is 2.1x. Calibrated estimate Q3 2029 ± 11 months."

### The companies
- **FSD incident monitor.** NHTSA complaint text filtered for FSD, Autopilot, phantom braking,
  charted against crash, injury and death flags. Freshest feed in the stack.
- **Software recall split.** NHTSA exposes an over-the-air boolean per recall. Charting what share of
  Tesla recalls are software speaks directly to whether Tesla is a car company or a software company.
- **Empire board.** One card per entity, regime badge, KPIs, next catalyst, last-updated stamp.
- **Dual ticker rail.** TSLA and SPCX with intraday spark, IV percentile and regime.
- **Financials from source.** Revenue, R&D, capex, FCF straight from XBRL, deep-linked to accessions.
- **Taxpayer exposure.** SpaceX federal awards stacked by agency and year.
- **Regulatory pressure index.** Composite from open investigations, violations, labor cases, filings.
- **Short squeeze meter.** FINRA next-day short volume against official bi-monthly short interest.
- **Environmental ledger.** ECHO permits and violations for Starbase and Colossus, mapped.

### Space
- **Will they launch.** Confidence meter from four independent signals: an active FAA TFR at
  Brownsville with its exact window, a new mayoral closure order PDF, the live beach access string
  flipping to closed, and the launch database net time. Best free launch predictor available.
- **Starlink globe.** Live elements propagated in-browser with satellite.js, plus a "satellites
  overhead you right now" counter from the visitor's geolocation.
- **Fleet health.** SATCAT launch and decay dates: cumulative launched vs deorbited vs on-orbit.
- **Closure order archive.** Orders are numbered sequentially, so a gap or a burst is itself news.
- **Schedule volatility.** Log every net-time change, amended TFR and withdrawn closure. How often the
  date moves is more interesting than the date.
- **Hazard airspace map.** TFR polygon as GeoJSON; downrange extent hints at trajectory.
- **Dual site weather.** Starbase and the Cape against typical scrub thresholds.
- **Mars window countdown.** Deterministic astronomy, never breaks.
- **Construction time lapse.** Monthly least-cloudy Sentinel-2 scene appended to a committed image
  strip. One piece of code serves Starbase, Giga Texas, Colossus and Terafab.

### Whole system
- **Flight recorder.** A scrubber that rewinds the entire dashboard to any past date.
- **Promise ledger.** Every dated commitment across every company with PENDING, DELIVERED, SLIPPED or
  ABANDONED and days since.
- **Next moves board.** Weighted toward scheduled catalysts rather than prediction markets, which are
  thinner than expected (see below).
- **Data health page.** Every source with last successful fetch, last data change, staleness verdict.
- **Document vault.** Mirror primary PDFs with checksums and diff them each run.
- **Publish, do not just consume.** Your own RSS and JSON feeds, web push, open API surface.

---

## 8. Visual system: Yellow Room

The brief was cyber, like the SpaceX site. The trap is that cyber defaults to neon blue and purple,
which reads instantly as generated. So the palette comes from the subject's own world.

**A photolithography bay at 3am.** Fabs light their litho bays with yellow safelight because
photoresist is blind to it. That amber-on-black is the real, specific colour of chip manufacturing,
and almost nobody outside the industry knows it.

| Token | Dark | Role |
|---|---|---|
| void | `#08090A` | ground |
| panel | `#14181C` | surfaces |
| hairline | `#242A31` | rules |
| pewter | `#8B939C` | secondary text |
| bone | `#E7E9EB` | primary text |
| litho | `#FFB114` | accent, the safelight |
| surge | `#37D07F` | semantic |
| drop | `#FF4A4A` | semantic |

Light theme is a construction drawing on vellum, not an inversion.

Rules: amber is the safelight, not a highlighter, appearing only where something is live or needs
attention. Greys biased cool toward the ground. Motion linear and mechanical; data ticks, it never
bounces. All numerals tabular and monospaced. Numbering only where content is genuinely sequential.

Structural devices borrowed from the subject: **reticle marks**, the photomask alignment crosshairs
at panel corners, and **wafer maps** as the progress graphic.

Deliberately avoided: purple-to-blue gradient heroes, glassmorphism, neon glow, Inter and Space
Grotesk, rounded cards with a coloured left rail, emoji section markers, centred hero with three
feature cards.

---

## 9. Build order

| Phase | Deliverable | Why here |
|---|---|---|
| 1 | Harvest and store planes, three sources, JSON on the orphan branch | Prove the zero-cost backend first |
| 2 | Shell, design system, and the CORS-open half | Real live data on screen before the cron is finished |
| 3 | Market rail, fallback ladder, staleness UI | Hardest reliability problem, done early |
| 4 | Empire board and regime detection | Breadth across all twelve entities |
| 5 | Post pipeline and state engine, shipped with the method page | Highest risk, needs baseline data first |
| 6 | Globe, Elon Time, promise ledger, flight recorder | The signature pieces |
| 7 | Feeds, push, open API, document vault | Turn it into a source |

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| xcancel dies, taking his timeline | Append-only archive; Snowflake timestamps keep the behavioural charts alive; panel downgrades visibly to news coverage |
| Actions cron auto-disabled after 60 days idle | Monthly keepalive commit plus a Cloudflare Worker as second scheduler |
| A source dies silently | Per-source health check and a public data health page |
| Repo bloat | Orphan branch, amended commit, force push. Never commit the 2.5 MB option chain or 4.6 MB element set raw |
| Datacenter IP blocks | Retries with backoff, staggered requests, never fail the whole job on one source |
| Site looks dead | Deterministic features never break: Mars window, orbital globe, scale comparators |
| Traffic-driven rate limits | Structurally impossible for the cron half; client-side calls need localStorage caching |
| Legal exposure on the state engine | Observable-telemetry framing, published methodology, no clinical claims, no-affiliation notice |
| Jet tracking | Recommend cutting it. The one feature here that historically drew legal action |
| Maintenance | Health checks alert you, not visitors. Budget about an hour a week |

---

## 11. Decisions, locked

Settled 2026-08-11. Constraints on the build now, not open questions.

1. **Front page is the man.** He is the hero, companies are context below him. Layout in section 13.
2. **Dry instrument.** No jokes in the copy. Humour lives entirely in the choice of what to measure.
   Consequence: writing must be plain and short, and anything a visitor cannot read at a glance gets
   rewritten or cut.
3. **Jet tracking out.** Removed entirely. Not a toggle, not a hidden page, no ADS-B ingest anywhere.
4. **Free-tier keys allowed, zero spend.** Keys permitted only where the free tier is genuinely free
   and no card is on file. Enforcement: every keyed source needs a documented free quota, a hard
   request budget in the fetcher, and a keyless fallback beneath it. If a provider ever starts
   requiring payment the source degrades to its fallback rather than failing, and nothing auto
   upgrades. No provider gets a payment method.

## 12. Outstanding research

Cut short by a spend limit. Sections 3, 4 and 10 rest partly on untested reasoning and are lower
confidence than the endpoint work in `SOURCES.md`:

- Hosting free-tier limits, verified against current docs
- Defamation precedent for inferred mental states about public figures, and the @ElonJet case
- Behavioural index methodology and prior art, with real citations
- Full portfolio KPI sweep across all twelve entities
- An adversarial verification pass over every endpoint in `SOURCES.md`

---

## 13. Front page

What decision 1 produces. One screen, scanned top to bottom, no carousel and no tabs. Everything
above the fold answers one question: what is he doing right now.

| Band | Contents | Why here |
|---|---|---|
| Masthead | Wordmark, live UTC clock, one data health dot that turns amber when any source is degraded | The dot is the honesty contract, visible before anything else |
| State panel | Five axis gauges, regime label, one plain sentence of rationale | The hero |
| Latest transmission | Freshest statement with provenance tier and age stamp | Directly beneath the state readout, because it is the evidence for it |
| Circadian strip | 90-day hypnogram of posting and silence | Turns the state panel from a number into something you can see |
| Personal rail | Net worth, last Form 4 decoded, open case count, attention index | Four facts, each one click from its filing |
| Empire board | Twelve entity cards with regime badges | Context. He is the subject, the companies are what he is doing |
| Catalyst rail | Next launch, earnings, court date, contractual deadline, Mars window | Dense, dated, never stale |
| Program files | Terafab, Starship, Starlink and the rest, on their own pages | Depth without cluttering the front page |
| Footer | Data health table, method page, no-affiliation notice | Every claim traceable from one place |

**What "dry" forbids.** No jokes, puns or winking copy anywhere in the interface. No adjectives on
data: a tile says `Top 1% of his days`, never "wildly elevated". No exclamation marks, no emoji, no
meme imagery. Nothing on the face of an instrument that needs a statistics background to read. The
site never characterises him; it reports what he did and when.

**Why dry is also the safer build.** The legal exposure in section 4 comes almost entirely from
characterisation rather than from data. A site that publishes measured quantities with sources
attached and declines to editorialise is both the more credible product and the harder target.
Decision 2 and the legal guardrail are the same decision.

---

*Not affiliated with, endorsed by, or connected to Tesla, SpaceX, xAI, X, Neuralink, The Boring
Company or Elon Musk. All data derived from public sources and linked at point of use.*