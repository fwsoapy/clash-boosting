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
   for any 2,000, only a dollar or two more near the top. Ranked and medals are the hard ones and cost more for
   their time. A Classic is $2 and a Grand $4.
   To refresh: post the same requests again and edit the `price` numbers below.
   Sellers there charge in a straight line (2,000 to 8,000 costs them exactly three 2,000 stretches). The bulk
   discount below is the owner's own rule, so one long order always beats the same stretches ordered apart.

   LEVELS: opp = the usual opponent card level on that stretch. 4,000 to 10,000 trophies come from a battle-log
   sample of 2026-11-28 (averages 9.45 under 5,000 up to 13.86 past 9,000); the rest are estimates. A good
   booster can play ONE_UNDER levels below that, so need = opp - ONE_UNDER.
   win = a booster's win rate with a deck at `need`; minutes = one battle with queueing. Both are estimates. */

const ONE_UNDER = 1;
const TROPHIES_PER_WIN = 30;
const PROMISE_HOURS = [1, 2, 3, 5, 8, 12];   // the delivery times sellers quote; anything longer is promised in days
const HOURS_PER_DAY = 16;     // for those days: a hard day of play, counted against the slow end of the time range
const MIN_PRICE = 1;
const BULK_STEP = 0.05;       // every extra stretch in one order takes 5% off the whole order,
const BULK_MAX = 0.2;         // up to 20%. Prices are then rounded down to a whole dollar.

const TROPHY_BANDS = [
  { from: 0,     to: 2000,  price: 3,  opp: 7,       win: 0.96, minutes: 2.5 },
  { from: 2000,  to: 4000,  price: 3,  opp: 9,       win: 0.94, minutes: 2.8 },
  { from: 4000,  to: 6000,  price: 3,  opp: 10.5, win: 0.9,  minutes: 3.2 },
  { from: 6000,  to: 8000,  price: 4,  opp: 11.5, win: 0.86, minutes: 3.5 },
  { from: 8000,  to: 10000, price: 4,  opp: 13.5, win: 0.8,  minutes: 3.8 },
  { from: 10000, to: 12000, price: 5,  opp: 15,   win: 0.75, minutes: 4 },
  { from: 12000, to: 14000, price: 5,  opp: 16,     win: 0.7,  minutes: 4.2 },
  { from: 14000, to: 15000, price: 3,  opp: 16,     win: 0.68, minutes: 4.3 },   // no offers: 1,000 trophies at the rate below, rounded up
];

// Ranked has seven leagues, numbered 1 to 7 by the game and its API. The game calls the first three Master I to
// III; the owner and most sellers say League 1 to 3.
const LEAGUES = ["League 1", "League 2", "League 3", "Champion", "Grand Champ", "Royal Champ", "Ultimate Champ"];
const UC = LEAGUES.length;
// step i climbs from LEAGUES[i] to LEAGUES[i + 1]. With the bulk discount the whole climb comes to $18, Champion
// up to $12 and Royal Champ up to $5, each inside the offers for that request.
const RANKED_STEPS = [
  { price: 2, opp: 13.5, win: 0.8,  hours: 1 },
  { price: 2, opp: 14,   win: 0.78, hours: 1.25 },
  { price: 3, opp: 14.5, win: 0.75, hours: 1.5 },
  { price: 3, opp: 15,   win: 0.72, hours: 2 },
  { price: 4, opp: 15.5, win: 0.7,  hours: 2.5 },
  { price: 4, opp: 16,   win: 0.68, hours: 3 },
];

// Ultimate Champ medals. With the bulk discount 1,000 to 2,000 and 2,000 to 3,000 land on their offers ($24, $33.50).
// opp 17 is not a real level: it makes need = 16, because past 2,000 medals even a strong booster wants a maxed deck.
const MEDAL_BANDS = [
  { from: 0,    to: 1000, price: 8, opp: 16,   win: 0.68, hours: 2 },
  { from: 1000, to: 1500, price: 8, opp: 16,   win: 0.66, hours: 3 },
  { from: 1500, to: 2000, price: 12, opp: 16.5, win: 0.62, hours: 6 },
  { from: 2000, to: 2500, price: 13, opp: 17,   win: 0.6,  hours: 8 },
  { from: 2500, to: 3000, price: 16, opp: 17,   win: 0.58, hours: 11 },
  { from: 3000, to: 3500, price: 23, opp: 17,   win: 0.56, hours: 15 },   // no offers: carried on from the stretch below
];

