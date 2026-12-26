"use strict";
/* Prices, level needs and the maths behind a quote. No page code here: app.js draws what quote() returns, and
   test.js checks it with `node test.js`.

   PRICES (USD) are what to charge for a whole stretch. They were set on 2026-12-14 from two rounds of boosting
   requests posted on Eldorado (about 25 requests, 2 to 14 offers each): near the middle offer, on the low side,
   in whole dollars, and smoothed so a harder stretch never costs less than an easier one. What the offers said:
     trophies   2,000 to 4,000: $3 to $20, middle $6.24      4,000 to 6,000: $1 to $20, middle $5.22
                8,000 to 10,000: $3 to $21, middle $8.10     10,000 to 12,000: $2 to $38, middle $9.35
                12,000 to 14,000: $3 to $63, middle $11      11,800 to 12,000: $0.50 to $10, most at $1 to $2
                5,000 to 9,000: $3 to $40, middle $11.74     2,000 to 8,000: $4 to $60
     ranked     first league to Ultimate Champ: $13 to $52, middle $20, the busiest sellers $14 to $19
                Champion to Ultimate Champ: $9 to $27, middle $15     Royal Champ to Ultimate Champ: $1 to $12, middle $5.50
                first league to Champion: $4 to $27, middle $9.20
     medals     1 to 1,000: $10 and $29     1,000 to 2,000: $24     2,000 to 3,000: $33.50
     challenges Classic: $1 to $10, most $3 to $5     Grand: $1 to $10 (elsewhere $12 against $5 for a Classic)
   Every price sits under the middle offer on the owner's call (2026-12-14). Trophies are the easy job: $3 to $5
   for any 2,000, only a dollar or two more near the top. Ranked costs more for its time. Medals were cut to
   near the trophy prices on 2026-12-24. A Classic is $2 and a Grand $4.
   To refresh: post the same requests again and edit the `price` numbers below.
   Sellers there charge in a straight line (2,000 to 8,000 costs them exactly three 2,000 stretches). The bulk
   discount below is the owner's own rule, so one long order always beats the same stretches ordered apart.

   LEVELS and time come from LEVEL DATA and the game-by-game run below. Ranked and medal stretches keep `hours`:
   the owner's estimate of their length at win rate `win`, which sets how much progress one game brings. */

const TROPHIES_PER_WIN = 30;
const PROMISE_HOURS = [1, 2, 3, 4, 5, 6, 8, 10, 12];   // the delivery times sellers quote; anything longer is promised in days
const HOURS_PER_DAY = 16;     // for those days: a hard day of play, counted against the slow end of the time range
const MIN_PRICE = 1;
const BULK_STEP = 0.05;       // every extra stretch in one order takes 5% off the whole order,
const BULK_MAX = 0.2;         // up to 20%. Prices are then rounded down to a whole dollar.

const TROPHY_BANDS = [
  { from: 0,     to: 2000,  price: 3 },
  { from: 2000,  to: 4000,  price: 3 },
  { from: 4000,  to: 6000,  price: 3 },
  { from: 6000,  to: 8000,  price: 4 },
  { from: 8000,  to: 10000, price: 4 },
  { from: 10000, to: 12000, price: 5 },
  { from: 12000, to: 14000, price: 5 },
  { from: 14000, to: 15000, price: 3 },   // no offers: 1,000 trophies at the rate below, rounded up
];

// Ranked has seven leagues, numbered 1 to 7 by the game and its API. The game calls the first three Master I to
// III; the owner and most sellers say League 1 to 3.
const LEAGUES = ["League 1", "League 2", "League 3", "Champion", "Grand Champ", "Royal Champ", "Ultimate Champ"];
const UC = LEAGUES.length;
// step i climbs from LEAGUES[i] to LEAGUES[i + 1]. With the bulk discount the whole climb comes to $18, Champion
// up to $12 and Royal Champ up to $5, each inside the offers for that request.
// steps: net wins to the next league. golden: a loss never drops below every nth step. Both from the Ranked wiki page
// (2026-12-21); last season's step multiplier isn't in the API, so a real climb can be shorter than this.
const RANKED_STEPS = [
  { price: 2, steps: 11, golden: 5 },
  { price: 2, steps: 11, golden: 6 },
  { price: 3, steps: 11, golden: 7 },
  { price: 3, steps: 10, golden: 0 },
  { price: 4, steps: 10, golden: 0 },
  { price: 4, steps: 10, golden: 0 },
];

