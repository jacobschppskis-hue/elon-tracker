/* briefs.js — the written, sourced half of the page.

   Numbers on this site are fetched. Explanations cannot be, so they live here,
   each with the date it was checked and a link to where it came from. When a
   fact changes, this is the one file to edit. Nothing in here is computed, and
   nothing in here should be mistaken for a live reading. */

export const CHECKED = '2026-12-06';

const SRC = {
  wikiTerafab: ['Wikipedia: Terafab', 'https://en.wikipedia.org/wiki/Terafab'],
  electrekDec: ['Electrek, 2 Dec 2026', 'https://electrek.co/2026/12/02/tesla-spacex-terafab-merger-delay-asml-intel/'],
  electrekAug: ['Electrek, 6 Aug 2026', 'https://electrek.co/2026/08/06/tesla-spacex-terafab-grimes-county-16-8-billion/'],
  cnbcMay: ['CNBC, 6 May 2026', 'https://www.cnbc.com/2026/05/06/elon-musks-spacex-chip-fab-in-texas-to-cost-up-to-119-billion.html'],
  reuters: ['Reuters factbox, 6 May 2026', 'https://finance.yahoo.com/sectors/technology/articles/factbox-elon-musk-lays-terafab-203656766.html'],
  techtimes: ['TechTimes, 7 Oct 2026', 'https://www.techtimes.com/articles/328713/20261007/musk-ends-terafab-uncertainty-intel-runs-fab-tsmc-limited-sublease.htm'],
  spectrum: ['Spectrum News, 28 Sep 2026', 'https://spectrumlocalnews.com/tx/austin/news/2026/09/28/terafab-semiconductor-plant-takes-shape-in-grimes-county'],
  wikiLa: ['Wikipedia: SpaceX Starbase, Louisiana', 'https://en.wikipedia.org/wiki/SpaceX_Starbase,_Louisiana'],
  spaceLa: ['Space.com, Aug 2026', 'https://www.space.com/space-exploration/private-spaceflight/spacex-announces-enormous-usd100-billion-starbase-louisiana-starship-launch-site'],
  wbrz: ['WBRZ, Aug 2026', 'https://www.wbrz.com/news/it-s-official-spacex-announces-plans-for-100-billion-louisiana-launch-pad-construction-starts-in-2027/'],
  noc: ['NationofChange, 30 Nov 2026', 'https://www.nationofchange.org/2026/11/30/spacex-eyes-louisiana-launches-as-texas-neighbors-warn-of-impacts/'],
  starlust: ['Starlust, Dec 2026', 'https://starlust.org/starship-flight-16-mega-rocket-could-launch-again-on-december-16-just-33-days-from-flight-15/'],
  tenq: ['Tesla 10-Q, Q3 2026', 'https://www.sec.gov/Archives/edgar/data/0001318605/000162828026066775/tsla-20260930.htm'],
  grok: ['Wikipedia: Grok', 'https://en.wikipedia.org/wiki/Grok_(chatbot)'],
  fool: ['Motley Fool, 6 Dec 2026', 'https://www.fool.com/investing/2026/12/06/spacex-s-180-day-ipo-lockup-ends-dec-8-here-s-the-price-at-which-i-think-the-stock-is-a-buy/'],
};

/* ---------------- current projects ----------------
   `topic` ties a card to the harvester's topic index, which is where the
   "last thing he posted about this" line comes from. */

