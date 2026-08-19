# SOURCES.md

Verified endpoint reference for the Elon Tracker. Every row was hit with `curl` on 2026-08-10 or
2026-08-11. Status codes and CORS headers are observed, not assumed.

Legend for **Call from**:
- `browser` = sends usable CORS headers, a static page can fetch it with no backend
- `cron` = works without a key but sends no CORS, so it must go through GitHub Actions or a Worker

## 0. Key policy

Decided 2026-08-11: free-tier API keys are allowed, but **zero money may ever be spent**. Every source
in this file is keyless today. If a keyed source is ever added, it must satisfy all four:

1. The free tier is genuinely free and requires **no payment method on file**.
2. Its free quota is documented in a comment next to the fetcher.
3. The fetcher enforces a hard request budget below that quota and stops rather than overrunning.
4. It has a **keyless fallback beneath it**, so if the provider ever starts charging or revokes the
   tier, the source degrades to the fallback instead of failing.

Nothing auto-upgrades to a paid plan. No provider gets a card. A `402` or a quota-exceeded response is
treated as a dead source, and the data health page reports it as such.

**No ADS-B or aircraft position data anywhere in this project.** Jet tracking is out by decision, not
by oversight. Do not add it later.

---

## 1. Browser callable, no key

These need no backend at all. If the cron job dies, everything in this table keeps updating live.