// Ultimate Champ medals. Priced close to trophies on the owner's call (2026-12-24), far under the offers above.
// Past 2,000 medals even a strong booster wants a maxed deck: see MEDAL_DECK.
const MEDAL_BANDS = [
  { from: 0,    to: 1000, price: 4, win: 0.68, hours: 2 },
  { from: 1000, to: 1500, price: 4, win: 0.66, hours: 3 },
  { from: 1500, to: 2000, price: 5, win: 0.62, hours: 6 },
  { from: 2000, to: 2500, price: 6, win: 0.6,  hours: 8 },
  { from: 2500, to: 3000, price: 7, win: 0.58, hours: 11 },
  { from: 3000, to: 3500, price: 9, win: 0.56, hours: 15 },
];

// one run to 12 wins; challenges are played at tournament levels, so they carry no level need. A Grand Challenge
// costs twice a Classic: tougher opponents, and three losses end the run.
const CHALLENGES = {
  classic: { name: "Classic Challenge", price: 2, hours: 1 },
  grand: { name: "Grand Challenge", price: 4, hours: 1.2 },
};

/* LEVEL DATA, from real battle logs (2026-12-21): 200 different opponents for every 500 trophies of Trophy Road
   (14,000 to 15,000 is the Seasonal Trophy Road, whose games show the full count) and 200 for each Ranked league,
   7,400 players in all, in games of the 3 days before. Every profile was fetched right after, and a player whose King
   Tower or used cards had changed since the game was dropped.
   Each entry is the opponents' average [King Tower, deck level as played]. The NEEDS are the average rounded up, minus
   one, because the owner can play one level under. King Tower must be there (or one under with a maxed deck); cards
   under it only lower the win rate. Past 14,500 the game plays every card below level 15 at 15.
   Refresh by sampling again. */
const ROAD_AVG = [[3.67, 3.85], [5.62, 5.41], [7.46, 6.81], [8.04, 7.48], [8.94, 8.14], [9.52, 8.72], [9.98, 9.1],
  [10.51, 9.61], [10.91, 10.05], [11.11, 10.36], [11.4, 10.64], [11.9, 11.07], [12.12, 11.43], [12.32, 11.62],
  [12.83, 12.05], [13.05, 12.37], [13.27, 12.9], [13.56, 13.15], [13.82, 13.47], [14.06, 13.85], [14.21, 14.11],
  [14.59, 14.48], [14.79, 14.75], [15.02, 15.03], [15.21, 15.29], [15.48, 15.49], [15.64, 15.63], [15.82, 15.73],
  [15.96, 15.86], [15.99, 15.77]];   // one per 500 trophies, from 0
const LEAGUE_AVG = [[15.9, 15.84], [15.96, 15.87], [15.97, 15.92], [15.98, 15.95], [15.99, 15.95], [16, 15.98], [15.99, 15.98]];
const needOf = ([kt, deck]) => [Math.ceil(kt - 1e-9) - 1, Math.ceil(deck - 1e-9) - 1];
const ROAD_NEEDS = ROAD_AVG.map(needOf), LEAGUE_NEEDS = LEAGUE_AVG.map(needOf);
const SEASONAL_FROM = 14000, BOOST_FROM = 14500, BOOST_LEVEL = 15;
const MEDAL_DECK = [2000, 16];   // from 2,000 medals on the deck needs level 16 cards
const BIG_PUSH = 4000;   // more trophies than this in one order only for an account at the full average the whole way
const POTION_HOURS = 3;
/* Cards the game itself plays at the King Tower level right now, seen in 299 players' battle logs (2026-12-21): the
   season's four, and the week's. An ended entry stops counting by itself. shortcut: typed in by hand, add new
   ones each Monday and each season. */
const BOOSTED = [
  { until: Date.UTC(2027, 0, 4, 9), cards: ["Archer Queen", "Archers", "Barbarians", "Barbarian Barrel"] },
  { until: Date.UTC(2026, 11, 28, 9), cards: ["Guards", "Hog Rider"] },
];
const boostedNow = (now = Date.now()) => BOOSTED.filter(b => now < b.until).flatMap(b => b.cards);
const MAX_POTIONS = 8;   // the most boost potions an account can hold