// one run to 12 wins; challenges are played at tournament levels, so they carry no level need. A Grand Challenge
// costs twice a Classic: tougher opponents, and three losses end the run.
const CHALLENGES = {
  classic: { name: "Classic Challenge", price: 2, hours: 1 },
  grand: { name: "Grand Challenge", price: 4, hours: 1.2 },
};

// King Tower levels the arenas ask for before they let an account in (from the game's wiki, via a third-party guide)
const KT_GATES = [[5500, 11], [8000, 12], [11000, 13]];
const POTION_HOURS = 3;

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

const META = typeof META_DECKS !== "undefined" ? META_DECKS : typeof require !== "undefined" ? require("./decks.js") : [];
const OWN_DECK_EDGE = 4;   // a top deck replaces the account's own only when it is half a level a card higher

/** The deck a booster would run on this account, as { cards (eight, best first), why (a few words) }.
    First choice is one of the account's own decks: those in its recent Trophy Road and Ranked `battles`
    ([{ cards: [names], won }]) and the one it has equipped (`current`), whichever it holds at the highest levels;
    ties go to the most played, then the most won. A deck top players use (decks.js) takes over only when the
    account holds it OWN_DECK_EDGE levels higher. With neither, a rule of thumb: the best win condition, small
    spell, big spell and five other cards. */
function bestDeck(cards, current = [], battles = []) {
  const owned = new Map(cards.map(c =>
    [c.name, { name: c.name, level: cardLevel(c), role: role(c.name), icon: c.iconUrls && c.iconUrls.medium }]));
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
  if (top) return finish(top, "From top players");
  if (own) return finish(own, own.games ? `Their own, won ${own.wins} of ${own.games}` : "Their own");

  const pool = [...owned.values()].filter(c => !NOT_FOR_A_PUSH.has(c.name)).sort((a, b) => b.level - a.level);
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
  return finish(deck, "Best cards");
}

/** What the page's account fields should say for a player from the API, plus notes about the collection. */
function readAccount(player) {
  const cards = player.cards || [];
  const { cards: deck, why: deckWhy } = bestDeck(cards, player.currentDeck || [], player.battles || []);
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
    total16: maxed.length, total15: cards.filter(c => cardLevel(c) === 15).length,
    notes,
  };
}

/** The level an account really plays at. The deck is `l16` level 16 cards, `l15` level 15 cards and the rest at
    `rest`; each potion lifts the weakest card to the King Tower level; the towers count as two more cards. */
function effectiveLevel({ kt, l16, l15, rest, potions }) {
  l16 = Math.min(8, Math.max(0, l16));
  l15 = Math.min(8 - l16, Math.max(0, l15));
  const deck = [...Array(l16).fill(16), ...Array(l15).fill(15), ...Array(8 - l16 - l15).fill(rest)].sort((a, b) => a - b);
  for (let i = 0; i < Math.min(potions, 8); i++) deck[i] = Math.max(deck[i], kt);
  return (deck.reduce((s, v) => s + v, 0) + 2 * kt) / 10;
}

/** How much longer a stretch takes when the account is `gap` levels under what it needs (under 0 = over-levelled,
    counted up to one level). Each level costs about five points of win rate, never below 52%. */
function slowdown(win, gap) {
  const now = Math.min(0.97, Math.max(0.52, win - 0.05 * Math.max(-1, gap)));
  return (2 * win - 1) / (2 * now - 1);
}

function verdict(gap) {
  if (gap <= -1) return { kind: "good", label: "Easy", text: "The account is over-levelled for this." };
  if (gap <= 0) return { kind: "good", label: "Good to go", text: "The account is strong enough." };
  if (gap <= 1) return { kind: "warn", label: "Harder", text: "About a level under. Doable, but slower." };
  if (gap <= 2) return { kind: "warn", label: "Much harder", text: "Two levels under. Expect a long grind." };
  return { kind: "bad", label: "Too low", text: "More than two levels under. Don't promise this one." };
}

/** The delivery promise for a number of hours of play: the next of the times sellers quote, then whole days. */
function promise(hours) {
  const step = PROMISE_HOURS.find(h => h >= hours);
  if (step) return step === 1 ? "1 hour" : `${step} hours`;
  const days = Math.ceil(hours / HOURS_PER_DAY);
  return days === 1 ? "1 day" : `${days} days`;
}