export const PROJECTS = [
  {
    key: 'starship',
    topic: 'starship',
    name: 'Starship',
    what: 'The largest rocket ever flown, built to be fully reusable. Mars, the Moon lander and the bigger Starlink satellites all wait on it.',
    status: 'Flight 15 on 13 Nov was the first time the ship itself was caught back at the tower. The booster catch was called off and the booster was lost.',
    src: SRC.starlust,
  },
  {
    key: 'louisiana',
    topic: 'louisiana',
    name: 'Starbase, Louisiana',
    what: 'A second, much larger Starship launch site planned for the marsh coast of Vermilion Parish.',
    status: 'Announced 25 Aug 2026. Nothing is built yet. Construction is promised for 2027 and a first launch for 2029.',
    src: SRC.wikiLa,
  },
  {
    key: 'terafab',
    topic: 'terafab',
    name: 'Terafab',
    what: 'A chip factory in Grimes County, Texas, so Tesla and SpaceX can make their own AI chips with Intel instead of waiting in line for someone else’s.',
    status: 'Ground was broken in August. The building is not finished and the first chip-printing machine has slipped to early 2027.',
    src: SRC.electrekDec,
  },
  {
    key: 'cybercab',
    topic: 'tesla',
    name: 'Cybercab and robotaxi',
    what: 'Tesla’s two-seat driverless taxi, with no steering wheel or pedals.',
    status: 'Tesla’s third-quarter filing says the Cybercab launched in September 2026.',
    src: SRC.tenq,
  },
  {
    key: 'optimus',
    topic: 'optimus',
    name: 'Optimus',
    what: 'Tesla’s humanoid robot. Musk has called it the product that will matter most to Tesla in the long run.',
    status: 'In November Musk said the new AI5 chip goes to Optimus first, while cars stay on the older AI4.',
    src: SRC.electrekDec,
  },
  {
    key: 'xai',
    topic: 'xai',
    name: 'xAI and Grok',
    what: 'His AI lab, now part of SpaceX. It trains the Grok models and is the reason his companies buy so many AI chips.',
    status: 'In August Musk said the next Grok model would arrive around the end of 2026. No date has been set.',
    src: SRC.grok,
  },
  {
    key: 'starlink',
    topic: 'starlink',
    name: 'Starlink',
    what: 'Satellite internet from thousands of small satellites in low orbit.',
    status: null, // filled live from the satellite catalogue
    src: ['CelesTrak', 'https://celestrak.org/NORAD/elements/'],
  },
  {
    key: 'neuralink',
    topic: 'neuralink',
    name: 'Neuralink',
    what: 'A brain implant that lets a paralysed person control a computer by thought.',
    status: null, // filled live from the trial registry
    src: ['ClinicalTrials.gov', 'https://clinicaltrials.gov/search?spons=Neuralink'],
  },
];

/* ---------------- dated events that no API carries ---------------- */

export const COMING_UP = [
  {
    when: '2026-12-08',
    what: 'SpaceX insider lockup ends',
    why: 'Employees and early investors can sell SPCX shares for the first time since the June listing.',
    tier: 'reported',
    src: SRC.fool,
  },
  {
    when: '2026-12-16',
    what: 'Starship Flight 16, earliest possible day',
    why: 'Taken from airspace and Coast Guard notices. SpaceX has not announced a date.',
    tier: 'reported',
    src: SRC.starlust,
  },
];

/* ---------------- Terafab, explained ---------------- */