/* Card roles, for picking the best deck an account can field. Anything not listed is a support troop. */
const WIN_CONDITIONS = new Set(["Hog Rider", "Royal Giant", "Giant", "Golem", "Lava Hound", "Balloon", "Miner",
  "Goblin Barrel", "X-Bow", "Mortar", "Graveyard", "Royal Hogs", "Ram Rider", "Battle Ram", "Goblin Drill",
  "Wall Breakers", "Skeleton Barrel", "Electro Giant", "Goblin Giant", "Elixir Golem", "Three Musketeers",
  "Giant Skeleton", "Sparky", "Rune Giant", "Goblinstein", "Suspicious Bush", "Royal Recruits", "P.E.K.K.A",
  "Mega Knight", "Boss Bandit", "Minion Giant"]);
const SMALL_SPELLS = new Set(["The Log", "Zap", "Giant Snowball", "Arrows", "Barbarian Barrel", "Royal Delivery",
  "Rage", "Goblin Curse", "Vines", "Tornado"]);
const BIG_SPELLS = new Set(["Fireball", "Poison", "Rocket", "Lightning", "Earthquake", "Freeze", "Void"]);
const NOT_FOR_A_PUSH = new Set(["Mirror", "Clone", "Heal Spirit", "Elixir Collector", "Barbarian Hut", "Goblin Hut"]);

function role(name) {
  return WIN_CONDITIONS.has(name) ? "win" : SMALL_SPELLS.has(name) ? "small" : BIG_SPELLS.has(name) ? "big" : "support";
}

/** Card level on the game's 1 to 16 scale (the API counts each rarity from 1). */
function cardLevel(card) {
  return card.level + (16 - card.maxLevel);
}

const META = typeof META_DECKS !== "undefined" ? META_DECKS : typeof require === "function" ? require("./decks.js") : [];
const OWN_DECK_EDGE = 4;   // a top deck replaces the account's own only when it is half a level a card higher

/** The deck a booster would run on this account, as { cards (eight, best first), why (a few words) }.
    First choice is one of the account's own decks: those in its recent Trophy Road and Ranked `battles`
    ([{ cards: [names], won }]) and the one it has equipped (`current`), whichever it holds at the highest levels;
    ties go to the most played, then the most won. A deck top players use (decks.js) takes over only when the
    account holds it OWN_DECK_EDGE levels higher. When that deck isn't all level 16 but the account has the level 16
    cards for one that is, the booster swaps to it. With neither, a rule of thumb: the best win condition, small spell, big spell and five other cards.
    `boosted` cards play at the King Tower level `kt`. */
function bestDeck(cards, current = [], battles = [], boosted = [], kt = 0) {
  const owned = new Map(cards.map(c => {
    const own = cardLevel(c), level = boosted.includes(c.name) ? Math.max(own, kt) : own;
    return [c.name, { name: c.name, level, boosted: level > own, role: role(c.name), icon: c.iconUrls && c.iconUrls.medium }];
  }));
  const build = names => {
    const d = names.map(n => owned.get(n));
    return d.length === 8 && new Set(names).size === 8 && d.every(Boolean) ? d : null;
  };
  const levels = deck => deck.reduce((s, c) => s + c.level, 0);
  const finish = (deck, why) => ({ cards: deck.sort((a, b) => b.level - a.level), why });

  const played = new Map();   // sorted card names -> the deck and its record
  for (const b of [{ cards: current.map(c => c.name), equipped: true }, ...battles]) {
    const key = [...b.cards].sort().join("|"), deck = played.get(key) || build(b.cards);
    if (!deck) continue;
    deck.games = (deck.games || 0) + (b.equipped ? 0 : 1);
    deck.wins = (deck.wins || 0) + (b.won ? 1 : 0);
    played.set(key, deck);
  }
  const own = [...played.values()].sort((a, b) => levels(b) - levels(a) || b.games - a.games || b.wins - a.wins)[0];

  let top = null;
  for (const names of META) {
    const d = build(names);
    if (d && levels(d) >= (own ? levels(own) + OWN_DECK_EDGE : 0) && (!top || levels(d) > levels(top))) top = d;
  }
  const usable = [...owned.values()].filter(c => !NOT_FOR_A_PUSH.has(c.name)).sort((a, b) => b.level - a.level);
  const ready = top || own;
  if (ready && ready.some(c => c.level < 16)) {
    const full = pick(usable.filter(c => c.level >= 16));
    if (full.length === 8 && full.some(c => c.role === "win") && full.some(c => c.role === "small" || c.role === "big")) return finish(full, "All level 16");
  }
  if (top) return finish(top, "From top players");
  if (own) return finish(own, own.games ? `Their own, won ${own.wins} of ${own.games}` : "Their own");
  return finish(pick(usable), "Best cards");
}