| Source | Endpoint | Call from | Gives |
|---|---|---|---|
| SEC EDGAR submissions | `https://data.sec.gov/submissions/CIK{10-digit}.json` | browser | Every filing per entity |
| SEC XBRL companyfacts | `https://data.sec.gov/api/xbrl/companyfacts/CIK{10-digit}.json` | browser | 643 reported concepts as time series |
| SEC XBRL companyconcept | `https://data.sec.gov/api/xbrl/companyconcept/CIK{cik}/us-gaap/{Tag}.json` | browser | One metric's full history, small payload |
| SEC XBRL frames | `https://data.sec.gov/api/xbrl/frames/us-gaap/{Tag}/USD/CY{YYYY}Q{N}.json` | browser | One concept across every filer, for peer context |
| CourtListener v4 | `https://www.courtlistener.com/api/rest/v4/search/?q={q}&type=r&order_by=dateFiled desc` | browser | Dockets. Verified 2,604 hits, reflective CORS |
| NHTSA complaints | `https://api.nhtsa.gov/complaints/complaintsByVehicle?make=tesla&model={m}&modelYear={y}` | browser | Freshest regulatory feed in the stack |
| NHTSA recalls | `https://api.nhtsa.gov/recalls/recallsByVehicle?make=tesla&model={m}&modelYear={y}` | browser | Includes `overTheAirUpdate` boolean |
| NHTSA models | `https://api.nhtsa.gov/products/vehicle/models?modelYear={y}&make=tesla&issueType={c\|r}` | browser | `issueType` is required, omitting it returns 400 |
| Texas Comptroller JETI | `https://api.comptroller.texas.gov/open-data/v1/tables/jeti` | browser | 39 rows, 8 TeraFab. See section 4 |
| JETI documents | `https://assets.comptroller.texas.gov/open-data/jeti/{J}/{file_nm}` | cron | The actual PDFs. Large, 12 MB+ |
| Greenhouse job board | `https://api.greenhouse.io/v1/boards/spacex/jobs` | browser | 2,129 open roles. Add `?content=true` for ~24 MB |
| CelesTrak Starlink | `https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json` | browser | Live elements, 4.6 MB. Feed to satellite.js |
| CelesTrak supplemental | `https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=tle` | browser | Higher fidelity, better after a fresh launch |
| CelesTrak SATCAT | `https://celestrak.org/pub/satcat.csv` | browser | Launch and decay dates for every object |
| Earth Search (Sentinel-2) | `POST https://earth-search.aws.element84.com/v1/search` | browser | 10 m imagery STAC, ~5 day revisit, no key |
| NASA GIBS WMTS | `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/{Layer}/default/{date}/{TMS}/{z}/{y}/{x}.jpg` | browser | Drop-in dated basemap tiles |
| GDELT DOC 2.0 | `https://api.gdeltproject.org/api/v2/doc/doc?query={q}&mode={timelinetone\|timelinevol\|artlist}&format=json` | browser | News tone and volume. **1 request per 5 s** |
| Wikimedia pageviews | `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/{page}/daily/{start}/{end}` | browser | Attention index, a decade deep |
| Wikipedia action API | `https://en.wikipedia.org/w/api.php?...&origin=*` | browser | Article text plus revision feed. `origin=*` triggers CORS |
| USAspending v2 | `POST https://api.usaspending.gov/api/v2/search/spending_by_award/` | browser | SpaceX federal awards by agency and year |
| EPA ECHO | two step `get_facilities` then `get_qid` | browser | Permits, inspections, violations, with lat/lon |
| Launch Library 2 | `https://ll.thespacedevs.com/2.3.0/launches/upcoming/?search=Starship` | browser | Launch schedule. Throttled, cache hard |
| LL2 Starship dashboard | `https://ll.thespacedevs.com/2.3.0/dashboard/starship/` | browser | Vehicle roster, notices, road closures |
| rocketlaunch.live | `https://fdo.rocketlaunch.live/json/launches/next/5` | browser | No rate limit. Right primary for a static page |
| NWS forecast | `https://api.weather.gov/gridpoints/{office}/{x},{y}/forecast` | browser | Starbase `BRO/91,9`, Cape `MLB/58,69` |
| FINRA Reg SHO daily | `https://cdn.finra.org/equity/regsho/daily/CNMSshvol{YYYYMMDD}.txt` | browser | Next day short volume. 404s on non trading days |
| Coinbase Exchange | `https://api.exchange.coinbase.com/products/DOGE-USD/ticker` | browser | True tick level, 10 req/s |
| Kraken | `https://api.kraken.com/0/public/Ticker?pair=XDGUSD` | browser | Note: pair is `XDGUSD`, not `DOGEUSD` |
| Binance **US** | `https://api.binance.us/api/v3/ticker/24hr?symbol=DOGEUSD` | browser | Use this, not `api.binance.com` |
| CoinGecko | `https://api.coingecko.com/api/v3/simple/price?ids=dogecoin,bitcoin&vs_currencies=usd` | browser | Market cap. **Only ~5 to 15 calls/min per IP** |
| Frankfurter FX | `https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW,EUR` | browser | Needed to normalize Samsung in KRW |
| Polymarket | `https://gamma-api.polymarket.com/public-search?q={q}` | browser | See the caveat in section 5 |
| Manifold | `https://api.manifold.markets/v0/search-markets?term={q}` | browser | See the caveat in section 5 |
| HN Algolia | `https://hn.algolia.com/api/v1/search?query={q}&tags=story` | browser | Technical discussion volume |
| vxtwitter | `https://api.vxtwitter.com/{handle}/status/{id}` | browser | The one post endpoint with `ACAO: *` |
| X oEmbed | `https://publish.twitter.com/oembed?url={encoded}&omit_script=1&dnt=true` | browser | Officially documented. **Must percent-encode `url` or it 301s** |

## 2. Cron only, no key, no CORS