/** Adds up the parts of a boost. Each part: { label, share (0 to 1 of the band), band, hours (at the needed level) }. */
function total(parts, level, label) {
  if (!parts.length) return { ok: false, error: "Nothing to boost: the target is not above the start." };
  let worstGap = -Infinity, need = 0;
  const rows = parts.map(p => {
    const b = p.band, bandNeed = b.opp == null ? null : b.opp - ONE_UNDER;
    const gap = bandNeed == null ? 0 : bandNeed - level;
    if (bandNeed != null && gap > worstGap) { worstGap = gap; need = bandNeed; }
    const slow = b.win ? slowdown(b.win, gap) : 1;
    return {
      label: p.label,
      price: b.price * p.share * Math.min(2, 1 + 0.5 * Math.max(0, slow - 1)),   // half of the extra time is charged
      hours: p.hours * slow,
    };
  });
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  const hours = sum("hours");
  const stretches = parts.reduce((s, p) => s + p.share, 0);
  const bulk = Math.min(BULK_MAX, BULK_STEP * Math.max(0, stretches - 1));
  const price = Math.max(MIN_PRICE, Math.floor(sum("price") * (1 - bulk) + 1e-9));   // 1e-9: 0.1 * 10 must stay 1
  const noLevels = worstGap === -Infinity;
  return {
    ok: true, label, rows, price, bulk,
    hours, hoursLow: hours * 0.85, hoursHigh: hours * 1.25,
    promise: promise(hours * 1.25),
    perHour: price / hours,
    level: noLevels ? null : level, need: noLevels ? null : need,
    verdict: noLevels ? null : verdict(worstGap),
  };
}

function fmt(n) { return n.toLocaleString("en-US"); }

function trophyParts(from, to) {
  return TROPHY_BANDS.filter(b => to > b.from && from < b.to).map(b => {
    const a = Math.max(from, b.from), z = Math.min(to, b.to);
    return {
      label: `${fmt(a)} to ${fmt(z)}`, band: b, share: (z - a) / (b.to - b.from),
      hours: (z - a) / (TROPHIES_PER_WIN * (2 * b.win - 1)) * b.minutes / 60,
    };
  });
}

function medalParts(from, to) {
  return MEDAL_BANDS.filter(b => to > b.from && from < b.to).map(b => {
    const a = Math.max(from, b.from), z = Math.min(to, b.to), share = (z - a) / (b.to - b.from);
    return { label: `${fmt(a)} to ${fmt(z)}`, band: b, share, hours: b.hours * share };
  });
}

/** The quote for one request. `account` = { kt, l16, l15, rest, potions }.
    kind "trophies" | "medals": { from, to };  "ranked": { from, to } as league numbers 1 to 7;
    "challenge": { challenge: "classic" | "grand", count }. */
function quote(kind, req, account) {
  const level = effectiveLevel(account);
  let q;
  if (kind !== "challenge" && !(req.to > req.from)) {
    q = total([]);
  } else if (kind === "trophies") {
    q = total(trophyParts(req.from, req.to), level, `Trophy push ${fmt(req.from)} to ${fmt(req.to)}`);
  } else if (kind === "medals") {
    q = total(medalParts(req.from, req.to), level, `Ultimate Champ medals ${fmt(req.from)} to ${fmt(req.to)}`);
  } else if (kind === "ranked") {
    const parts = RANKED_STEPS.slice(req.from - 1, Math.max(req.from - 1, req.to - 1)).map((b, i) => ({
      label: `Reach ${LEAGUES[req.from + i]}`, band: b, share: 1, hours: b.hours,
    }));
    q = total(parts, level, `Ranked ${LEAGUES[req.from - 1]} to ${LEAGUES[req.to - 1]}`);
  } else {
    const c = CHALLENGES[req.challenge];
    const name = `${req.count} × ${c.name}`;
    q = total([{ label: name, band: c, share: req.count, hours: c.hours * req.count }], level, name);
  }
  if (!q.ok) return q;
  q.notes = [];
  if (kind === "trophies") {
    const gate = KT_GATES.filter(([at, kt]) => req.to > at && req.from < at && account.kt < kt).pop();
    if (gate) q.notes.push({ kind: "bad", text: `Needs King Tower ${gate[1]} to pass ${fmt(gate[0])} trophies. This account has ${account.kt}.` });
  }
  if (q.verdict && account.potions > 0 && q.hours > POTION_HOURS) {
    q.notes.push({ kind: "warn", text: `A potion lasts about ${POTION_HOURS} hours. This takes about ${Math.round(q.hours)}.` });
  }
  return q;
}

const Calc = { quote, readAccount, effectiveLevel, bestDeck, cardLevel, slowdown, LEAGUES, TROPHY_BANDS,
  MEDAL_BANDS, RANKED_STEPS, CHALLENGES, ONE_UNDER, UC };
if (typeof module !== "undefined") module.exports = Calc;