/** Eight cards from `pool` (best first): a win condition, a small and a big spell, four others, then what's left, never over two win conditions. */
function pick(pool) {
  const deck = [];
  const take = (ok, n) => {
    for (const c of pool) {
      if (n === 0) break;
      if (!deck.includes(c) && ok(c)) { deck.push(c); n--; }
    }
  };
  take(c => c.role === "win", 1);
  take(c => c.role === "small", 1);
  take(c => c.role === "big", 1);
  take(c => c.role === "support", 4);
  take(c => c.role !== "win" || deck.filter(d => d.role === "win").length < 2, 8 - deck.length);
  return deck;
}

/** "1 card at 9, 12 cards at 8": how many cards the account has at its highest level and at the next one it has. */
function topCards(cards) {
  const levels = cards.map(cardLevel);
  return [...new Set(levels)].sort((a, b) => b - a).slice(0, 2).map(level => {
    const n = levels.filter(v => v === level).length;
    return `${n} ${n === 1 ? "card" : "cards"} at ${level}`;
  }).join(", ");
}

/** What the page's account fields should say for a player from the API, plus notes about the collection. */
function readAccount(player) {
  const cards = player.cards || [];
  const { cards: deck, why: deckWhy } = bestDeck(cards, player.currentDeck || [], player.battles || [],
    player.boosted || boostedNow(), player.kingTowerLevel || 0);
  const n16 = deck.filter(c => c.level >= 16).length;
  const n15 = deck.filter(c => c.level === 15).length;
  const others = deck.filter(c => c.level < 15);
  const rest = others.length ? others.reduce((s, c) => s + c.level, 0) / others.length : 14;
  const maxed = cards.filter(c => cardLevel(c) >= 16);
  const maxedWins = maxed.filter(c => role(c.name) === "win").length;
  const notes = [];
  if (deck.length < 8) notes.push({ kind: "bad", text: `Only ${deck.length} usable cards unlocked.` });
  if (maxed.length >= 3 && maxedWins / maxed.length > 0.5) {
    notes.push({ kind: "warn", text: `${maxedWins} of the ${maxed.length} level 16 cards are win conditions. Only ${n16} fit one deck.` });
  }
  if (!deck.some(c => c.role === "win")) notes.push({ kind: "bad", text: "No win condition unlocked." });
  const league = (player.currentPathOfLegendSeasonResult || {}).leagueNumber;
  return {
    name: player.name || "", tag: player.tag || "",
    kt: player.kingTowerLevel || null,
    trophies: typeof player.trophies === "number" ? player.trophies : null,
    league: league >= 1 && league <= UC ? league : null,
    medals: (player.currentPathOfLegendSeasonResult || {}).trophies || 0,
    deck, deckWhy, n16, n15, rest: Math.round(rest * 10) / 10,
    spare16: maxed.filter(c => !deck.some(d => d.name === c.name)).length,
    topCards: topCards(cards),
    boosted: deck.filter(c => c.boosted).map(c => c.name),
    notes,
  };
}

/** The level an account really plays at. The deck is `l16` level 16 cards, `l15` level 15 cards and the rest at
    `rest`; each potion lifts the weakest card to the King Tower level; the towers count as two more cards. */
function effectiveLevel({ kt, l16, l15, rest, potions }) {
  l16 = Math.min(8, Math.max(0, l16));
  l15 = Math.min(8 - l16, Math.max(0, l15));
  const deck = [...Array(l16).fill(16), ...Array(l15).fill(15), ...Array(8 - l16 - l15).fill(rest)].sort((a, b) => a - b);
  for (let i = 0; i < Math.min(potions || 0, MAX_POTIONS); i++) deck[i] = Math.max(deck[i], kt);
  return (deck.reduce((s, v) => s + v, 0) + 2 * kt) / 10;
}