export const TERAFAB = {
  oneLine:
    'Terafab is a plan to build one of the largest chip factories on Earth in rural Texas, owned by Tesla and SpaceX, with Intel supplying the manufacturing know-how.',

  quote: {
    text: 'We either build the Terafab or we don’t have the chips.',
    who: 'Elon Musk, Austin presentation, March 2026',
    src: SRC.reuters,
  },

  why: [
    {
      h: 'He expects to run out of chips',
      p: 'Musk says the cars, robots and AI data centres his companies plan to build will need more chips than the whole world currently makes. If that is right, no supplier can sell him enough at any price.',
      src: SRC.reuters,
    },
    {
      h: 'Almost every advanced chip comes from one island',
      p: 'On Tesla’s January 2026 earnings call he described Terafab as protection against geopolitical risk. Most leading-edge chips are made by TSMC in Taiwan.',
      src: SRC.cnbcMay,
    },
    {
      h: 'He wants to control the whole chain',
      p: 'The plan puts logic chips, memory and packaging under one roof. On 7 Oct 2026 he posted that his companies will build and run the factory themselves. TSMC might sublease a corner of it and nothing more.',
      src: SRC.techtimes,
    },
  ],

  goal: [
    ['1 terawatt', 'of AI computing power per year is the stated target. Bernstein analysts estimate that would cost $5 trillion to $13 trillion.', SRC.reuters],
    ['100,000', 'silicon wafers a month to start, with talk of 1 million later. One million a month would be roughly 70% of what TSMC makes worldwide today.', SRC.wikiTerafab],
    ['80 / 20', 'is the reported split of output: 80% for chips going to space, 20% for chips used on the ground.', SRC.electrekDec],
  ],

  chips: [
    {
      h: 'Chips that think inside a machine',
      who: 'Tesla cars and Optimus robots',
      p: 'Small, power-efficient chips that run a trained AI on the spot, with no connection to a data centre. Tesla’s are called AI5 and AI6. Sources disagree on whether those two will actually be made at Terafab: TechTimes names them, Electrek reports that no AI5 or AI6 production has been assigned to it.',
      src: SRC.techtimes,
    },
    {
      h: 'Chips that survive in orbit',
      who: 'SpaceX space data centres',
      p: 'Radiation-hardened processors for data centres in space, where there is constant sunlight for power and no land or cooling water to buy. This is where most of the output is meant to go.',
      src: SRC.wikiTerafab,
    },
    {
      h: 'Memory and packaging',
      who: 'Everything above',
      p: 'An AI chip is useless without fast memory stacked next to it, and joining the two (packaging) is its own bottleneck across the industry. Terafab is meant to do both in-house.',
      src: SRC.cnbcMay,
    },
  ],

  process:
    'The manufacturing process is Intel 14A, Intel’s most advanced, confirmed on the 22 Apr 2026 earnings call. A 2-nanometre target was reported in March and has not been repeated.',
  processSrc: SRC.wikiTerafab,

  nvidia: {
    lead: 'Musk has not said Terafab is meant to beat NVIDIA, and the two do different jobs.',
    points: [
      'NVIDIA designs chips and owns no factories. TSMC builds them. Terafab is a factory, so its direct rival is TSMC.',
      'The pressure on NVIDIA is indirect. Musk’s companies are among its biggest customers, and every chip they design and make themselves is one they stop buying. Reuters reports SpaceX plans its own GPUs.',
      'NVIDIA’s real advantage is software. Most AI code is written for its chips, and a factory does nothing about that.',
      'Analysts are sceptical of the schedule. Ben Bajarin of Creative Strategies called it a 15-year strategy.',
    ],
    src: SRC.reuters,
    src2: SRC.cnbcMay,
  },

  stages: [
    { t: 'Announced', d: 'Mar 2026', done: true },
    { t: 'Intel joins', d: 'Apr 2026', done: true },
    { t: 'Ground broken', d: 'Aug 2026', done: true },
    { t: 'Building finished', d: 'not yet', done: false, now: true },
    { t: 'First EUV machine', d: 'slipped to early 2027', done: false },
    { t: 'First test chip', d: 'mid 2027 target', done: false },
    { t: 'Volume production', d: 'Q3 2028 target', done: false },
  ],

  status: [
    'The Grimes County site is cleared and ground was broken in August. There is no finished building.',
    'The first ASML EUV machine, the tool that prints the finest features, slipped from the end of 2026 to early 2027 because the building is not ready. ASML has left most Terafab orders out of its own forecasts.',
    'Tesla has held talks with Intel about making chips in Intel’s existing factories if Terafab runs late.',
    'On SpaceX’s October call Musk conceded he does not know whether the deadlines will be met.',
  ],
  statusSrc: SRC.electrekDec,
  statusSrc2: SRC.spectrum,
};

/* ---------------- Starbase, Louisiana ---------------- */