| Source | Endpoint | Gives |
|---|---|---|
| Yahoo spark | `https://query1.finance.yahoo.com/v7/finance/spark?symbols=TSLA,SPCX,INTC,TSM,NVDA,AMAT,LRCX,ASML,005930.KS,SPY,QQQ,BTC-USD,DOGE-USD&range=1d&interval=5m` | Batch quotes in one call |
| Yahoo chart | `https://query1.finance.yahoo.com/v8/finance/chart/{SYM}?range={r}&interval={i}` | Full OHLCV history |
| Nasdaq info | `https://api.nasdaq.com/api/quote/{SYM}/info?assetclass=stocks` | Price, index membership |
| Nasdaq summary | `https://api.nasdaq.com/api/quote/{SYM}/summary?assetclass=stocks` | Market cap, free |
| Nasdaq short interest | `https://api.nasdaq.com/api/quote/{SYM}/short-interest?assetClass=stocks` | Official bi-monthly, newest first |
| Cboe quote | `https://cdn.cboe.com/api/global/delayed_quotes/quotes/{SYM}.json` | 518 bytes, includes `iv30` |
| Cboe option chain | `https://cdn.cboe.com/api/global/delayed_quotes/options/{SYM}.json` | 2.5 MB, full greeks. Summarize, never commit raw |
| SEC full text search | `https://efts.sec.gov/LATEST/search-index?q="{phrase}"&forms={f}` | 26 hits for "terafab" today |
| SEC Form 4 XML | `https://www.sec.gov/Archives/edgar/data/{cik}/{accn}/{doc}.xml` | Actual transaction codes and share counts |
| SEC filing atom | `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={cik}&type={form}&output=atom` | Cheapest polling loop for new filings |
| FAA TFR list | `https://tfr.faa.gov/tfrapi/exportTfrList` | Active restrictions |
| FAA TFR detail | `https://tfr.faa.gov/download/detail_{id with / as _}.xml` | Exact launch window and hazard polygon |
| Starbase closures | `https://www.starbase.texas.gov/beach-road-access` | The 2026 Starship predictor |
| Starbase sitemap | `https://www.starbase.texas.gov/sitemap.xml` | Cheap new-closure detector |
| X syndication | `https://syndication.twitter.com/srv/timeline-profile/screen-name/{handle}` | **Fresh for ventures, crippled for elonmusk** |
| X tweet-result | `https://cdn.syndication.twimg.com/tweet-result?id={id}&token=a` | Per post hydration. `token` currently unvalidated |
| fxtwitter | `https://api.fxtwitter.com/{handle}/status/{id}` | Richest per post JSON, resolves t.co links |
| xcancel | `https://xcancel.com/elonmusk` | Only live source for his own timeline |
| Google News RSS | `https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en` | Never breaks |
| Bing News RSS | `https://www.bing.com/news/search?q={q}&format=RSS` | Different index, good for corroboration |
| Trade feeds | teslarati.com/feed, electrek.co/feed, spacenews.com/feed, nasaspaceflight.com/feed, arstechnica.com/feed | All verified live |
| YouTube channel RSS | `https://www.youtube.com/feeds/videos.xml?channel_id={UC...}` | SpaceX `UCtI0Hodo5o5dUb67FeUjDeA`, Tesla `UC5WjFrtBdufl6CZojX3D8dQ` |
| Reddit RSS | `https://www.reddit.com/r/{sub}/new/.rss` | RSS works, `.json` returns 403 from CI |
| NHTSA ODI bulk | `https://static.nhtsa.gov/odi/ffdd/inv/FLAT_INV.zip` | Only source for FSD defect investigations |

## 3. Dead, blocked, or newly key walled

Do not build on these. This list exists because the instinct to reach for them is strong.

| Source | What happened |
|---|---|
| Stooq | 404 on every symbol. History path serves a JS proof of work challenge |
| PatentsView | Migrated to data.uspto.gov in March 2026, successor returns 401 without a key |
| FCC ELS / IBFS | 403 to datacenter IPs, which breaks Actions runners specifically |
| FCC License View | 301 then 403 |
| api.spacexdata.com | HTTP 525, abandoned |
| Starlink coverage GeoJSON | Frozen since 2023 |
| CoinCap | v2 host does not resolve, v3 returns 401 |
| api.binance.com | HTTP 451 from US IPs, including Actions runners |
| Alpha Vantage demo | Returns an upsell message even for IBM |
| RSSHub X routes | Dead on all public instances, self hosting needs a logged in cookie |
| bird.makeup | Returns an empty ActivityPub collection |
| Cameron County closures | Stale since Oct 2025, superseded by starbase.texas.gov |
| ERCOT interconnect queue | Not applicable to this project. Watch TCEQ air permits instead |
| tesla.com and x.ai feeds | 403. `spacex.com/updates/rss` returns 200 but is a JS shell, check content-type |

## 4. Terafab specifics