/* ---------- Can it be done, and how long: a game-by-game run ----------
   Every game the booster plays the account's deck (potions lift the weakest cards to the King Tower level for
   3 hours) against that stretch's real opponents (LEVEL DATA). The win rate follows the level gap, and the
   position moves on: trophies, Ranked steps or medals. The boost is not possible when the King Tower is under the need,
   or when the account climbs at under SLOWEST of the pace of one at the need.
   Card levels against wins: 6,375 real games of 299 players (2026-12-21), each player compared with themself. A level
   is worth 0.87 (standard error 0.09) in log odds. Past 1.5 levels under it falls faster: 3 wins in 35 such games. */
const MINUTES_PER_GAME = 5;   // the owner's pace: one game every 5 minutes, queue and overtime included
const WIN_EVEN = 0.97;        // the owner's win rate at equal levels: 96% a little under, 1 or 2 losses in 3 hours maxed
const LEVEL_ODDS = 0.87, FAR = 1.5, FAR_ODDS = 0.9;   // log odds a level; past FAR levels under, FAR_ODDS more
const WIN_MIN = 0.03, WIN_MAX = 0.98;   // even far over-levelled, a bad matchup still loses now and then
const SLOWEST = 1 / 3, SLOW = 0.8;   // pace against an account at the need: under SLOWEST not possible, under SLOW harder
const MAX_HOURS = 160;        // ten hard days of play
const STRONG = { kt: 16, l16: 16, l15: 0, rest: 16, potions: 0 };   // a maxed account, for times when a boost is blocked

/** The 8 deck cards, weakest first: `l16` level 16 cards, `l15` level 15 cards and the rest at `rest`. */
function cardsOf({ l16, l15, rest }) {
  l16 = Math.min(8, Math.max(0, l16));
  l15 = Math.min(8 - l16, Math.max(0, l15));
  return [...Array(8 - l16 - l15).fill(rest), ...Array(l15).fill(15), ...Array(l16).fill(16)];
}
const average = list => list.reduce((s, v) => s + v, 0) / list.length;
/** Average deck level, no card counted under `floor`. */
function deckLevel(account, floor = 0) { return average(cardsOf(account).map(v => Math.max(v, floor))); }
/** Play level: the 8 cards plus the towers, which count as two cards at the King Tower level. */
const playLevel = (cards, kt) => (cards.reduce((s, v) => s + v, 0) + 2 * kt) / 10;
const odds = p => Math.log(p / (1 - p));
/** The owner's win rate `gap` play levels above (or below) the opponents; `even` is the rate at equal levels. */
function winRate(gap, even = WIN_EVEN) {
  const x = odds(even) + LEVEL_ODDS * gap + FAR_ODDS * Math.min(0, gap + FAR);
  return Math.min(WIN_MAX, Math.max(WIN_MIN, 1 / (1 + Math.exp(-x))));
}
/** Games to climb a league's steps at win rate w. A step takes 1/w games plus, after a loss, winning the step below again. */
function leagueGames({ steps: n, golden }, w) {
  let games = 0, one = 0;
  for (let s = 0; s < n; s++) {
    one = s === 0 || (golden && s % golden === 0) ? 1 / w : (1 + (1 - w) * one) / w;
    games += one;
  }
  return games;
}