export const LOUISIANA = {
  oneLine:
    'A second Starship launch site, far larger than the one in Texas, planned near Pecan Island in Vermilion Parish on the Louisiana coast.',
  facts: [
    ['Announced', '25 Aug 2026', 'by Governor Landry and SpaceX'],
    ['Size', '125,000 acres', 'roughly 195 square miles of coastal marsh'],
    ['Price tag', 'up to $100B', 'over the life of the project'],
    ['Plan', '5 launch complexes', 'two pads each, plus fuel production, power and housing'],
  ],
  stages: [
    { t: 'Announced', d: 'Aug 2026', done: true },
    { t: 'Land transferred', d: '$100M, via the state', done: true },
    { t: 'FAA launch review', d: 'no application found', done: false, now: true },
    { t: 'Construction', d: 'promised 2027', done: false },
    { t: 'First launch', d: 'promised 2029', done: false },
  ],
  status: [
    'No construction has started. The promised start is 2027.',
    'The official first-launch date is 2029. On 20 Oct 2026 Musk mentioned an internal aim of 2028.',
    'No Louisiana launch application had been verified at the FAA as of late November. The review that is open covers Boca Chica, Texas.',
    'Residents sued the Vermilion Parish Police Jury in October, saying the deal broke the open-meetings law.',
    'The parish is due $20M up front and $25M a year for 25 years.',
  ],
  sources: [SRC.wikiLa, SRC.spaceLa, SRC.wbrz, SRC.noc],
};

/* ---------------- plain-language notes on recurring terms ----------------
   Shown under a post when the term appears in it or in the post it answers.
   One sentence each, and only for things that need saying. */

export const GLOSSARY = [
  [/colossus/i, 'Colossus is xAI’s AI supercomputer complex in Memphis, Tennessee. Colossus 2 is its second, larger site.'],
  [/\bgrok/i, 'Grok is the AI model and chatbot made by xAI.'],
  [/macrohard/i, 'Macrohard is xAI’s effort to build software with AI agents. The name is a joke on Microsoft.'],
  [/terafab|tera fab/i, 'Terafab is the chip factory Tesla and SpaceX are building in Grimes County, Texas.'],
  [/\bAI ?[5678]\b/, 'AI5 and AI6 are Tesla’s own AI chips, designed for its cars and Optimus robots.'],
  [/super heavy/i, 'Super Heavy is the booster, the lower half of the Starship rocket.'],
  [/mechazilla|chopsticks/i, 'Mechazilla is the launch tower whose arms catch the rocket as it comes back.'],
  [/raptor/i, 'Raptor is the methane-burning engine that powers Starship.'],
  [/starship/i, 'Starship is SpaceX’s fully reusable rocket, the largest ever flown.'],
  [/starlink/i, 'Starlink is SpaceX’s satellite internet service. V3 and V4 are newer, larger satellite designs.'],
  [/optimus/i, 'Optimus is Tesla’s humanoid robot.'],
  [/cybercab|robotaxi/i, 'Cybercab is Tesla’s two-seat driverless taxi. Robotaxi is the ride service it runs on.'],
  [/\bFSD\b|full self.driving/i, 'FSD is Full Self-Driving, Tesla’s driving software.'],
  [/neuralink|blindsight/i, 'Neuralink makes brain implants. Blindsight is its implant aimed at restoring sight.'],
  [/\bx money\b|\u{1D54F} money/iu, 'X Money is the payments service inside the X app.'],
  [/\bUSAID\b/, 'USAID was the US foreign-aid agency, largely dismantled in 2025 during his time running DOGE.'],
  [/\bDOGE\b/, 'DOGE is the Department of Government Efficiency, the cost-cutting effort he led in 2025.'],
  [/orbital (compute|data cent)|space data cent/i, 'Orbital compute means AI data centres in space, powered by constant sunlight. It is the main stated purpose of Terafab.'],
];