Key entities:

| Entity | CIK |
|---|---|
| Tesla | `0001318605` |
| SpaceX (SPCX) | `0001181412` |
| Intel | `0000050863` |
| Musk, personally | `0001494730` |

Site coordinates, former Gibbons Creek Steam Electric Station, Grimes County TX:
`30.6325, -96.0393`

**The JETI watcher.** All eight TeraFab rows (`J0035` through `J0042`, applicant `TeraFab AI, LLC`,
districts Anderson-Shiro CISD and Iola ISD) currently carry exactly one phase key:

```
files: [ { "Application Phase": [
  { name: "Application",              file_nm: "J0035/J0035-terafab-anderson-app.pdf",      posted_date: "06/08/2026" },
  { name: "Application Supplement 1", file_nm: "J0035/J0035-terafab-anderson-appsupp1.pdf", posted_date: "06/09/2026" },
  { name: "Application Supplement 2", file_nm: "J0035/J0035-terafab-anderson-appsupp2.pdf", posted_date: "06/11/2026" },
  { name: "Recommendation Packet",    file_nm: "J0035/J0035-terafab-anderson-rec.pdf",      posted_date: "06/16/2026" }
] } ]
```

Poll daily, hash the set of phase keys across all eight rows, and alert when a second key appears.
An `"Agreement Phase"` entry is a hard, dated milestone that you would likely publish before the press.

**Verified negative worth displaying.** SpaceX's Q2 2026 10-Q and Q2 earnings release, both filed
2026-08-04, contain zero mentions of Terafab, Grimes, semiconductor or fabrication. The only SEC
disclosure is in the S-1 and 424B4, which call it a non binding "general framework" and state that
"neither Tesla nor Intel are obligated to remain a part of the project".

**Promise against obligation.** Press says 3,000 jobs and $119.4B. The Chapter 312 agreement binds
1,800 FTE by 2035-12-31 (default floor 1,620) and $5B invested by 2030-12-31.

## 4b. Diagnosing a source

`node harvest/doctor.mjs` probes every source and, when one fails, retries it with five different
request shapes to work out **why**: blocked by user agent, needs a referer, rate limited, geo
blocked, or genuinely gone. `node harvest/doctor.mjs <id>` probes one.

It also catches the failure mode that matters most here: an HTTP 200 that is not really a success.
Bot interstitials, HTML served as JSON, and rate-limit messages delivered with a 200 body all get
flagged rather than counted as working.

Findings from the first full run, all of which changed the code:

| Source | Finding |
|---|---|
| CelesTrak | The 403 is **transient**, not a permanent block. Same request succeeded minutes later. Now retried with `retryOn403`. |
| Yahoo spark | Throttles the **browser** UA while accepting the contact UA. The harvester now tries the contact UA first. |
| xcancel | First profile page is served freely. **Every `?cursor=` page returns an anti-bot interstitial**, so no historical backfill is possible. |
| syndication | 429 from this IP, not broken. Back off rather than replace. |
| ClinicalTrials, USAspending, FAA TFR | All working and key-free. Now instrument Neuralink, taxpayer exposure and Starship airspace. |

## 4b. His personal timeline: solved

**Primary: `elonmuskarchive.org/agents`.** Free, no key, no rate limit,
`Access-Control-Allow-Origin: *`, 86,000+ of his posts back to 2010. It
publishes an agent manifest at `/agents` and documents itself at `/llms.txt`.

Two properties make it better than everything that came before it:

**The entry id is the Snowflake id.** The API exposes only a date, but a
Snowflake encodes its own creation instant, so exact time-of-day comes free.
That is the only reason NOCTURNAL and the circadian chart can exist at all.

**It has history.** Backfilling 14 months gives 18,500 posts across 414 days on
the first run, so the behavioural axes rank against a real trailing year
immediately instead of spending a month saying "building baseline".

Be a good guest. Its robots.txt records one crawler making ~185,000 requests in
a day against ~80 human visits. The harvester sweeps 14 months only when the
series is thinner than 300 days; after that it fetches the current and previous
month, which is two or three requests per run.