const levelOf = ([kt, deck]) => (8 * deck + 2 * kt) / 10;
const medalNeed = i => MEDAL_BANDS[i].from >= MEDAL_DECK[0] ? [LEAGUE_NEEDS[UC - 1][0], MEDAL_DECK[1]] : LEAGUE_NEEDS[UC - 1];
/** Where a boost runs. idx(pos) names the stretch being played; gain(i, win) is the progress one game brings. */
function course(kind, req) {
  if (kind === "trophies") return {
    start: req.from, end: req.to,
    idx: pos => Math.min(ROAD_AVG.length - 1, Math.floor(pos / 500)),
    opp: i => ROAD_AVG[i], need: i => ROAD_NEEDS[i], boosted: i => i * 500 >= BOOST_FROM,
    gain: (i, w) => TROPHIES_PER_WIN * (2 * w - 1),
    where: i => `${fmt(i * 500)} to ${fmt(i * 500 + 500)} trophies`, at: pos => `${fmt(Math.round(pos))} trophies`,
    marks: steps(req.from, req.to, 250),
  };
  if (kind === "ranked") return {
    start: req.from, end: req.to,
    idx: pos => Math.floor(pos) - 1,
    opp: i => LEAGUE_AVG[i], need: i => LEAGUE_NEEDS[i], boosted: () => false,
    gain: (i, w) => 1 / leagueGames(RANKED_STEPS[i], w),
    where: i => LEAGUES[i], at: pos => LEAGUES[Math.floor(pos) - 1],
    marks: steps(req.from, req.to, 1),
  };
  const band = pos => MEDAL_BANDS.findIndex(b => pos < b.to);
  return {
    start: req.from, end: req.to,
    idx: pos => Math.max(0, band(pos)),
    opp: () => LEAGUE_AVG[UC - 1], boosted: () => false,
    need: medalNeed,
    // rated games find equal opponents, so the band's own win rate holds for an account at the need
    even: i => { const x = Math.exp(odds(MEDAL_BANDS[i].win) - LEVEL_ODDS * (levelOf(medalNeed(i)) - levelOf(LEAGUE_AVG[UC - 1]))); return x / (1 + x); },
    deckGate: i => MEDAL_BANDS[i].from >= MEDAL_DECK[0],
    gain: (i, w) => { const b = MEDAL_BANDS[i]; return (b.to - b.from) / (b.hours * 60 / MINUTES_PER_GAME * (2 * b.win - 1)) * (2 * w - 1); },
    where: i => `${fmt(MEDAL_BANDS[i].from)} to ${fmt(MEDAL_BANDS[i].to)} medals`, at: pos => `${fmt(Math.round(pos))} medals`,
    marks: steps(req.from, req.to, 250),
  };
}
function steps(from, to, step) {
  const out = [];
  for (let v = from; v < to; v += step) out.push(v);
  return out;
}

/** One run with the potions drunk from position `potionAt` on. */
function simulate(kind, req, account, potionAt) {
  account = { ...account, potions: Math.min(MAX_POTIONS, Math.max(0, Math.floor(account.potions) || 0)) };
  const c = course(kind, req), kt = account.kt, big = kind === "trophies" && req.to - req.from > BIG_PUSH;
  const base = cardsOf(account), spare = Math.min(8, Math.max(0, account.spare16 ?? account.l16 - 8));
  // past BOOST_FROM the 8 cards used most below it are banned: the second deck is the spare level 16 cards, the rest at 15
  const second = [...Array(8 - spare).fill(BOOST_LEVEL), ...Array(spare).fill(16)];
  // atNeed: the hours an account exactly at the level needs would take for the same progress (for the price)
  let pos = c.start, hours = 0, atNeed = 0, potionHours = null, games = 0, wins = 0, slowest = 1, lowestWin = 1, oneUnder = false, worst = 0;
  while (pos < c.end - 1e-9) {
    const i = c.idx(pos);
    if (potionHours === null && account.potions > 0 && pos >= potionAt) potionHours = hours;
    const cards = (c.boosted(i) ? second : base).slice();
    if (potionHours !== null) {
      const lift = Math.min(8, Math.max(0, account.potions - 8 * Math.floor((hours - potionHours) / POTION_HOURS)));
      cards.sort((a, b) => a - b);
      for (let k = 0; k < lift; k++) cards[k] = Math.max(cards[k], kt);
    }
    const [nkt, ndeck] = c.need(i), [okt, odeck] = c.opp(i), deck = average(cards), maxed = cards.every(v => v >= 16);
    const even = c.even ? c.even(i) : WIN_EVEN, w = winRate(playLevel(cards, kt) - levelOf([okt, odeck]), even);
    const gain = c.gain(i, w), needGain = c.gain(i, winRate(levelOf([nkt, ndeck]) - levelOf([okt, odeck]), even));
    const fail = reason => ({ ok: false, reason, where: c.where(i), need: [nkt, ndeck], kt, deck, win: w, pos });
    worst = Math.max(worst, levelOf([nkt, ndeck]));
    if ((c.deckGate && c.deckGate(i) && deck < ndeck) || kt < nkt - 1 || (kt === nkt - 1 && !maxed)) return fail("levels");
    if (kt === nkt - 1) oneUnder = true;
    // Seasonal Arena 2 plays every card at 15 or more for everyone, so the long-climb rule stops at its door
    if (big && !c.boosted(i) && (kt < Math.min(16, nkt + 1) || deck < Math.min(16, ndeck + 1))) return fail("big");
    if (gain < SLOWEST * needGain) return fail("stall");
    if (hours > MAX_HOURS) return fail("time");
    slowest = Math.min(slowest, gain / needGain);
    lowestWin = Math.min(lowestWin, w);
    games++;
    wins += w;
    pos += gain;
    hours += MINUTES_PER_GAME / 60;
    atNeed += Math.min(1, gain / needGain) * MINUTES_PER_GAME / 60;
  }
  const potionAtLabel = potionHours === null ? null : c.at(potionAt);
  return { ok: true, hours, atNeed, games, win: wins / games, slowest, lowestWin, oneUnder, need: worst, potionAt: potionAtLabel,
    potionHours: potionHours === null ? 0 : Math.min(hours - potionHours, Math.ceil(account.potions / 8) * POTION_HOURS) };
}

/** The best run: potions drunk where they save the most time. A failed boost returns the run that got furthest. */
function bestRun(kind, req, account) {
  account = { ...account, potions: Math.min(MAX_POTIONS, Math.max(0, Math.floor(account.potions) || 0)) };
  const c = course(kind, req), starts = account.potions > 0 ? [Infinity, ...c.marks] : [Infinity];   // potions count only when they save time
  let best = null, furthest = null;
  for (const at of starts) {
    const run = simulate(kind, req, account, at);
    if (run.ok && (!best || run.hours < best.hours - 1e-9)) best = run;
    if (!run.ok && (!furthest || run.pos > furthest.pos)) furthest = run;
  }
  return best || furthest;
}

function failText(run) {
  const [nkt, ndeck] = run.need;
  if (run.reason === "levels") return run.kt < nkt ? `Not possible: ${run.where} needs King Tower ${nkt}.` : `Not possible: ${run.where} needs level ${ndeck} cards.`;
  if (run.reason === "big") return `Not possible: over ${fmt(BIG_PUSH)} trophies at once needs King Tower ${Math.min(16, nkt + 1)} and cards around level ${Math.min(16, ndeck + 1)}.`;
  if (run.reason === "stall") return `Not possible: the cards are too low for ${run.where}.`;
  return `Not possible: it would take over ${MAX_HOURS} hours.`;
}

/** Hard: King Tower one under, or clearly slower than an account at the need. Easy: at the opponents' level or above
    the whole way (medals get harder as they rise, so those go by the win rate too). Possible: in between. */
function verdict(run) {
  if (!run) return null;
  if (!run.ok) return { kind: "bad", label: "Not possible", text: failText(run) };
  if (run.oneUnder || run.slowest < SLOW) return { kind: "warn", label: "Hard", text: "Doable, but slower." };
  if (run.lowestWin >= WIN_EVEN - 1e-9) return { kind: "good", label: "Easy", text: "The account is as strong as the opponents, or stronger." };
  return { kind: "good", label: "Possible", text: "The account is strong enough." };
}

/** The delivery promise for a number of hours of play: the next of the times sellers quote, then whole days. */
function promise(hours) {
  const step = PROMISE_HOURS.find(h => h >= hours);
  if (step) return step === 1 ? "1 hour" : `${step} hours`;
  const days = Math.ceil(hours / HOURS_PER_DAY);
  return days === 1 ? "1 day" : `${days} days`;
}

/** Adds up the parts of a boost. Each part: { label, share (0 to 1 of its band), band, weight }. `extra` multiplies the
    price when the account plays slower than one at the level needs: half of the extra time is charged, at most double. */
function total(parts, label, hours, extra) {
  if (!parts.length) return { ok: false, error: "Nothing to boost: the target is not above the start." };
  const weights = parts.reduce((s, p) => s + p.weight, 0);
  const rows = parts.map(p => ({ label: p.label, price: p.band.price * p.share * extra, hours: hours * p.weight / weights }));
  const stretches = parts.reduce((s, p) => s + p.share, 0);
  const bulk = Math.min(BULK_MAX, BULK_STEP * Math.max(0, stretches - 1));
  const price = Math.max(MIN_PRICE, Math.floor(rows.reduce((s, r) => s + r.price, 0) * (1 - bulk) + 1e-9));   // 1e-9: 0.1 * 10 must stay 1
  return { ok: true, label, rows, price, bulk, hours, hoursLow: hours * 0.85, hoursHigh: hours * 1.1,
    promise: promise(hours), perHour: price / hours };
}