### What the harvester writes

| File | Size | Role |
|---|---|---|
| `post-ids.json` | ~370 KB | **durable memory.** Ids only; timestamps reconstruct from them |
| `series.json` | ~91 KB | daily and nightly counts, hour histogram, recent stamps |
| `posts.json` | ~146 KB | the 400 recent posts the page displays, with text |

The id store exists because `posts.json` holds only the display slice. Deriving
the daily series from that would collapse a year of history into 400 posts on
the next run. The full archive with text is 5.5 MB, which is too much to send to
every visitor; ids are 450 KB and lose nothing the axes need.

Two merge rules, both learned the hard way:

**Deduplicate by id.** The archive tier and the mirror tier overlap by design.
Merging without deduping produced a 400-entry display slice holding 142 unique
posts, so the page repeated itself.

**Rebuild the display slice, do not append to it.** It can only grow from
newly-discovered ids, so once the backfill has seen everything, appending
freezes it at whatever it happened to hold. It is re-derived from the freshest
months on every run.

### Supplementary: the Nitter ladder

Kept because a mirror can be fresher by minutes than the archive's sync, and
because the archive could go away. As of 2026-08-18 the whole network is walled:

| Mirror | Result |
|---|---|
| xcancel.com | intermittent; recovered after a multi-day outage |
| nitter.tiekoetter.com | HTTP 200 serving an **Anubis proof-of-work wall** |
| nitter.kareem.one, nitter.space, lightbrd.com, nuku.trabun.org | 403 behind Anubis |
| nitter.catsarch.com, nitter.us.catsarch.com | 403 |
| nitter.net | 200, empty body |
| nitter.poast.org | 503 |
| nitter.privacyredirect.com, twiiit.com | anti-bot |

Every instance on the official tracker was probed. A page counts only if it
contains `timeline-item` markup, because Anubis answers 200 and a parser
pointed at it finds zero posts, which is indistinguishable from silence.

## 5. Gotchas that will cost you a day each

5. **SEC requires a descriptive User-Agent with a contact email.** Generic `curl` or `python`
   user agents get 403. This is the most common cause of a dead EDGAR integration.
6. **`data.sec.gov` sends CORS, `www.sec.gov` and `efts.sec.gov` do not.** The filing index is
   browser readable, the documents themselves are not.
7. **The X syndication endpoint lies about @elonmusk.** HTTP 200, 100 tweets, 77 of them from 2022
   and 2024. Always validate `created_at` against wall clock before rendering.
8. **Starbase TFRs are typed HAZARDS, not SPACE OPERATIONS.** Filtering on type alone misses every
   Starship launch.
9. **GDELT allows one request per 5 seconds.** Faster returns a plaintext scolding, not JSON.
10. **CoinGecko keyless is ~5 to 15 calls/min on a shared IP bucket.** A handful of concurrent
   visitors will 429 each other. Use Coinbase for price, CoinGecko only for market cap.
11. **`api.binance.com` is 451 from US IPs including Actions runners.** Use `api.binance.us`.
12. **Kraken's Dogecoin pair is `XDGUSD`.**
13. **Nasdaq returns dollar formatted strings** like `'$330.88'` and `'25,003,810'`. De-format them.
14. **Cboe greeks are garbage for deep ITM and expiring contracts.** Filter to non zero open interest
    and IV between 0.05 and 3.0 before aggregating.
15. **FINRA Reg SHO files 404 on weekends and holidays.** Walk backwards to the last trading day.
16. **`publish.twitter.com/oembed` 301s if `url` is not percent encoded.**
17. **Prediction market search ranks by relevance, not recency.** Filter hard on unresolved or you
    will display settled 2023 markets as live forecasts.
18. **GitHub Actions schedules are disabled after 60 days of repo inactivity**, run 5 to 20 minutes
    late, and have a 5 minute floor. Add a monthly keepalive commit.
19. **Several sources behave worse from CI than from a laptop** because Actions runners share
    heavily abused IP ranges. Stagger requests, back off, never fail the whole job on one source.