function fmt(n) { return n.toLocaleString("en-US"); }

function trophyParts(from, to) {
  return TROPHY_BANDS.filter(b => to > b.from && from < b.to).map(b => {
    const a = Math.max(from, b.from), z = Math.min(to, b.to);
    return { label: `${fmt(a)} to ${fmt(z)}`, band: b, share: (z - a) / (b.to - b.from), weight: z - a };
  });
}

function medalParts(from, to) {
  return MEDAL_BANDS.filter(b => to > b.from && from < b.to).map(b => {
    const a = Math.max(from, b.from), z = Math.min(to, b.to), share = (z - a) / (b.to - b.from);
    return { label: `${fmt(a)} to ${fmt(z)}`, band: b, share, weight: b.hours * share };
  });
}

/** The quote for one request. `account` = { kt, l16, l15, rest, potions }: King Tower, the deck's level 16 and
    level 15 cards (level 16 cards past 8 make the second deck past 14,500), the level of the rest, and boost potions.
    Optional `spare16`: level 16 cards outside the deck, when known (a looked-up account), in place of l16 - 8.
    kind "trophies" | "medals": { from, to };  "ranked": { from, to } as league numbers 1 to 7;
    "challenge": { challenge: "classic" | "grand", count }. */
function quote(kind, req, account) {
  if (kind !== "challenge" && !(req.to > req.from)) return total([]);
  if (kind === "challenge") {
    const c = CHALLENGES[req.challenge], name = `${req.count} × ${c.name}`;
    const q = total([{ label: name, band: c, share: req.count, weight: 1 }], name, c.hours * req.count, 1);
    return Object.assign(q, { level: null, need: null, verdict: null, notes: [], blocked: false });
  }
  const parts = kind === "trophies" ? trophyParts(req.from, req.to) : kind === "medals" ? medalParts(req.from, req.to)
    : RANKED_STEPS.slice(req.from - 1, req.to - 1).map((b, i) => ({ label: `Reach ${LEAGUES[req.from + i]}`, band: b, share: 1, weight: b.steps }));
  const label = kind === "trophies" ? `Trophy push ${fmt(req.from)} to ${fmt(req.to)}`
    : kind === "medals" ? `Ultimate Champ medals ${fmt(req.from)} to ${fmt(req.to)}` : `Ranked ${LEAGUES[req.from - 1]} to ${LEAGUES[req.to - 1]}`;
  const run = bestRun(kind, req, account), ref = bestRun(kind, req, STRONG);
  const hours = run.ok ? run.hours : ref.hours;
  const q = total(parts, label, hours, run.ok ? Math.min(2, 1 + 0.5 * Math.max(0, run.hours / run.atNeed - 1)) : 1);
  q.run = run;
  q.blocked = !run.ok;
  q.verdict = verdict(run);
  q.level = playLevel(cardsOf(account), account.kt);
  q.need = ref.need;
  q.notes = [];
  if (!run.ok) q.notes.push({ kind: "bad", text: failText(run) });
  else if (run.oneUnder) q.notes.push({ kind: "warn", text: "King Tower is one under, but the maxed deck makes up for it." });
  if (run.ok && run.potionAt) q.notes.push({ kind: "good", text: `Use the potions from about ${run.potionAt}.` });
  if (kind === "trophies" && req.to > SEASONAL_FROM) {
    q.notes.push({ kind: "warn", text: `Trophies past ${fmt(SEASONAL_FROM)} reset when the season ends.` +
      (req.to > BOOST_FROM ? ` Past ${fmt(BOOST_FROM)} a second deck is needed.` : "") });
  }
  return q;
}

const Calc = { quote, simulate, bestRun, readAccount, effectiveLevel, deckLevel, winRate, ROAD_AVG, ROAD_NEEDS, LEAGUE_AVG, LEAGUE_NEEDS, bestDeck, cardLevel, LEAGUES, TROPHY_BANDS,
  MEDAL_BANDS, RANKED_STEPS, CHALLENGES, UC, BIG_PUSH, MAX_POTIONS, leagueGames, boostedNow };
if (typeof module !== "undefined") module.exports = Calc;
